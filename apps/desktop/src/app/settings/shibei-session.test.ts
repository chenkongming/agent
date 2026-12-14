// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.fn<(request: unknown) => Promise<unknown>>()

vi.mock('@/api/client', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()),
  hermesApi: (request: unknown) => api(request)
}))

const {
  $shibeiReauthRequired,
  $shibeiSession,
  clearRememberedCredentials,
  clearShibeiSession,
  isShibeiUnauthorized,
  readRememberedCredentials,
  refreshShibeiSession,
  saveRememberedCredentials,
  saveShibeiSession,
  shibeiErrorMessage,
  shibeiStatusOf,
  withShibeiAuth
} = await import('./shibei-session')

const SESSION = {
  account: 'zhangsan',
  name: '张三丰',
  accessToken: 'access-old',
  refreshToken: 'refresh-old',
  baseUrl: 'http://192.168.7.43:8084/api'
}

/** The `<status>: <body>` shape an IPC rejection keeps after Electron strips statusCode. */
function httpError(status: number, body = '') {
  return new Error(`${status}: ${body}`)
}

beforeEach(() => {
  localStorage.clear()
  $shibeiSession.set(null)
  $shibeiReauthRequired.set(false)
  api.mockReset()
})

describe('shibeiStatusOf', () => {
  it('reads the status prefix the IPC boundary keeps', () => {
    expect(shibeiStatusOf(httpError(401))).toBe(401)
    expect(shibeiStatusOf(httpError(502, '平台返回 HTTP 502'))).toBe(502)
  })

  it('prefers a structured statusCode when one survives', () => {
    const error = Object.assign(new Error('boom'), { statusCode: 401 })
    expect(shibeiStatusOf(error)).toBe(401)
  })

  it('treats anything else as unknown rather than unauthorised', () => {
    expect(shibeiStatusOf(new Error('网络错误'))).toBe(0)
    expect(shibeiStatusOf(undefined)).toBe(0)
  })
})

describe('remembered credentials', () => {
  const testBase = 'http://192.168.7.43:8084/api'
  const prodBase = 'http://192.168.8.245:8084/api'

  it('stores and reads credentials per environment', () => {
    expect(readRememberedCredentials(testBase)).toBeNull()
    saveRememberedCredentials(testBase, 'admin', 'secret')

    expect(readRememberedCredentials(testBase)).toEqual({ account: 'admin', password: 'secret' })
    // A different environment must not inherit the credentials.
    expect(readRememberedCredentials(prodBase)).toBeNull()
  })

  it('clears only the requested environment', () => {
    saveRememberedCredentials(testBase, 'admin', 'test-secret')
    saveRememberedCredentials(prodBase, 'admin', 'prod-secret')

    clearRememberedCredentials(testBase)

    expect(readRememberedCredentials(testBase)).toBeNull()
    expect(readRememberedCredentials(prodBase)).toEqual({ account: 'admin', password: 'prod-secret' })
  })
})

describe('isShibeiUnauthorized', () => {
  it('refreshes only on 401 — a 403 is a real permission denial', () => {
    expect(isShibeiUnauthorized(httpError(401))).toBe(true)
    expect(isShibeiUnauthorized(httpError(403))).toBe(false)
  })
})

describe('shibeiErrorMessage', () => {
  it('strips the IPC wrapper and reads the platform detail', () => {
    const error = new Error(
      "Error invoking remote method 'hermes:api': Error: 401: {\"detail\":\"账号或密码错误\"}"
    )
    expect(shibeiErrorMessage(error)).toBe('账号或密码错误')
  })

  it('turns a 405 into an actionable gateway hint', () => {
    const error = new Error('Error invoking remote method \'hermes:api\': Error: 405: {"detail":"Method Not Allowed"}')
    expect(shibeiErrorMessage(error)).toBe(
      '当前连接的后端不支持中能拾贝登录，请切换到本机网关或重启 cecwagent 后重试'
    )
  })

  it('keeps plain-text details and honours the caller fallback', () => {
    expect(shibeiErrorMessage(new Error('400: 请填写验证码'), '获取验证码失败')).toBe('请填写验证码')
    expect(shibeiErrorMessage(undefined, '获取验证码失败')).toBe('获取验证码失败')
  })

  it('surfaces platform faults rather than raw IPC text', () => {
    const error = new Error('502: {"detail":"平台服务暂时不可用"}')
    expect(shibeiErrorMessage(error)).toBe('平台服务暂时不可用')
  })

  it('translates the platform English credential rejection instead of leaking it', () => {
    // The gateway wraps the platform's 400 "Bad credentials" into a 502, so the
    // status alone cannot tell a wrong password from an outage. The message must
    // still come back in Chinese and point at the account/password.
    const errors = [
      new Error('502: {"detail":"Bad credentials"}'),
      new Error('400: {"detail":"access_denied"}'),
      new Error('502: {"detail":"invalid_grant"}'),
      new Error('401: {"detail":"Bad credentials"}')
    ]
    for (const error of errors) {
      expect(shibeiErrorMessage(error)).toBe('账号或密码错误，请重新输入')
    }
  })
})

describe('withShibeiAuth', () => {
  it('passes the call straight through while the token is valid', async () => {
    saveShibeiSession({ ...SESSION })
    const run = vi.fn(async () => 'ok')

    await expect(withShibeiAuth(run)).resolves.toBe('ok')
    expect(run).toHaveBeenCalledTimes(1)
    expect(api).not.toHaveBeenCalled()
  })

  it('refreshes once on 401, persists the new pair and retries with it', async () => {
    saveShibeiSession({ ...SESSION })
    api.mockResolvedValueOnce({ accessToken: 'access-new', refreshToken: 'refresh-new' })

    const seen: string[] = []
    const run = vi.fn(async (session: { accessToken?: string }) => {
      seen.push(String(session.accessToken))
      if (session.accessToken === 'access-old') {
        throw httpError(401)
      }
      return 'ok'
    })

    await expect(withShibeiAuth(run)).resolves.toBe('ok')

    expect(api).toHaveBeenCalledWith(
      expect.objectContaining({
        path: '/api/shibei/refresh',
        body: { baseUrl: SESSION.baseUrl, refreshToken: 'refresh-old' }
      })
    )
    expect(seen).toEqual(['access-old', 'access-new'])
    expect($shibeiSession.get()?.accessToken).toBe('access-new')
    expect($shibeiSession.get()?.refreshToken).toBe('refresh-new')
    expect(localStorage.getItem('cecw.shibei.session')).toContain('access-new')
  })

  it('shares one refresh across concurrent 401s', async () => {
    saveShibeiSession({ ...SESSION })
    api.mockResolvedValue({ accessToken: 'access-new', refreshToken: 'refresh-new' })

    const run = vi.fn(async (session: { accessToken?: string }) => {
      if (session.accessToken === 'access-old') {
        throw httpError(401)
      }
      return 'ok'
    })

    await expect(Promise.all([withShibeiAuth(run), withShibeiAuth(run)])).resolves.toEqual(['ok', 'ok'])

    const refreshes = api.mock.calls.filter(
      ([request]) => (request as { path?: string }).path === '/api/shibei/refresh'
    )
    expect(refreshes).toHaveLength(1)
  })

  it('ends the session and asks for sign-in when the refresh is refused', async () => {
    saveShibeiSession({ ...SESSION })
    api.mockRejectedValueOnce(httpError(401, '登录已失效'))

    const run = vi.fn(async () => {
      throw httpError(401)
    })

    await expect(withShibeiAuth(run)).rejects.toThrow()

    expect($shibeiSession.get()).toBeNull()
    expect($shibeiReauthRequired.get()).toBe(true)
    expect(localStorage.getItem('cecw.shibei.session')).toBeNull()
  })

  it('keeps the session when the refresh fails for a platform fault, not expiry', async () => {
    saveShibeiSession({ ...SESSION })
    api.mockRejectedValueOnce(httpError(502, '平台返回 HTTP 502'))

    const run = vi.fn(async () => {
      throw httpError(401)
    })

    await expect(withShibeiAuth(run)).rejects.toThrow()
    expect($shibeiSession.get()?.accessToken).toBe('access-old')
  })

  it('does not refresh on a non-401 failure', async () => {
    saveShibeiSession({ ...SESSION })
    const run = vi.fn(async () => {
      throw httpError(500)
    })

    await expect(withShibeiAuth(run)).rejects.toThrow()
    expect(api).not.toHaveBeenCalled()
    expect($shibeiSession.get()?.accessToken).toBe('access-old')
  })

  it('refuses to run without a session', async () => {
    await expect(withShibeiAuth(async () => 'ok')).rejects.toThrow('登录已失效')
  })
})

describe('refreshShibeiSession', () => {
  it('refuses to refresh without a stored refresh token', async () => {
    saveShibeiSession({ account: 'zhangsan', name: '张三丰' })
    await expect(refreshShibeiSession()).rejects.toThrow('登录已失效')
  })

  it('clears on sign-out so the rail returns to the sign-in row', () => {
    saveShibeiSession({ ...SESSION })
    clearShibeiSession()

    expect($shibeiSession.get()).toBeNull()
    expect(localStorage.getItem('cecw.shibei.session')).toBeNull()
  })
})
