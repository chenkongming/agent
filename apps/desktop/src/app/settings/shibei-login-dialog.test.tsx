// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.fn<(...args: unknown[]) => Promise<unknown>>()

vi.mock('@/api/client', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()),
  hermesApi: (request: unknown) => api(request)
}))

const { ShibeiLoginDialog } = await import('./shibei-login-dialog')

const mount = () => render(<ShibeiLoginDialog onClose={() => {}} onSignedIn={() => {}} />)

const challengeCalls = () =>
  api.mock.calls.filter(([request]) => (request as { path?: string }).path === '/api/shibei/challenge')

beforeEach(() => {
  localStorage.clear()
  api.mockReset()
  api.mockImplementation(async request => {
    const path = (request as { path: string }).path
    if (path === '/api/shibei/challenge') {
      return { captcha: null }
    }
    if (path === '/api/shibei/login') {
      throw new Error(
        "Error invoking remote method 'hermes:api': Error: 401: {\"detail\":\"账号或密码错误\"}"
      )
    }
    return {}
  })
})

afterEach(() => cleanup())

describe('ShibeiLoginDialog', () => {
  it('routes auth calls to the local gateway only', async () => {
    mount()

    await waitFor(() => {
      expect(challengeCalls()).toHaveLength(1)
    })
    expect(api.mock.calls[0][0]).toMatchObject({ connectionId: 'local' })
  })

  it('keeps the password error visible while the captcha rotates', async () => {
    mount()

    await waitFor(() => expect(challengeCalls()).toHaveLength(1))
    fireEvent.change(screen.getByLabelText('账号'), { target: { value: 'zhangsan' } })
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'wrong' } })
    fireEvent.click(screen.getByRole('button', { name: '登录' }))

    expect(await screen.findByText('账号或密码错误')).toBeTruthy()
    await waitFor(() => expect(challengeCalls()).toHaveLength(2))

    // The second challenge request must not wipe the sign-in error.
    expect(screen.getByText('账号或密码错误')).toBeTruthy()
    expect(screen.queryByText(/Error invoking remote method/)).toBeNull()
    expect(api.mock.calls.find(([request]) => (request as { path?: string }).path === '/api/shibei/login')?.[0]).toMatchObject({
      connectionId: 'local'
    })
  })

  it('shows an actionable message when the gateway does not support sign-in', async () => {
    api.mockImplementation(async request => {
      if ((request as { path: string }).path === '/api/shibei/challenge') {
        throw new Error('Error invoking remote method \'hermes:api\': Error: 405: {"detail":"Method Not Allowed"}')
      }
      return {}
    })

    mount()

    expect(await screen.findByText(/当前连接的后端不支持中能拾贝登录/)).toBeTruthy()
  })
})
