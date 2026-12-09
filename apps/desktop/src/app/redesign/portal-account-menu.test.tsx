import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { RootTooltipProvider } from '@/components/ui/tooltip'

import type * as shibeiLoginDialog from '../settings/shibei-login-dialog'

const setMode = vi.fn()

vi.mock('@/themes/context', () => ({
  useTheme: () => ({ mode: 'dark', resolvedMode: 'dark', setMode })
}))

vi.mock('../settings/shibei-login-dialog', async importOriginal => {
  const actual = await importOriginal<typeof shibeiLoginDialog>()

  return {
    ...actual,
    ShibeiLoginDialog: ({ onSignedIn }: { onClose: () => void; onSignedIn: (next: unknown) => void }) => (
      <button onClick={() => onSignedIn({ account: 'zhangsan', name: '张三丰' })} type="button">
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
  setMode.mockReset()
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

  it('opens a menu with appearance and sign-out', () => {
    localStorage.setItem(
      'cecw.shibei.session',
      JSON.stringify({ account: 'zhangsan', name: '张三丰' })
    )
    mount()
    fireEvent.click(screen.getByRole('button', { name: '张三丰' }))

    expect(screen.getByText('外观')).toBeTruthy()
    expect(screen.getByRole('button', { name: '浅色' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '深色' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '退出登录' })).toBeTruthy()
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
