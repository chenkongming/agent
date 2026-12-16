import { describe, expect, it, vi } from 'vitest'

import {
  assertUpdateUrl,
  fetchServerDecision,
  parseServerDecision,
  serverDecisionProvider,
  serverDecisionToUpdateInfo
} from './server-decision'

const payload = {
  updateAvailable: true,
  targetVersion: '1.2.0',
  downloadUrl: 'http://192.168.7.43:9119/releases/cecwagent-1.2.0-win-x64.exe',
  sha512: 'QUJD',
  size: 1234,
  releaseNotes: '修复更新提示',
  mandatory: true
}

describe('server update decisions', () => {
  it('parses an available release and keeps optional wire fields', () => {
    expect(parseServerDecision(payload)).toEqual({
      updateAvailable: true,
      targetVersion: '1.2.0',
      downloadUrl: payload.downloadUrl,
      sha512: 'QUJD',
      size: 1234,
      releaseNotes: '修复更新提示',
      mandatory: true
    })
  })

  it('keeps a declined check without requiring release fields', () => {
    expect(parseServerDecision({ updateAvailable: false, reason: 'up_to_date' })).toEqual({
      updateAvailable: false,
      reason: 'up_to_date'
    })
  })

  it.each([
    ['public http', { ...payload, downloadUrl: 'http://updates.example.com/setup.exe' }],
    ['non-exe artifact', { ...payload, downloadUrl: 'http://192.168.7.43:9119/setup.zip' }],
    ['bad checksum', { ...payload, sha512: 'not-base64!' }],
    ['bad version', { ...payload, targetVersion: 'latest' }]
  ])('rejects %s', (_case, value) => {
    expect(() => parseServerDecision(value)).toThrow()
  })

  it('allows loopback and intranet http but refuses credentials and queries', () => {
    expect(assertUpdateUrl('http://127.0.0.1:9119/api/update/check')).toBe('http://127.0.0.1:9119/api/update/check')
    expect(assertUpdateUrl('http://[::1]:9119/api/update/check')).toContain('[::1]')
    expect(() => assertUpdateUrl('http://user:pass@192.168.7.43:9119/api/update/check')).toThrow()
    expect(() => assertUpdateUrl('http://192.168.7.43:9119/api/update/check?x=1')).toThrow()
  })

  it('converts a decision into an electron-updater info with an absolute file URL', () => {
    const info = serverDecisionToUpdateInfo(parseServerDecision(payload))

    expect(info.version).toBe('1.2.0')
    expect(info.files).toEqual([
      { url: payload.downloadUrl, sha512: 'QUJD', size: 1234 }
    ])
    expect(info.releaseNotes).toBe('修复更新提示')

    const provider = serverDecisionProvider(info)

    expect(provider.resolveFiles(info)).toEqual([
      { url: new URL(payload.downloadUrl), info: info.files[0] }
    ])
  })

  it('posts the desktop request and surfaces HTTP failures', async () => {
    const fetchMock = vi.fn(async (): Promise<Response> => ({ ok: true, json: async () => payload }) as Response)
    vi.stubGlobal('fetch', fetchMock)

    const decision = await fetchServerDecision('http://192.168.7.43:9119/api/update/check', {
      currentVersion: '1.1.0',
      channel: 'stable',
      platform: 'win32',
      arch: 'x64'
    })

    expect(decision.targetVersion).toBe('1.2.0')
    expect(fetchMock).toHaveBeenCalledWith(
      'http://192.168.7.43:9119/api/update/check',
      expect.objectContaining({ method: 'POST' })
    )

    fetchMock.mockResolvedValueOnce({ ok: false, status: 503 } as Response)
    await expect(
      fetchServerDecision('http://192.168.7.43:9119/api/update/check', {
        currentVersion: '1.1.0',
        channel: 'stable',
        platform: 'win32',
        arch: 'x64'
      })
    ).rejects.toThrow('HTTP 503')

    vi.unstubAllGlobals()
  })
})
