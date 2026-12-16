import path from 'node:path'

import { ownAppImage } from '../relaunch-target'

import { type AppImageClientDeps, createAppImageStrategy } from './appimage-client'
import type { ChannelTarget } from './channel'
import { ExternalStrategy } from './external'
import { createChannelMacStrategy, createMacStrategy, type MacClientDeps } from './mac-client'
import { createChannelNsisStrategy, createNsisStrategy, type NsisClientDeps } from './nsis-client'

import type { UpdaterStrategy } from './index'

/**
 * What main.ts gives every platform client. The platform-specific channel-build
 * options (feed, expectedVersion, verifyDownload) are filled in by the matching
 * createChannel*Strategy, so they never reach the AppImage client.
 */
export type ElectronUpdaterClientDeps = AppImageClientDeps &
  Pick<MacClientDeps, 'light'> &
  Pick<
    NsisClientDeps,
    'userDataDir' | 'decisionUrl' | 'fetchDecision' | 'platform' | 'arch' | 'installId' | 'decisionTimeoutMs'
  >

export interface ElectronUpdaterHost {
  platform: NodeJS.Platform
  execPath: string
  env: NodeJS.ProcessEnv
}

/**
 * The stamp names electron-updater for every Linux bundle, but only an AppImage can replace itself:
 * the same build run unpacked, or repackaged, keeps its package owner.
 */
export function createElectronUpdaterStrategy(
  deps: ElectronUpdaterClientDeps,
  target?: ChannelTarget,
  host: ElectronUpdaterHost = { platform: process.platform, execPath: process.execPath, env: process.env },
  createAppImage: typeof createAppImageStrategy = createAppImageStrategy
): UpdaterStrategy {
  // NSIS installs own their updates through electron-updater's NsisUpdater —
  // they are not Squirrel.Mac bundles, so they must never get the mac strategy.
  if (host.platform === 'win32') {
    const nsisDeps = {
      ...deps,
      installDir: path.dirname(host.execPath),
      platform: host.platform,
      arch: deps.arch ?? process.arch
    }

    return target ? createChannelNsisStrategy(nsisDeps, target) : createNsisStrategy(nsisDeps)
  }

  if (host.platform !== 'linux') {
    return target ? createChannelMacStrategy(deps, target) : createMacStrategy(deps)
  }

  const appImage: string | undefined = ownAppImage(host.execPath, host.env)

  return appImage ? createAppImage(deps, appImage) : new ExternalStrategy()
}
