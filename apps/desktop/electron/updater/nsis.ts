// updater/nsis.ts — the win32 NSIS self-update strategy.
//
// A bundled NSIS install owns its update: electron-updater's NsisUpdater reads
// a generic `latest.yml` / `<channel>.yml` feed, downloads the new Setup.exe
// (with signature + sha512 + blockmap verification inside electron-updater),
// and swaps the app files when quitAndInstall runs the installer.
//
// Config/state (config.yaml, .env, SOUL.md, state.db) lives in Electron
// userData, NOT in the install directory, so a swap cannot delete it. This
// module states that invariant as `nsisConfigSurvivesUpdate` and the client
// warns when a userData override breaks it.
//
// Pure and injectable like mac.ts / appimage.ts: the updater, progress sink
// and teardown hooks are injected, so vitest covers the whole check →
// download → install → failure path without a real feed or installer.

import path from 'node:path'

import type { AppUpdater, UpdateInfo } from 'electron-updater'

import { applyPackagedHandoff } from './packaged-handoff'

import type { UpdaterApplyResultWire, UpdaterStatusWire, UpdaterStrategy } from './index'

export interface NsisStrategyDeps {
  updater: Pick<AppUpdater, 'checkForUpdates' | 'downloadUpdate' | 'quitAndInstall' | 'on' | 'removeListener'>
  channel: string
  appVersion: string
  /** Stop the bundled backend before files are replaced. */
  beforeInstall: () => Promise<void>
  /** Bring it back when the download or install fails. */
  onInstallFailure: () => Promise<void>
  emitProgress: (payload: { stage: string; message: string; percent: number | null; error?: string }) => void
  /** Config/state directory; NSIS must never replace files here. */
  userDataDir?: string
  /** Exact feed version a pinned channel build must match. */
  expectedVersion?: string
  /** Extra digest verification for a pinned channel artifact. */
  verifyDownload?: (files: string[]) => Promise<void>
}

/**
 * True when userData and the install directory are disjoint, so an in-place
 * NSIS replacement cannot remove config.yaml / state.db. False when either
 * directory contains the other (a userData override pointed at the install
 * root) — that setup would lose config on upgrade and must be reported.
 */
export function nsisConfigSurvivesUpdate(
  installDir: string,
  userDataDir: string,
  pathModule: Pick<typeof path, 'resolve' | 'relative' | 'isAbsolute'> = path
): boolean {
  const install = pathModule.resolve(installDir).toLowerCase()
  const user = pathModule.resolve(userDataDir).toLowerCase()

  const contains = (outer: string, inner: string): boolean => {
    const relative = pathModule.relative(outer, inner).toLowerCase()

    return relative === '' || (!relative.startsWith('..') && !pathModule.isAbsolute(relative))
  }

  return !contains(install, user) && !contains(user, install)
}

export class NsisStrategy implements UpdaterStrategy {
  readonly mechanism = 'electron-updater' as const
  readonly canPrestage = true
  private applying = false
  private prepared: { version: string } | null = null
  private preparing: Promise<{ version: string } | null> | null = null

  constructor(private readonly deps: NsisStrategyDeps) {}

  preparedVersion(): string | undefined {
    return this.prepared?.version
  }

  async check(): Promise<UpdaterStatusWire> {
    if (this.applying) {
      throw new Error('An update is already in progress.')
    }

    return (await this.checkRelease()).status
  }

  async prepare(): Promise<{ version: string } | null> {
    if (this.applying) {
      return null
    }

    if (this.preparing) {
      return this.preparing
    }

    const run = (async (): Promise<{ version: string } | null> => {
      const outcome = await this.prepareRelease()

      return outcome.kind === 'ready' ? { version: outcome.version } : null
    })()

    this.preparing = run

    try {
      return await run
    } finally {
      if (this.preparing === run) {
        this.preparing = null
      }
    }
  }

  private async checkRelease(): Promise<{ status: UpdaterStatusWire; info: UpdateInfo }> {
    const result = await this.deps.updater.checkForUpdates()

    if (!result) {
      throw new Error('The Windows updater is not active for this app.')
    }

    if (this.deps.expectedVersion && result.updateInfo.version !== this.deps.expectedVersion) {
      throw new Error('Windows update feed does not match the pinned channel version')
    }

    if (!result.isUpdateAvailable) {
      this.prepared = null
    }

    const preparedVersion =
      result.isUpdateAvailable && this.prepared?.version === result.updateInfo.version ? this.prepared.version : undefined

    return {
      info: result.updateInfo,
      status: {
        supported: true,
        mechanism: this.mechanism,
        prestageSupported: true,
        preparedVersion,
        prestageStatus: preparedVersion ? 'ready' : undefined,
        currentVersion: this.deps.appVersion,
        channel: this.deps.channel,
        latestTag: `v${result.updateInfo.version}`,
        updateAvailable: result.isUpdateAvailable,
        fetchedAt: Date.now()
      }
    }
  }

  private async prepareRelease(): Promise<{ kind: 'ready'; version: string } | { kind: 'up-to-date' }> {
    const { status, info } = await this.checkRelease()

    if (!status.updateAvailable) {
      this.prepared = null

      return { kind: 'up-to-date' }
    }

    if (this.prepared?.version !== info.version) {
      this.prepared = null
      const files = await this.deps.updater.downloadUpdate()
      await this.deps.verifyDownload?.(files)
      this.prepared = { version: info.version }
    }

    return { kind: 'ready', version: info.version }
  }

  async apply(): Promise<UpdaterApplyResultWire> {
    if (this.applying) {
      throw new Error('An update is already in progress.')
    }

    this.applying = true

    const progress = ({ percent }: { percent: number }): void => {
      this.deps.emitProgress({ stage: 'fetch', message: '下载 cecwagent 更新。', percent })
    }

    this.deps.updater.on('download-progress', progress)

    try {
      if (this.preparing) {
        await this.preparing.catch(() => null)
      }

      return await applyPackagedHandoff(
        {
          teardown: this.deps.beforeInstall,
          restore: this.deps.onInstallFailure,
          emitProgress: this.deps.emitProgress
        },
        async (stop: () => Promise<void>): Promise<UpdaterApplyResultWire> => {
          const outcome = await this.prepareRelease()

          if (outcome.kind === 'up-to-date') {
            // Without updateAvailable: false the app announces a new version on restart.
            return { ok: true, updateAvailable: false, mechanism: this.mechanism }
          }

          await stop()
          this.deps.emitProgress({
            stage: 'restart',
            message: '正在重启 cecwagent 以安装更新。',
            percent: 100
          })
          this.install()

          return { ok: true, bundled: true, handedOff: true, mechanism: this.mechanism }
        }
      )
    } finally {
      this.deps.updater.removeListener('download-progress', progress)
      this.applying = false
    }
  }

  /** quitAndInstall runs the NSIS installer; it replaces only install-dir files. */
  private install(): void {
    let failure: Error | undefined

    const failed = (error: Error): void => {
      failure ??= error
    }

    this.deps.updater.on('error', failed)

    try {
      this.deps.updater.quitAndInstall()
    } finally {
      this.deps.updater.removeListener('error', failed)
    }

    if (failure) {
      throw failure
    }
  }
}
