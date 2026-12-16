// updater/server-decision.ts — client side of the server-decided update feed.
//
// The webapp decides whether an update exists; this module only validates the
// answer and converts it into the shape electron-updater already consumes.
// Download, sha512 verification and the NSIS install stay inside electron-updater.

import type { UpdateInfo } from 'electron-updater'
import type { UpdateInfoAndProvider } from 'electron-updater/out/AppUpdater'

export interface ServerDecisionRequest {
  currentVersion: string
  channel: string
  platform: string
  arch: string
  installId?: string
}

export interface ServerUpdateDecision {
  updateAvailable: boolean
  targetVersion?: string
  downloadUrl?: string
  sha512?: string
  size?: number
  blockmapUrl?: string
  releaseNotes?: string
  mandatory?: boolean
  reason?: string
}

const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/
const SHA512 = /^[A-Za-z0-9+/]+={0,2}$/

function privateIpv4(host: string): boolean {
  const parts = host.split('.').map(part => Number(part))

  if (parts.length !== 4 || parts.some(part => !Number.isInteger(part) || part < 0 || part > 255)) {
    return false
  }

  const [a, b] = parts

  return a === 10 || a === 127 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31)
}

function privateIpv6(host: string): boolean {
  const value = host.toLowerCase()

  return value === '::1' || value === '[::1]' || /^f[cd][0-9a-f:]+$/.test(value)
}

/** Allow HTTPS anywhere, but plain HTTP only on a local/intranet address. */
export function assertUpdateUrl(raw: string): string {
  const value: string = raw.trim()
  const url = new URL(value)

  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('更新地址必须使用 http 或 https')
  }

  if (url.username || url.password || url.search || url.hash) {
    throw new Error('更新地址不能包含凭据、查询串或片段')
  }

  if (url.protocol === 'https:') {
    return value
  }

  const host = url.hostname.toLowerCase().replace(/^\[|]$/g, '')

  if (host === 'localhost' || host.endsWith('.localhost') || privateIpv4(host) || privateIpv6(host)) {
    return value
  }

  throw new Error('非 HTTPS 更新地址必须使用回环或内网 IP')
}

export function parseServerDecision(payload: unknown): ServerUpdateDecision {
  if (!payload || typeof payload !== 'object') {
    throw new Error('更新服务器返回的不是 JSON 对象')
  }

  const body = payload as Record<string, unknown>

  if (body.updateAvailable !== true) {
    return {
      updateAvailable: false,
      reason: typeof body.reason === 'string' ? body.reason : 'server_declined'
    }
  }

  const targetVersion = typeof body.targetVersion === 'string' ? body.targetVersion.trim() : ''
  const downloadUrl = typeof body.downloadUrl === 'string' ? body.downloadUrl.trim() : ''
  const sha512 = typeof body.sha512 === 'string' ? body.sha512.trim() : ''

  if (!VERSION.test(targetVersion)) {
    throw new Error('更新服务器返回的目标版本无效')
  }

  if (!downloadUrl || !downloadUrl.toLowerCase().endsWith('.exe')) {
    throw new Error('更新服务器返回的安装包地址无效')
  }

  assertUpdateUrl(downloadUrl)

  if (!SHA512.test(sha512)) {
    throw new Error('更新服务器返回的 sha512 无效')
  }

  const size = body.size

  if (size !== undefined && (typeof size !== 'number' || !Number.isInteger(size) || size <= 0)) {
    throw new Error('更新服务器返回的包大小无效')
  }

  const decision: ServerUpdateDecision = {
    updateAvailable: true,
    targetVersion,
    downloadUrl,
    sha512,
    mandatory: body.mandatory === true
  }

  if (size !== undefined) {
    decision.size = size
  }

  if (typeof body.blockmapUrl === 'string' && body.blockmapUrl.trim()) {
    decision.blockmapUrl = assertUpdateUrl(body.blockmapUrl)
  }

  if (typeof body.releaseNotes === 'string' && body.releaseNotes.trim()) {
    decision.releaseNotes = body.releaseNotes.trim()
  }

  if (typeof body.reason === 'string') {
    decision.reason = body.reason
  }

  return decision
}

/** Convert a validated decision into the electron-updater check result payload. */
export function serverDecisionToUpdateInfo(decision: ServerUpdateDecision): UpdateInfo {
  if (
    !decision.updateAvailable ||
    !decision.targetVersion ||
    !decision.downloadUrl ||
    !decision.sha512
  ) {
    throw new Error('更新服务器没有返回可用的安装包')
  }

  return {
    version: decision.targetVersion,
    files: [
      {
        url: decision.downloadUrl,
        sha512: decision.sha512,
        ...(decision.size ? { size: decision.size } : {})
      }
    ],
    releaseDate: new Date().toISOString(),
    releaseNotes: decision.releaseNotes ?? null,
    path: '',
    sha512: ''
  }
}

/**
 * electron-updater only needs resolveFiles() and a couple of provider flags to
 * download from an absolute URL. Differential download is deliberately off:
 * the server controls the target artifact and does not publish old blockmaps.
 */
export function serverDecisionProvider(info: UpdateInfo): UpdateInfoAndProvider['provider'] {
  const files = info.files.map(file => ({ url: new URL(file.url), info: file }))

  return {
    getLatestVersion: async () => info,
    resolveFiles: () => files,
    getBlockMapFiles: () => [],
    isUseMultipleRangeRequest: false,
    fileExtraDownloadHeaders: null,
    setRequestHeaders: () => undefined
  } as unknown as UpdateInfoAndProvider['provider']
}

export type FetchServerDecision = (
  url: string,
  request: ServerDecisionRequest,
  signal?: AbortSignal
) => Promise<ServerUpdateDecision>

/** Default HTTP transport; tests inject a fake to avoid a live webapp. */
export const fetchServerDecision: FetchServerDecision = async (url, request, signal) => {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
    signal
  })

  if (!response.ok) {
    throw new Error(`更新服务器返回 HTTP ${response.status}`)
  }

  return parseServerDecision(await response.json())
}
