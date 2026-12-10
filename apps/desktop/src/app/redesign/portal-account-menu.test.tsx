import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { RootTooltipProvider } from '@/components/ui/tooltip'

import type * as shibeiLoginDialog from '../settings/shibei-login-dialog'

const sessionStore = await import('../settings/shibei-session')

const setMode = vi.fn()
const api = vi.fn<(...args: unknown[]) => Promise<unknown>>()

vi.mock('@/api/client', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()),
  hermesApi: (request: unknown) => api(request)
}))

vi.mock('@/themes/context', () => ({
  useTheme: () => ({ mode: 'dark', resolvedMode: 'dark', setMode })
}))

vi.mock('../settings/shibei-login-dialog', async importOriginal => {
  const actual = await importOriginal<typeof shibeiLoginDialog>()
  const session = await import('../settings/shibei-session')

  return {
    ...actual,
    ShibeiLoginDialog: ({ onSignedIn }: { onClose: () => void; onSignedIn: (next: unknown) => void }) => (
      <button
        onClick={() => {
          // Mirror the real dialog: it persists through the shared session store,
          // which is what the rail actually reads.
          session.saveShibeiSession({ account: 'zhangsan', name: '张三丰' })
          onSignedIn({ account: 'zhangsan', name: '张三丰' })
        }}
        type="button"
      >
        提交登录
      </button>
    )
  }
})

const { PortalAccountMenu } = await import('./portal-account-menu')

function mount() {
  return render(
    <RootTooltipProvider>
      <PortalAccountMenu />
    </RootTooltipProvider>
  )
}

beforeEach(() => {
  localStorage.clear()
  // The session atom outlives a test file's cases; reset it with storage.
  sessionStore.$shibeiSession.set(null)
  sessionStore.$shibeiReauthRequired.set(false)
  setMode.mockReset()
  api.mockReset().mockImplementation(async request => {
    const path = (request as { path: string }).path
    if (path === '/api/shibei/avatar') {
      return { image: 'data:image/png;base64,iVBORw0KGgo=' }
    }
    if (path === '/api/shibei/profile') {
      return {
        user: { userFullName: '张三丰', userAccount: 'zhangsan', orgName: '中能拾贝' },
        tenants: [
          { tenant_name: '中文空间甲', tenantName: 'tenant-a', appName: 'org' },
          { tenant_name: '中文空间乙', tenantId: 'tenant-b' }
        ]
      }
    }
    return {}
  })
})

afterEach(() => cleanup())

describe('the rail account row', () => {
  it('offers sign-in while signed out', () => {
    mount()

    expect(screen.getByRole('button', { name: '登录' })).toBeTruthy()
  })

  it('opens the platform sign-in dialog', () => {
    mount()
    fireEvent.click(screen.getByRole('button', { name: '登录' }))

    expect(screen.getByRole('button', { name: '提交登录' })).toBeTruthy()
  })

  it('shows the platform user name once signed in', () => {
    mount()
    fireEvent.click(screen.getByRole('button', { name: '登录' }))
    fireEvent.click(screen.getByRole('button', { name: '提交登录' }))

    expect(screen.getByRole('button', { name: '张三丰' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: '登录' })).toBeNull()
  })

  it('opens a menu above the name with personal info, appearance and sign-out', () => {
    localStorage.setItem(
      'cecw.shibei.session',
      JSON.stringify({ account: 'zhangsan', name: '张三丰' })
    )
    mount()
    fireEvent.click(screen.getByRole('button', { name: '张三丰' }))

    const menu = window.document.querySelector('[data-slot="account-menu"]')
    expect(menu).toBeTruthy()
    expect(menu?.getAttribute('data-side')).toBe('top')
    expect(screen.getByRole('button', { name: '个人信息' })).toBeTruthy()
    expect(screen.getByText('外观')).toBeTruthy()
    expect(screen.getByRole('button', { name: '浅色' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '深色' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '退出登录' })).toBeTruthy()
  })

  it('shows live profile data and space permissions from the platform', async () => {
    localStorage.setItem(
      'cecw.shibei.session',
      JSON.stringify({
        account: 'zhangsan',
        name: '张三丰',
        accessToken: 'token',
        baseUrl: 'http://192.168.7.43:8084/api'
      })
    )
    mount()
    fireEvent.click(screen.getByRole('button', { name: '张三丰' }))
    fireEvent.click(screen.getByRole('button', { name: '个人信息' }))

    expect(await screen.findByText('个人信息')).toBeTruthy()
    expect(screen.getByText('中能拾贝')).toBeTruthy()
    expect(screen.getByText('中文空间甲')).toBeTruthy()
    expect(screen.getByText('中文空间乙')).toBeTruthy()
    expect(screen.queryByText('tenant-a')).toBeNull()
    expect(screen.queryByText('org')).toBeNull()
    expect(api).toHaveBeenCalledWith(
      expect.objectContaining({ path: '/api/shibei/profile', method: 'POST' })
    )
  })

  it('recovers the base from legacy sessions so live space names still load', async () => {
    // Sessions saved before baseUrl was part of the record kept only accessToken in
    // the JSON and the address in the separate BASE_KEY.
    localStorage.setItem(
      'cecw.shibei.base',
      'http://192.168.7.43:8084/api'
    )
    localStorage.setItem(
      'cecw.shibei.session',
      JSON.stringify({
        account: 'zhangsan',
        name: '张三丰',
        accessToken: 'token',
        tenants: [{ appName: 'org' }, { appName: 'agents' }]
      })
    )
    mount()
    fireEvent.click(screen.getByRole('button', { name: '张三丰' }))
    fireEvent.click(screen.getByRole('button', { name: '个人信息' }))

    expect(await screen.findByText('中文空间甲')).toBeTruthy()
    expect(screen.queryByText('org')).toBeNull()
    expect(api).toHaveBeenCalledWith(
      expect.objectContaining({
        path: '/api/shibei/profile',
        body: expect.objectContaining({ baseUrl: 'http://192.168.7.43:8084/api' })
      })
    )
  })

  it('renders the platform avatar next to the user name', async () => {
    localStorage.setItem(
      'cecw.shibei.session',
      JSON.stringify({
        account: 'zhangsan',
        name: '张三丰',
        user: { userImageUrl: '4137025669188096' },
        accessToken: 'token',
        baseUrl: 'http://192.168.7.43:8084/api'
      })
    )
    mount()

    await vi.waitFor(() => {
      expect(window.document.querySelector('.portal-account-avatar img')).toBeTruthy()
    })
    const image = window.document.querySelector('.portal-account-avatar img') as HTMLImageElement
    expect(image.src).toContain('data:image/png;base64')
    expect(api).toHaveBeenCalledWith(
      expect.objectContaining({
        path: '/api/shibei/avatar',
        body: expect.objectContaining({ fileId: '4137025669188096' })
      })
    )
  })

  it('switches the appearance mode', () => {
    localStorage.setItem(
      'cecw.shibei.session',
      JSON.stringify({ account: 'zhangsan', name: '张三丰' })
    )
    mount()
    fireEvent.click(screen.getByRole('button', { name: '张三丰' }))
    fireEvent.click(screen.getByRole('button', { name: '浅色' }))

    expect(setMode).toHaveBeenCalledWith('light')
  })

  it('signs out back to the sign-in row', () => {
    localStorage.setItem(
      'cecw.shibei.session',
      JSON.stringify({ account: 'zhangsan', name: '张三丰' })
    )
    mount()
    fireEvent.click(screen.getByRole('button', { name: '张三丰' }))
    fireEvent.click(screen.getByRole('button', { name: '退出登录' }))

    expect(screen.getByRole('button', { name: '登录' })).toBeTruthy()
    expect(localStorage.getItem('cecw.shibei.session')).toBeNull()
  })
})
