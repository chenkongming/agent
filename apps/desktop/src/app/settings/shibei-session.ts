import { atom } from 'nanostores'

import { hermesApi } from '@/api/client'

/**
 * 中能拾贝会话：一处存储、一处刷新、一处失效。
 *
 * 与 llmaip-web 的 `auth-token-refresh` + 请求拦截器等价，但桌面端没有 axios
 * 拦截器可挂（请求走 IPC），所以把闭环收敛到 `withShibeiAuth`：
 * 调用 → 401 → 刷新一次 → 重试；刷新失败即清会话并要求重新登录。
 */

/** The platforms a user can sign in to. Value is the API base the whole auth flow talks to. */
export const SHIBEI_ENVIRONMENTS = [
  { label: '测试环境', value: 'http://192.168.7.43:8084/api' },
  { label: '生产环境', value: 'http://192.168.8.245:8084/api' }
] as const

const DEFAULT_BASE = SHIBEI_ENVIRONMENTS[0].value
const STORAGE_KEY = 'cecw.shibei.session'
const BASE_KEY = 'cecw.shibei.base'
const REMEMBERED_KEY = 'cecw.shibei.remembered'

/** Credentials restored into the login form when "remember password" was checked. */
export interface RememberedCredentials {
  account: string
  password: string
}

type RememberedMap = Record<string, RememberedCredentials>

function readRememberedMap(): RememberedMap {
  try {
    const raw = localStorage.getItem(REMEMBERED_KEY)
    if (!raw) {
      return {}
    }
    const parsed = JSON.parse(raw) as RememberedMap
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

/** Credentials remembered for one environment, or null. Keyed by API base so test
 * and production accounts never leak into each other. */
export function readRememberedCredentials(baseUrl: string): RememberedCredentials | null {
  const entry = readRememberedMap()[baseUrl]
  return entry && typeof entry.account === 'string' && typeof entry.password === 'string' ? entry : null
}

/** Persist the credentials for one environment when the user opts in. */
export function saveRememberedCredentials(baseUrl: string, account: string, password: string): void {
  const map = readRememberedMap()
  map[baseUrl] = { account, password }
  localStorage.setItem(REMEMBERED_KEY, JSON.stringify(map))
}

/** Forget the credentials for one environment (user unchecked "remember"). */
export function clearRememberedCredentials(baseUrl: string): void {
  const map = readRememberedMap()
  delete map[baseUrl]
  localStorage.setItem(REMEMBERED_KEY, JSON.stringify(map))
}

export interface ShibeiSession {
  account: string
  name: string
  user?: Record<string, unknown>
  tenants?: Array<Record<string, unknown>>
  /** Credentials kept for the profile / avatar proxy calls after sign-in. */
  accessToken?: string
  refreshToken?: string
  baseUrl?: string
  /** Data URL of the user's photo, fetched with the token behind the platform. */
  avatar?: string
}

export function readShibeiSession(): ShibeiSession | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) {
      return null
    }
    const parsed = JSON.parse(raw) as ShibeiSession
    if (!parsed.account) {
      return null
    }
    // Sessions saved before the baseUrl field was added kept the address only in
    // BASE_KEY. Without it the profile/avatar proxy calls bail out and the dialog
    // shows the stale login snapshot (opaque app ids instead of tenant names).
    if (!parsed.baseUrl) {
      const saved = localStorage.getItem(BASE_KEY)
      parsed.baseUrl = SHIBEI_ENVIRONMENTS.some(env => env.value === saved) ? saved! : DEFAULT_BASE
    }
    return parsed
  } catch {
    return null
  }
}

export function savedShibeiBase(): string {
  const saved = localStorage.getItem(BASE_KEY)
  // A previously hand-typed address is no longer one of the offered environments.
  return SHIBEI_ENVIRONMENTS.some(env => env.value === saved) ? saved! : DEFAULT_BASE
}

/** The signed-in session, or null. One atom so a 401 anywhere clears every surface at once. */
export const $shibeiSession = atom<ShibeiSession | null>(readShibeiSession())

/**
 * Re-read storage into the atom.
 *
 * The atom is seeded at module load, but localStorage is shared across windows and
 * can change under us (another window signs in or out). Hydrating on mount keeps the
 * atom honest without making every surface read storage itself. A signed-out state
 * stays signed out: the sign-out path clears storage too.
 */
export function hydrateShibeiSession(): void {
  const stored = readShibeiSession()
  if (stored) {
    $shibeiSession.set(stored)
  }
}

/** Set when the session died on us (a refresh the platform refused) so the rail opens sign-in. */
export const $shibeiReauthRequired = atom(false)

/** Persist a session and publish it. */
export function saveShibeiSession(session: ShibeiSession): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(session))
  if (session.baseUrl) {
    localStorage.setItem(BASE_KEY, session.baseUrl)
  }
  $shibeiSession.set(session)
}

/** Drops the stored platform session. The address survives: the next sign-in prefills it. */
export function clearShibeiSession(): void {
  localStorage.removeItem(STORAGE_KEY)
  $shibeiSession.set(null)
}

/**
 * The status an `hermesApi` rejection carries.
 *
 * Over IPC Electron keeps only the message, so the structured `statusCode` a main
 * process error had is gone; `httpStatusError` writes it as a `<status>: <body>`
 * prefix, which is what every renderer-side classifier reads.
 */
export function shibeiStatusOf(error: unknown): number {
  if (error && typeof error === 'object') {
    const structured = (error as { statusCode?: unknown; status?: unknown })
    if (typeof structured.statusCode === 'number') {
      return structured.statusCode
    }
    if (structured.status === 401) {
      return 401
    }
  }
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  return Number(/^(\d{3}):/.exec(message)?.[1] ?? 0)
}

/** A lapsed platform token. Only 401 refreshes: a 403 is a real permission denial, not expiry. */
export function isShibeiUnauthorized(error: unknown): boolean {
  return shibeiStatusOf(error) === 401
}

/**
 * Turn an `hermes:api` rejection into text a user can act on.
 *
 * Electron strips structured fields off IPC errors, so the renderer only sees
 * `Error invoking remote method 'hermes:api': Error: <status>: <body>`. Showing
 * that verbatim is useless: a 405 from an older/non-Webapp gateway needs to
 * say *which gateway* to use, and a wrong password already arrives as the
 * platform's own message in the body.
 */
export function shibeiErrorMessage(reason: unknown, fallback = '登录失败'): string {
  const raw = reason instanceof Error ? reason.message : typeof reason === 'string' ? reason : ''
  const cleaned = raw.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/, '')
  const match = /^(\d{3}):\s*([\s\S]*)$/.exec(cleaned)
  const status = match ? Number(match[1]) : 0
  const body = (match?.[2] ?? cleaned).trim()
  let parsed: unknown = body

  try {
    parsed = JSON.parse(body)
  } catch {
    // Plain text detail — already the best message we have.
  }

  const nested = parsed && typeof parsed === 'object' ? (parsed as { detail?: unknown }).detail : undefined
  const detail = (typeof nested === 'string' ? nested : body).trim()

  if (status === 405) {
    return '当前连接的后端不支持中能拾贝登录，请切换到本机网关或重启 cecwagent 后重试'
  }
  // 平台用英文拒绝凭据（400 + "Bad credentials" / "access_denied"），而网关把所有
  // 平台错误统一包成 502，下面的状态码分支无法把它和真正的平台故障区分开，
  // 结果把英文原文透传给用户。先按平台文案识别凭据错误，给出可操作的中文提示。
  if (/bad credentials|access_denied|invalid_grant|invalid_client|用户名或密码错误/i.test(detail)) {
    return '账号或密码错误，请重新输入'
  }
  if (status === 401 || status === 403) {
    return detail || '账号或密码错误，请重新输入'
  }
  if (status === 400) {
    return detail || '请检查账号、密码和验证码'
  }
  if (status >= 500) {
    return detail || '平台服务暂时不可用，请稍后重试'
  }
  return detail || fallback
}

function expireSession(): void {
  clearShibeiSession()
  $shibeiReauthRequired.set(true)
}

let refreshing: Promise<ShibeiSession> | null = null

async function performRefresh(): Promise<ShibeiSession> {
  const session = $shibeiSession.get()
  if (!session?.refreshToken || !session.baseUrl) {
    throw new Error('登录已失效，请重新登录')
  }
  const result = await hermesApi<{ accessToken: string; refreshToken: string }>({
    connectionId: 'local',
    path: '/api/shibei/refresh',
    method: 'POST',
    body: { baseUrl: session.baseUrl, refreshToken: session.refreshToken }
  })
  const next: ShibeiSession = {
    ...session,
    accessToken: result.accessToken,
    refreshToken: result.refreshToken || session.refreshToken
  }
  saveShibeiSession(next)
  return next
}

/** Concurrent 401s share one refresh, exactly like llmaip-web's single `refreshing` flag. */
export function refreshShibeiSession(): Promise<ShibeiSession> {
  if (!refreshing) {
    refreshing = performRefresh().finally(() => {
      refreshing = null
    })
  }
  return refreshing
}

/**
 * Run a platform call under the session: 401 → refresh once → retry.
 * A refused refresh ends the session and flags sign-in, which is the closed loop.
 */
export async function withShibeiAuth<T>(run: (session: ShibeiSession) => Promise<T>): Promise<T> {
  const session = $shibeiSession.get()
  if (!session) {
    throw new Error('登录已失效，请重新登录')
  }

  try {
    return await run(session)
  } catch (error) {
    if (!isShibeiUnauthorized(error)) {
      throw error
    }
  }

  let next: ShibeiSession
  try {
    next = await refreshShibeiSession()
  } catch (error) {
    // Only a refused refresh token ends the session. A platform fault (502) or a
    // transport error leaves the stored session intact so the next call can retry
    // instead of kicking the user back to sign-in for a transient outage.
    if (isShibeiUnauthorized(error)) {
      expireSession()
    }
    throw error
  }

  try {
    return await run(next)
  } catch (error) {
    if (isShibeiUnauthorized(error)) {
      expireSession()
    }
    throw error
  }
}
