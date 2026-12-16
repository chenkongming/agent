// updater/nsis.test.ts — behaviour contracts for the Windows NSIS self-update
// arm: version detection, download, install, config retention and failure prompts.

import { EventEmitter } from 'node:events'
import path from 'node:path'

import { describe, expect, it, vi } from 'vitest'

import { nsisConfigSurvivesUpdate, NsisStrategy, type NsisStrategyDeps } from './nsis'

function fixture(overrides: Partial<NsisStrategyDeps> = {}) {
  const events: string[] = []
  const emitter = new EventEmitter()

  const info = {
    version: '1.2.0',
    files: [{ url: 'cecwagent-1.2.0-win-x64.exe', sha512: 'x' }],
    releaseDate: '',
    path: '',
    sha512: ''
  }

  const deps: NsisStrategyDeps = {
    updater: {
      checkForUpdates: vi.fn(async () => {
        events.push('check')

        return { isUpdateAvailable: true, updateInfo: info, versionInfo: info }
      }),
      downloadUpdate: vi.fn(async () => {
        events.push('download')

        return ['C:\\Updates\\cecwagent-1.2.0-win-x64.exe']
      }),
      quitAndInstall: vi.fn(() => {
        events.push('install')
      }),
      on: emitter.on.bind(emitter) as NsisStrategyDeps['updater']['on'],
      removeListener: emitter.removeListener.bind(emitter) as NsisStrategyDeps['updater']['removeListener']
    },
    channel: 'latest',
    appVersion: '1.1.0',
    userDataDir: 'C:\\Users\\u\\AppData\\Roaming\\cecwagent',
    beforeInstall: vi.fn(async () => {
      events.push('stop')
    }),
    onInstallFailure: vi.fn(async () => {
      events.push('restore')
    }),
    emitProgress: vi.fn(),
    ...overrides
  }

  return { deps, events, emitter, info, strategy: new NsisStrategy(deps) }
}

describe('NSIS version detection', () => {
  it('reports a new release with its version/tag without downloading', async () => {
    const { strategy, events, deps } = fixture()

    expect(await strategy.check()).toMatchObject({
      supported: true,
      mechanism: 'electron-updater',
      channel: 'latest',
      currentVersion: '1.1.0',
      latestTag: 'v1.2.0',
      updateAvailable: true,
      prestageSupported: true
    })
    expect(events).toEqual(['check'])
    expect(deps.updater.downloadUpdate).not.toHaveBeenCalled()
  })

  it('reports up-to-date and clears any staged version', async () => {
    const { deps, strategy } = fixture()
    const info = { version: '1.1.0', files: [], releaseDate: '', path: '', sha512: '' }
    vi.mocked(deps.updater.checkForUpdates).mockResolvedValue({
      isUpdateAvailable: false,
      updateInfo: info,
      versionInfo: info
    })

    expect(await strategy.check()).toMatchObject({ updateAvailable: false, preparedVersion: undefined })
    expect(strategy.preparedVersion()).toBeUndefined()
  })

  it('names an inactive updater instead of silently reporting no update', async () => {
    const { deps, strategy } = fixture()
    vi.mocked(deps.updater.checkForUpdates).mockResolvedValue(null)
    await expect(strategy.check()).rejects.toThrow('Windows updater is not active')
  })

  it('refuses a feed whose version does not match a pinned channel build', async () => {
    const { strategy } = fixture({ expectedVersion: '9.9.9' })
    await expect(strategy.check()).rejects.toThrow('does not match the pinned channel version')
  })

  it('surfaces a failed check so the renderer can show the failure prompt', async () => {
    const { deps, strategy } = fixture()
    vi.mocked(deps.updater.checkForUpdates).mockRejectedValueOnce(new Error('ERR_UPDATER_CHANNEL_FILE_NOT_FOUND'))
    await expect(strategy.check()).rejects.toThrow('ERR_UPDATER_CHANNEL_FILE_NOT_FOUND')
  })
})

describe('NSIS download and install', () => {
  it('checks, downloads before stopping backends, then installs exactly once', async () => {
    const { strategy, events, emitter } = fixture()

    expect(await strategy.apply()).toMatchObject({ ok: true, handedOff: true, bundled: true, mechanism: 'electron-updater' })
    expect(events).toEqual(['check', 'download', 'stop', 'install'])
    expect(emitter.listenerCount('download-progress')).toBe(0)
    expect(emitter.listenerCount('error')).toBe(0)
  })

  it('pre-stages the download in the background so apply skips downloading', async () => {
    const { strategy, events, deps } = fixture()

    expect(await strategy.prepare()).toEqual({ version: '1.2.0' })
    expect(strategy.preparedVersion()).toBe('1.2.0')
    expect(events).toEqual(['check', 'download'])

    events.length = 0
    expect(await strategy.apply()).toMatchObject({ ok: true, handedOff: true })
    // apply re-checks so a newer release invalidates the staged download,
    // but it reuses the staged file instead of downloading again.
    expect(events).toEqual(['check', 'stop', 'install'])
    expect(deps.updater.downloadUpdate).toHaveBeenCalledTimes(1)
  })

  it('deduplicates concurrent pre-stage requests', async () => {
    const { strategy, deps } = fixture()

    await Promise.all([strategy.prepare(), strategy.prepare()])
    expect(deps.updater.checkForUpdates).toHaveBeenCalledTimes(1)
    expect(deps.updater.downloadUpdate).toHaveBeenCalledTimes(1)
  })

  it('does nothing when there is no newer release, and suppresses the restart notice', async () => {
    const { deps, strategy, events } = fixture()
    const info = { version: '1.1.0', files: [], releaseDate: '', path: '', sha512: '' }
    vi.mocked(deps.updater.checkForUpdates).mockResolvedValue({
      isUpdateAvailable: false,
      updateInfo: info,
      versionInfo: info
    })

    expect(await strategy.apply()).toEqual({ ok: true, updateAvailable: false, mechanism: 'electron-updater' })
    expect(events).toEqual([])
  })

  it('emits download progress during apply', async () => {
    const { strategy, emitter, deps } = fixture()
    const apply = strategy.apply()
    emitter.emit('download-progress', { percent: 42 })

    await apply
    expect(deps.emitProgress).toHaveBeenCalledWith(
      expect.objectContaining({ stage: 'fetch', percent: 42 })
    )
  })
})

describe('NSIS failure prompts', () => {
  it('keeps backends running when the download fails and emits an error stage', async () => {
    const { strategy, events, deps } = fixture()
    vi.mocked(deps.updater.downloadUpdate).mockRejectedValueOnce(new Error('sha512 checksum mismatch'))

    await expect(strategy.apply()).rejects.toThrow('sha512')
    expect(events).toEqual(['check'])
    expect(deps.onInstallFailure).not.toHaveBeenCalled()
    expect(deps.emitProgress).toHaveBeenCalledWith(
      expect.objectContaining({ stage: 'error', message: expect.stringContaining('sha512 checksum mismatch') })
    )
  })

  it('restarts backends when install fails and emits an error stage', async () => {
    const { strategy, events, emitter, deps } = fixture()
    vi.mocked(deps.updater.quitAndInstall).mockImplementationOnce(() => {
      events.push('install')
      emitter.emit('error', new Error('EACCES: permission denied, unlink'))
    })

    await expect(strategy.apply()).rejects.toThrow('EACCES')
    expect(events).toEqual(['check', 'download', 'stop', 'install', 'restore'])
    expect(emitter.listenerCount('error')).toBe(0)
    expect(deps.emitProgress).toHaveBeenCalledWith(
      expect.objectContaining({ stage: 'error', message: expect.stringContaining('EACCES') })
    )
  })

  it('refuses a concurrent apply instead of corrupting the install', async () => {
    const { strategy, deps } = fixture()
    vi.mocked(deps.updater.downloadUpdate).mockImplementation(async () => {
      await new Promise(resolve => setTimeout(resolve, 50))

      return []
    })

    const first = strategy.apply()
    await expect(strategy.apply()).rejects.toThrow('already in progress')
    await first
  })
})

describe('NSIS config retention', () => {
  const install = 'C:\\Users\\u\\AppData\\Local\\cecwagent'

  it('accepts the default userData outside the install directory', () => {
    expect(
      nsisConfigSurvivesUpdate(install, 'C:\\Users\\u\\AppData\\Roaming\\cecwagent', path.win32)
    ).toBe(true)
  })

  it('rejects userData nested under the install directory (config would be replaced)', () => {
    expect(nsisConfigSurvivesUpdate(install, 'C:\\Users\\u\\AppData\\Local\\cecwagent\\data', path.win32)).toBe(false)
  })

  it('rejects an install directory nested under userData', () => {
    expect(
      nsisConfigSurvivesUpdate('C:\\Users\\u\\AppData\\Roaming\\cecwagent\\app', 'C:\\Users\\u\\AppData\\Roaming\\cecwagent', path.win32)
    ).toBe(false)
  })

  it('rejects the same directory', () => {
    expect(nsisConfigSurvivesUpdate(install, install, path.win32)).toBe(false)
  })
})
