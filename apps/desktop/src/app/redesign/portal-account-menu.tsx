import { useStore } from '@nanostores/react'
import { useEffect, useState } from 'react'

import { hermesApi } from '@/api/client'
import { Codicon } from '@/components/ui/codicon'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Tip } from '@/components/ui/tooltip'
import { AccountCrisp, AppearanceCrisp, SignOutCrisp } from '@/lib/icons'
import { $globalNavEffectiveWidth, globalNavProgress } from '@/store/global-nav'
import { useTheme } from '@/themes/context'

import { ShibeiLoginDialog } from '../settings/shibei-login-dialog'
import {
  $shibeiReauthRequired,
  $shibeiSession,
  clearShibeiSession,
  hydrateShibeiSession,
  type ShibeiSession,
  withShibeiAuth
} from '../settings/shibei-session'

import { $widthClass } from './breakpoints'
import { useRailMenuCollisionPadding } from './portal-status-menu'

const APPEARANCE_OPTIONS = [
  { id: 'light' as const, label: '浅色' },
  { id: 'dark' as const, label: '深色' }
]

/** Fields Personal info shows, with the platform's own key names kept as fallbacks. */
const PROFILE_FIELDS = [
  { key: 'userFullName', label: '姓名', more: ['userAccount', 'account'] },
  { key: 'userAccount', label: '账号' },
  { key: 'orgName', label: '组织' },
  { key: 'deptName', label: '部门' },
  { key: 'userPhone', label: '手机', more: ['phone', 'mobile'] },
  { key: 'userEmail', label: '邮箱', more: ['email'] }
] as const

function profileValue(user: Record<string, unknown>, keys: readonly string[]): string {
  for (const key of keys) {
    const value = user[key]
    if (typeof value === 'string' && value.trim()) {
      return value
    }
    if (typeof value === 'number') {
      return String(value)
    }
  }
  return ''
}

function tenantNames(tenants: unknown): string[] {
  if (!Array.isArray(tenants)) {
    return []
  }
  return tenants
    .map(item => {
      if (!item || typeof item !== 'object') {
        return ''
      }
      const row = item as Record<string, unknown>
      // The platform's tenant list names the space in `tenant_name`; the other keys are
      // app/folder names or ids and read as opaque codes (org, agents, flow-app, …).
      const value =
        row.tenant_name || row.tenantName || row.appName || row.orgName || row.name || row.tenantId
      return typeof value === 'string' || typeof value === 'number' ? String(value) : ''
    })
    .filter(Boolean)
}

/** Loads the avatar bytes behind the platform's bearer token. `<img>` cannot set that header. */
function useShibeiAvatar(session: ShibeiSession | null): string {
  const [avatar, setAvatar] = useState(() => session?.avatar ?? '')

  useEffect(() => {
    if (!session) {
      setAvatar('')
      return
    }
    if (avatar) {
      return
    }
    const fileId = session.user?.userImageUrl
    if (typeof fileId !== 'string' || !fileId.trim() || !session.accessToken || !session.baseUrl) {
      return
    }
    let alive = true
    void withShibeiAuth(current =>
      hermesApi<{ image: string }>({
        connectionId: 'local',
        path: '/api/shibei/avatar',
        method: 'POST',
        body: { baseUrl: current.baseUrl, accessToken: current.accessToken, fileId }
      })
    )
      .then(result => {
        if (alive) {
          setAvatar(result.image)
        }
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
    // Fetch once per session; `avatar` is the fetched value, not an input.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session])

  return avatar
}

function ProfileDialog({ session, onClose }: { session: ShibeiSession; onClose: () => void }) {
  const [user, setUser] = useState<Record<string, unknown>>(session.user ?? {})
  const [tenants, setTenants] = useState<unknown>(session.tenants)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!session.accessToken || !session.baseUrl) {
      setLoading(false)
      return
    }
    let alive = true
    void withShibeiAuth(current =>
      hermesApi<{ user: Record<string, unknown>; tenants: unknown }>({
        connectionId: 'local',
        path: '/api/shibei/profile',
        method: 'POST',
        body: { baseUrl: current.baseUrl, accessToken: current.accessToken }
      })
    )
      .then(result => {
        if (!alive) {
          return
        }
        if (result.user && typeof result.user === 'object') {
          setUser(result.user)
        }
        setTenants(result.tenants)
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive) {
          setLoading(false)
        }
      })
    return () => {
      alive = false
    }
  }, [session])

  const spaces = tenantNames(tenants)

  return (
    <Dialog onOpenChange={open => !open && onClose()} open>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>个人信息</DialogTitle>
          <DialogDescription>中能拾贝平台账号与空间权限。</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2 text-[length:var(--conversation-caption-font-size)] text-(--ui-text-primary)">
          {PROFILE_FIELDS.map(field => {
            const value = profileValue(user, [field.key, ...('more' in field ? field.more : [])])
            if (!value) {
              return null
            }
            return (
              <div className="flex justify-between gap-4" key={field.key}>
                <span className="text-muted-foreground">{field.label}</span>
                <span className="text-right">{value}</span>
              </div>
            )
          })}
          <div className="mt-1 border-t pt-2">
            <div className="text-muted-foreground">空间权限</div>
            {loading ? (
              <div className="text-muted-foreground">加载中…</div>
            ) : spaces.length ? (
              <ul className="mt-1 flex flex-col gap-1">
                {spaces.map((name, index) => (
                  <li key={`${name}-${index}`}>{name}</li>
                ))}
              </ul>
            ) : (
              <div className="text-muted-foreground">暂无空间</div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/**
 * The rail foot's account row. Signed out it is the platform sign-in button; signed in it shows the
 * platform's `userFullName` and its photo, and opens a menu directly above the name with personal
 * info, the appearance switch and sign-out.
 *
 * It sits beside Settings and stays put even when the menu config hides that row, because without it
 * there is no way into the platform account at all.
 */
export function PortalAccountMenu() {
  const { resolvedMode, setMode } = useTheme()
  // One shared atom: a 401 that ends the session collapses this row back to
  // "登录" on its own, from wherever the failing call happened.
  const session = useStore($shibeiSession)
  const reauthRequired = useStore($shibeiReauthRequired)
  const [menuOpen, setMenuOpen] = useState(false)
  const [signInOpen, setSignInOpen] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  const width = useStore($globalNavEffectiveWidth)
  const compact = useStore($widthClass) === 'compact'
  const collapsed = globalNavProgress(width) === 0 || compact
  const collisionPadding = useRailMenuCollisionPadding()
  const avatar = useShibeiAvatar(session)

  // Pick up a session another window wrote (or one written before this mounted).
  useEffect(() => {
    hydrateShibeiSession()
  }, [])

  // The closed loop: when a refresh is refused the session atom empties and this
  // flag opens sign-in, so the user is never left on a dead session.
  useEffect(() => {
    if (reauthRequired && !session) {
      setSignInOpen(true)
      setMenuOpen(false)
      $shibeiReauthRequired.set(false)
    }
  }, [reauthRequired, session])

  const signOut = () => {
    clearShibeiSession()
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
            onSignedIn={() => {
              setSignInOpen(false)
            }}
          />
        )}
      </>
    )
  }

  return (
    <>
      <Popover onOpenChange={setMenuOpen} open={menuOpen}>
        <Tip disabled={!collapsed} label={session.name} placement="left-rail">
          <PopoverTrigger asChild>
            <button aria-label={session.name} className="portal-nav-row" data-nav-spot="account" type="button">
              <span aria-hidden className="portal-nav-row-icon portal-account-avatar">
                {avatar ? <img alt="" src={avatar} /> : <Codicon name="account" />}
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
          side="top"
          sideOffset={6}
          variant="menu"
        >
          <button
            className="flex w-full items-center gap-2 rounded-(--portal-radius-control,0.125rem) px-2 py-1.5 text-left text-[length:var(--conversation-caption-font-size)] text-(--ui-text-primary) hover:bg-(--ui-bg-tertiary)"
            onClick={() => {
              setMenuOpen(false)
              setProfileOpen(true)
            }}
            type="button"
          >
            <AccountCrisp aria-hidden className="size-4" />
            个人信息
          </button>
          <div aria-hidden className="my-1 h-px bg-(--ui-bg-quaternary)" />
          <div className="flex items-center justify-between gap-3 rounded-(--portal-radius-control,0.125rem) px-2 py-1.5">
            <span className="flex items-center gap-2 text-[length:var(--conversation-caption-font-size)] text-(--ui-text-primary)">
              <AppearanceCrisp aria-hidden className="size-4" />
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
            <SignOutCrisp aria-hidden className="size-4" />
            退出登录
          </button>
        </PopoverContent>
      </Popover>
      {profileOpen && <ProfileDialog onClose={() => setProfileOpen(false)} session={session} />}
    </>
  )
}
