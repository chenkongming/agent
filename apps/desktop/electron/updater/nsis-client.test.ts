import type { UpdateInfo } from 'electron-updater'
import { parse } from 'semver'
import { describe, expect, it, vi } from 'vitest'

const { state } = vi.hoisted(() => ({ state: { instance: null as unknown } }))

vi.mock('electron-updater', () => {
  class FakeNsisUpdater {
    private listeners = new Map<string, Set<(event: unknown) => void>>()
    currentVersion = parse('1.1.0')!

    constructor() {
      state.instance = this
    }

    on(event: string, listener: (event: unknown) => void): this {
      const set = this.listeners.get(event) ?? new Set()
      set.add(listener)
      this.listeners.set(event, set)
      return this
    }

    removeListener(event: string, listener: (event: unknown) => void): this {
      this.listeners.get(event)?.delete(listener)
      return this
    }

    emit(event: string, value: unknown): void {
      this.listeners.get(event)?.forEach(listener => listener(value))
    }

    async checkForUpdates() {
      const result = await (this as unknown as {
        getUpdateInfoAndProvider(): Promise<{ info: { version: string } }>
      }).getUpdateInfoAndProvider()
      const info = result.info as unknown as UpdateInfo

      return { isUpdateAvailable: info.version !== '1.1.0', updateInfo: info, versionInfo: info }
    }

    async downloadUpdate() {
      return ['C:\\Updates\\setup.exe']
    }

    async getUpdateInfoAndProvider() {
      return {
        info: { version: '1.2.0', files: [], releaseDate: '', path: '', sha512: '' },
        provider: {} as unknown
      }
    }

    quitAndInstall(): void {}

    setFeedURL(): void {}
  }

  return { default: { NsisUpdater: FakeNsisUpdater } }
})

import { createNsisStrategy, type NsisClientDeps } from './nsis-client'

const decisionUrl = 'http://192.168.7.43:9119/api/update/check'

function deps(overrides: Partial<NsisClientDeps> = {}): NsisClientDeps {
  return {
    channel: 'stable',
    appVersion: '1.1.0',
    light: false,
    feedBaseUrl: '',
    installDir: 'C:\\Program Files\\cecwagent',
    userDataDir: 'C:\\Users\\u\\AppData\\Roaming\\cecwagent',
    log: vi.fn(),
    emitProgress: vi.fn(),
    beforeInstall: vi.fn(async () => undefined),
    onInstallFailure: vi.fn(async () => undefined),
    decisionUrl,
    fetchDecision: vi.fn(async () => ({
      updateAvailable: true,
      targetVersion: '1.2.0',
      downloadUrl: 'http://192.168.7.43:9119/releases/cecwagent-1.2.0-win-x64.exe',
      sha512: 'QUJD'
    })),
    ...overrides
  }
}

function instance(): { disableDifferentialDownload?: boolean } {
  return state.instance as { disableDifferentialDownload?: boolean }
}

describe('NSIS server-decided updates', () => {
  it('asks the server for the decision before touching a static feed', async () => {
    const options = deps()
    const strategy = createNsisStrategy(options)
    const status = await strategy.check()

    expect(options.fetchDecision).toHaveBeenCalledWith(
      decisionUrl,
      expect.objectContaining({
        currentVersion: '1.1.0',
        channel: 'stable',
        platform: 'win32'
      }),
      expect.any(AbortSignal)
    )
    expect(status).toMatchObject({ updateAvailable: true, latestTag: 'v1.2.0' })
    expect(instance().disableDifferentialDownload).toBe(true)
  })

  it('reports no update when the server declines', async () => {
    const options = deps({
      fetchDecision: vi.fn(async () => ({ updateAvailable: false, reason: 'up_to_date' }))
    })
    const status = await createNsisStrategy(options).check()

    expect(status.updateAvailable).toBe(false)
  })

  it('rejects a misconfigured decision URL instead of silently using a feed', () => {
    expect(() => createNsisStrategy(deps({ decisionUrl: 'http://updates.example.com/api/update/check' }))).toThrow(
      '回环或内网'
    )
  })

  it('lets a pinned channel keep its explicit feed', async () => {
    const options = deps({
      feedBaseUrl: 'https://updates.example.com',
      feed: { url: 'https://updates.example.com/releases/latest.yml', version: '1.2.0' },
      expectedVersion: '1.2.0'
    })
    const status = await createNsisStrategy(options).check()

    expect(options.fetchDecision).not.toHaveBeenCalled()
    expect(status.latestTag).toBe('v1.2.0')
  })
})
