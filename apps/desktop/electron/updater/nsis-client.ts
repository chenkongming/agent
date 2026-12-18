// updater/nsis-client.ts — builds the electron-updater NsisUpdater and hands
// it to the pure NsisStrategy. Keep all electron-updater / channel-protocol
// work here; nsis.ts stays injectable for vitest.

import path from 'node:path'

import electronUpdater, { type UpdateCheckResult, type UpdateInfo } from 'electron-updater'
import type { AppAdapter } from 'electron-updater/out/AppAdapter'
import type { UpdateInfoAndProvider } from 'electron-updater/out/AppUpdater'
import type { SemVer } from 'semver'

import { sameBaseCanaryFloorVersion } from './canary-version'
import type { ChannelTarget } from './channel'
import { verifyChannelDownload } from './channel-native'
import { channelPublicBase } from './channel-protocol'
import { nsisConfigSurvivesUpdate, NsisStrategy, type NsisStrategyDeps } from './nsis'
import {
  assertUpdateUrl,
  fetchServerDecision,
  type FetchServerDecision,
  serverDecisionProvider,
  type ServerDecisionRequest,
  serverDecisionToUpdateInfo,
  type ServerUpdateDecision
} from './server-decision'

/** Subclass that lets a pinned channel compare canary builds by base version. */
class CanaryAwareNsisUpdater extends electronUpdater.NsisUpdater {
  private activeCheckBaseline: SemVer | null = null

  constructor(app?: AppAdapter) {
    super(undefined, app)
  }

  private setUpdaterVersion(version: SemVer): void {
    Object.defineProperty(this, 'currentVersion', {
      value: version,
      configurable: true,
      writable: true
    })
  }

  override async checkForUpdates(): Promise<UpdateCheckResult | null> {
    if (this.activeCheckBaseline !== null) {
      return super.checkForUpdates()
    }

    const baseline: SemVer = this.currentVersion
    this.activeCheckBaseline = baseline

    try {
      return await super.checkForUpdates()
    } finally {
      this.setUpdaterVersion(baseline)
      this.activeCheckBaseline = null
    }
  }

  protected override async getUpdateInfoAndProvider(): Promise<UpdateInfoAndProvider> {
    const baseline: SemVer = this.activeCheckBaseline ?? this.currentVersion
    this.setUpdaterVersion(baseline)
    const result = await super.getUpdateInfoAndProvider()
    const floor: SemVer | null = sameBaseCanaryFloorVersion(baseline, result.info.version)

    if (floor) {
      this.setUpdaterVersion(floor)
    }

    return result
  }
}

interface ServerDecisionUpdaterOptions {
  decisionUrl: string
  request: ServerDecisionRequest
  fetchDecision: FetchServerDecision
  timeoutMs: number
}

/** NsisUpdater whose version check is answered by the webapp, not a static feed. */
class ServerDecisionNsisUpdater extends electronUpdater.NsisUpdater {
  constructor(private readonly options: ServerDecisionUpdaterOptions, app?: AppAdapter) {
    super(undefined, app)
  }

  protected override async getUpdateInfoAndProvider(): Promise<UpdateInfoAndProvider> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.options.timeoutMs)

    let decision: ServerUpdateDecision

    try {
      decision = await this.options.fetchDecision(this.options.decisionUrl, this.options.request, controller.signal)
    } catch (error) {
      if (controller.signal.aborted) {
        throw new Error('连接更新服务器超时')
      }
      throw error
    } finally {
      clearTimeout(timer)
    }

    const info: UpdateInfo = decision.updateAvailable
      ? serverDecisionToUpdateInfo(decision)
      : {
          version: this.options.request.currentVersion,
          files: [],
          releaseDate: '',
          path: '',
          sha512: ''
        }

    return { info, provider: serverDecisionProvider(info) }
  }
}

export interface NsisClientDeps extends Omit<NsisStrategyDeps, 'updater'> {
  light: boolean
  feedBaseUrl: string
  log: (message: string) => void
  /** Explicit feed for a pinned channel build (sequence, not SemVer, decides newer). */
  feed?: { url: string; version: string }
  /** Directory the running exe lives in; config must live outside it. */
  installDir: string
  /** Webapp endpoint that decides the target release. Empty keeps the static feed path. */
  decisionUrl?: string
  fetchDecision?: FetchServerDecision
  platform?: string
  arch?: string
  installId?: string
  decisionTimeoutMs?: number
}

export function createChannelNsisStrategy(
  deps: NsisClientDeps,
  target: ChannelTarget,
  updater?: InstanceType<typeof electronUpdater.NsisUpdater>
): NsisStrategy {
  if (target.package.platform !== 'win32') {
    throw new Error('Expected Windows channel target')
  }

  return createNsisStrategy(
    {
      ...deps,
      channel: target.channel.name,
      feedBaseUrl: target.manifest.request.publicBase,
      feed: { url: target.feedUrl, version: target.package.version },
      expectedVersion: target.package.version,
      verifyDownload: files => verifyChannelDownload(files, target.package.artifact)
    },
    updater
  )
}

export function createNsisStrategy(
  deps: NsisClientDeps,
  updater?: InstanceType<typeof electronUpdater.NsisUpdater>
): NsisStrategy {
  if (deps.userDataDir) {
    const survives = nsisConfigSurvivesUpdate(deps.installDir, deps.userDataDir, path.win32)

    if (!survives) {
      deps.log(
        `NSIS updater: userData (${deps.userDataDir}) overlaps the install directory (${deps.installDir}); ` +
          'config may not survive an update. Move userData outside the install directory.'
      )
    }
  }

  // A pinned channel publishes its own yml; server decision only applies to a
  // bundled release check. An explicit updater (tests) always wins.
  const decisionUrl = !deps.feed && deps.decisionUrl ? assertUpdateUrl(deps.decisionUrl) : ''
  const activeUpdater =
    updater ??
    (decisionUrl
      ? new ServerDecisionNsisUpdater({
          decisionUrl,
          request: {
            currentVersion: deps.appVersion,
            channel: deps.channel,
            platform: deps.platform ?? 'win32',
            arch: deps.arch ?? process.arch,
            ...(deps.installId ? { installId: deps.installId } : {})
          },
          fetchDecision: deps.fetchDecision ?? fetchServerDecision,
          timeoutMs: deps.decisionTimeoutMs ?? 10_000
        })
      : new CanaryAwareNsisUpdater())

  activeUpdater.autoDownload = false
  activeUpdater.autoInstallOnAppQuit = false
  activeUpdater.autoRunAppAfterInstall = true
  // These sideload installers are not Authenticode-signed. A null result
  // accepts the file; electron-updater still refuses a download whose sha512
  // does not match the feed descriptor.
  activeUpdater.verifyUpdateCodeSignature = async () => null
  // A release feed uses the "latest" channel; a channel build pins its own name.
  activeUpdater.channel = deps.channel === 'stable' ? 'latest' : deps.channel
  // Setting channel enables downgrades in electron-updater. This app never does.
  activeUpdater.allowDowngrade = false
  activeUpdater.on('error', error => deps.log(`NSIS updater: ${error.message}`))

  if (decisionUrl) {
    // The server names one exact artifact. There is no old-version blockmap to
    // fetch, so a full download is the safe default.
    activeUpdater.disableDifferentialDownload = true
  } else if (deps.feed) {
    const base = channelPublicBase(deps.feedBaseUrl)
    const url = new URL(channelPublicBase(deps.feed.url))

    if (!deps.feed.url.startsWith(`${base}/`) || url.origin !== new URL(base).origin) {
      throw new Error('Native feed authority mismatch')
    }

    activeUpdater.setFeedURL({ provider: 'generic', url: new URL('./', url).href, channel: activeUpdater.channel })
  } else if (deps.feedBaseUrl) {
    // electron-builder publishes latest.yml / <channel>.yml, the Setup.exe and
    // its .blockmap flat at the configured base; channel selects the descriptor.
    const base = channelPublicBase(deps.feedBaseUrl)
    activeUpdater.setFeedURL({ provider: 'generic', url: `${base}/`, channel: activeUpdater.channel })
  }

  return new NsisStrategy({
    ...deps,
    updater: activeUpdater,
    expectedVersion: deps.feed?.version ?? deps.expectedVersion,
    verifyDownload: deps.verifyDownload
  })
}
