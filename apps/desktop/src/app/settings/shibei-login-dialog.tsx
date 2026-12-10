import { useEffect, useState } from 'react'

import { hermesApi } from '@/api/client'
import { ListRow } from '@/app/settings/primitives'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

/** The platforms a user can sign in to. Value is the API base the whole auth flow talks to. */
export const SHIBEI_ENVIRONMENTS = [
  { label: '测试环境', value: 'http://192.168.7.43:8084/api' },
  { label: '生产环境', value: 'http://192.168.8.245:8084/api' }
] as const

const DEFAULT_BASE = SHIBEI_ENVIRONMENTS[0].value
const STORAGE_KEY = 'cecw.shibei.session'
const BASE_KEY = 'cecw.shibei.base'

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

/** Drops the stored platform session. The address survives: the next sign-in prefills it. */
export function clearShibeiSession(): void {
  localStorage.removeItem(STORAGE_KEY)
}

function savedBase(): string {
  const saved = localStorage.getItem(BASE_KEY)
  // A previously hand-typed address is no longer one of the offered environments.
  return SHIBEI_ENVIRONMENTS.some(env => env.value === saved) ? saved! : DEFAULT_BASE
}

interface Challenge {
  captcha: { uid: string; image: string } | null
}

export function ShibeiLoginDialog({
  onClose,
  onSignedIn
}: {
  onClose: () => void
  onSignedIn: (session: ShibeiSession) => void
}) {
  const [baseUrl, setBaseUrl] = useState(savedBase)
  const [account, setAccount] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [captcha, setCaptcha] = useState<Challenge['captcha']>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const loadChallenge = (nextBase = baseUrl) => {
    setError('')
    setBusy(true)
    void hermesApi<Challenge>({ path: '/api/shibei/challenge', method: 'POST', body: { baseUrl: nextBase } })
      .then(result => {
        setCaptcha(result.captcha)
        setCode('')
      })
      .catch(reason => setError(messageOf(reason)))
      .finally(() => setBusy(false))
  }

  useEffect(() => {
    loadChallenge(baseUrl)
    // The captcha belongs to the address shown when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const submit = () => {
    setBusy(true)
    setError('')
    void hermesApi<ShibeiSession & { accessToken: string; refreshToken: string }>({
      path: '/api/shibei/login',
      method: 'POST',
      body: { baseUrl, account, password, uid: captcha?.uid ?? '', code }
    })
      .then(result => {
        const session: ShibeiSession = {
          account: result.account,
          name: result.name,
          user: result.user,
          tenants: result.tenants,
          accessToken: result.accessToken,
          refreshToken: result.refreshToken,
          baseUrl
        }
        localStorage.setItem(STORAGE_KEY, JSON.stringify(session))
        localStorage.setItem(BASE_KEY, baseUrl)
        onSignedIn(session)
        onClose()
      })
      .catch(reason => {
        setError(messageOf(reason))
        loadChallenge(baseUrl)
      })
      .finally(() => setBusy(false))
  }

  const image = captcha?.image ? (captcha.image.startsWith('data:') ? captcha.image : `data:image/png;base64,${captcha.image}`) : ''

  return (
    <Dialog onOpenChange={open => !open && !busy && onClose()} open>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>中能拾贝登录</DialogTitle>
          <DialogDescription>使用中能拾贝平台的账号和密码。</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={event => {
            event.preventDefault()
            submit()
          }}
        >
          <label className="grid gap-1 text-sm">
            环境
            <Select onValueChange={setBaseUrl} value={baseUrl}>
              <SelectTrigger aria-label="环境">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SHIBEI_ENVIRONMENTS.map(env => (
                  <SelectItem key={env.value} value={env.value}>
                    {env.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <label className="grid gap-1 text-sm">
            账号
            <Input autoComplete="username" onChange={event => setAccount(event.target.value)} value={account} />
          </label>
          <label className="grid gap-1 text-sm">
            密码
            <Input
              autoComplete="current-password"
              onChange={event => setPassword(event.target.value)}
              type="password"
              value={password}
            />
          </label>
          {image && (
            <label className="grid gap-1 text-sm">
              验证码
              <span className="flex items-center gap-2">
                <Input onChange={event => setCode(event.target.value)} value={code} />
                <button className="shrink-0" onClick={() => loadChallenge()} type="button">
                  <img alt="验证码" className="h-10 rounded-md border" src={image} />
                </button>
              </span>
            </label>
          )}
          {error && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button disabled={busy} onClick={onClose} type="button" variant="ghost">
              取消
            </Button>
            <Button disabled={busy} type="submit">
              {busy ? '正在登录…' : '登录'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function tenantNames(tenants: ShibeiSession['tenants']): string {
  return (tenants ?? [])
    .map(item => {
      const value = item.appName || item.tenantName || item.orgName || item.name
      return typeof value === 'string' ? value : ''
    })
    .filter(Boolean)
    .slice(0, 4)
    .join('、')
}

function signedInText(session: ShibeiSession): string {
  const who = session.name || session.account
  const org = typeof session.user?.orgName === 'string' ? session.user.orgName : ''
  const tenants = tenantNames(session.tenants)
  const extra = [org, tenants].filter(Boolean).join(' · ')
  return extra ? `已登录 ${who} · ${extra}` : `已登录 ${who}`
}

function messageOf(reason: unknown): string {
  if (reason instanceof Error && reason.message) {
    return reason.message
  }
  return '登录失败'
}

export function ShibeiLoginRow() {
  const [open, setOpen] = useState(false)
  const [session, setSession] = useState<ShibeiSession | null>(() => readShibeiSession())

  return (
    <>
      <ListRow
        action={
          <Button onClick={() => setOpen(true)} size="sm" type="button">
            登录
          </Button>
        }
        description={session ? signedInText(session) : '使用中能拾贝平台账号登录'}
        title="中能拾贝登录"
      />
      {open && (
        <ShibeiLoginDialog
          onClose={() => setOpen(false)}
          onSignedIn={next => {
            setSession(next)
            setOpen(false)
          }}
        />
      )}
    </>
  )
}
