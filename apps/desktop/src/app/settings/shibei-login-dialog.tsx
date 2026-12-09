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

const DEFAULT_BASE = 'http://192.168.7.43:8084/api'
const STORAGE_KEY = 'cecw.shibei.session'
const BASE_KEY = 'cecw.shibei.base'

export interface ShibeiSession {
  account: string
  name: string
  user?: Record<string, unknown>
  tenants?: Array<Record<string, unknown>>
}

export function readShibeiSession(): ShibeiSession | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) {
      return null
    }
    const parsed = JSON.parse(raw) as ShibeiSession
    return parsed.account ? parsed : null
  } catch {
    return null
  }
}

/** Drops the stored platform session. The address survives: the next sign-in prefills it. */
export function clearShibeiSession(): void {
  localStorage.removeItem(STORAGE_KEY)
}

function savedBase(): string {
  return localStorage.getItem(BASE_KEY) || DEFAULT_BASE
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
        const session = {
          account: result.account,
          name: result.name,
          user: result.user,
          tenants: result.tenants
        }
        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ ...session, accessToken: result.accessToken, refreshToken: result.refreshToken })
        )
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
            平台地址
            <Input onChange={event => setBaseUrl(event.target.value)} value={baseUrl} />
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
