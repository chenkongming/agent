import { useStore } from '@nanostores/react'
import { useState } from 'react'

import { Codicon } from '@/components/ui/codicon'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Tip } from '@/components/ui/tooltip'
import { $globalNavEffectiveWidth, globalNavProgress } from '@/store/global-nav'
import { useTheme } from '@/themes/context'

import {
  clearShibeiSession,
  readShibeiSession,
  ShibeiLoginDialog,
  type ShibeiSession
} from '../settings/shibei-login-dialog'

import { $widthClass } from './breakpoints'
import { useRailMenuCollisionPadding } from './portal-status-menu'

const APPEARANCE_OPTIONS = [
  { id: 'light' as const, label: '浅色' },
  { id: 'dark' as const, label: '深色' }
]

/**
 * The rail foot's account row. Signed out it is the platform sign-in button; signed in it shows the
 * platform's `userFullName` and opens a menu with the appearance switch and sign-out.
 *
 * It sits beside Settings and stays put even when the menu config hides that row, because without it
 * there is no way into the platform account at all.
 */
export function PortalAccountMenu() {
  const { resolvedMode, setMode } = useTheme()
  const [session, setSession] = useState<ShibeiSession | null>(() => readShibeiSession())
  const [menuOpen, setMenuOpen] = useState(false)
  const [signInOpen, setSignInOpen] = useState(false)
  const width = useStore($globalNavEffectiveWidth)
  const compact = useStore($widthClass) === 'compact'
  const collapsed = globalNavProgress(width) === 0 || compact
  const collisionPadding = useRailMenuCollisionPadding()

  const signOut = () => {
    clearShibeiSession()
    setSession(null)
    setMenuOpen(false)
  }

  if (!session) {
    return (
      <>
        <Tip disabled={!collapsed} label="登录" placement="left-rail">
          <button
            aria-label="登录"
            className="portal-nav-row"
            data-nav-spot="account"
            onClick={() => setSignInOpen(true)}
            type="button"
          >
            <span aria-hidden className="portal-nav-row-icon">
              <Codicon name="sign-in" />
            </span>
            <span className="portal-nav-row-label">登录</span>
          </button>
        </Tip>
        {signInOpen && (
          <ShibeiLoginDialog
            onClose={() => setSignInOpen(false)}
            onSignedIn={next => {
              setSession(next)
              setSignInOpen(false)
            }}
          />
        )}
      </>
    )
  }

  return (
    <Popover onOpenChange={setMenuOpen} open={menuOpen}>
      <Tip disabled={!collapsed} label={session.name} placement="left-rail">
        <PopoverTrigger asChild>
          <button aria-label={session.name} className="portal-nav-row" data-nav-spot="account" type="button">
            <span aria-hidden className="portal-nav-row-icon">
              <Codicon name="account" />
            </span>
            <span className="portal-nav-row-label">{session.name}</span>
          </button>
        </PopoverTrigger>
      </Tip>
      <PopoverContent
        align="end"
        aria-label={session.name}
        className="portal-rail-popover w-60 p-1"
        collisionPadding={collisionPadding}
        data-slot="account-menu"
        side="right"
        sideOffset={0}
        variant="menu"
      >
        <div className="flex items-center justify-between gap-3 rounded-(--portal-radius-control,0.125rem) px-2 py-1.5">
          <span className="flex items-center gap-2 text-[length:var(--conversation-caption-font-size)] text-(--ui-text-primary)">
            <Codicon name="symbol-color" />
            外观
          </span>
          <SegmentedControl onChange={setMode} options={APPEARANCE_OPTIONS} value={resolvedMode} />
        </div>
        <div aria-hidden className="my-1 h-px bg-(--ui-bg-quaternary)" />
        <button
          className="flex w-full items-center gap-2 rounded-(--portal-radius-control,0.125rem) px-2 py-1.5 text-left text-[length:var(--conversation-caption-font-size)] text-(--ui-text-primary) hover:bg-(--ui-bg-tertiary)"
          onClick={signOut}
          type="button"
        >
          <Codicon name="sign-out" />
          退出登录
        </button>
      </PopoverContent>
    </Popover>
  )
}
