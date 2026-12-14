import { useStore } from '@nanostores/react'
import { useEffect, useState } from 'react'

import { hermesApi } from '@/api/client'
import { ListRow } from '@/app/settings/primitives'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Eye, EyeOff } from '@/lib/icons'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

import {
  $shibeiSession,
  clearRememberedCredentials,
  clearShibeiSession,
  readRememberedCredentials,
  readShibeiSession,
  saveRememberedCredentials,
  savedShibeiBase,
  saveShibeiSession,
  shibeiErrorMessage,
  SHIBEI_ENVIRONMENTS,
  type ShibeiSession
} from './shibei-session'

export { clearShibeiSession, readShibeiSession, SHIBEI_ENVIRONMENTS, type ShibeiSession }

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
  const [baseUrl, setBaseUrl] = useState(savedShibeiBase)
  const initialRemembered = readRememberedCredentials(savedShibeiBase())
  const [account, setAccount] = useState(initialRemembered?.account ?? '')
  const [password, setPassword] = useState(initialRemembered?.password ?? '')
  const [remember, setRemember] = useState(Boolean(initialRemembered))
  const [showPassword, setShowPassword] = useState(false)
  const [code, setCode] = useState('')
  const [captcha, setCaptcha] = useState<Challenge['captcha']>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  /** The auth proxy lives on this machine's gateway; never follow a remote connection. */
  const requestChallenge = (nextBase: string) =>
    hermesApi<Challenge>({
      connectionId: 'local',
      path: '/api/shibei/challenge',
      method: 'POST',
      body: { baseUrl: nextBase }
    }).then(result => {
      setCaptcha(result.captcha)
      setCode('')
    })

  const loadChallenge = (nextBase = baseUrl) => {
    setError('')
    setBusy(true)
    return requestChallenge(nextBase)
      .catch(reason => setError(shibeiErrorMessage(reason, '获取验证码失败')))
      .finally(() => setBusy(false))
  }

  /** Switching environment reloads that environment's remembered credentials. */
  const changeBase = (nextBase: string) => {
    setBaseUrl(nextBase)
    const remembered = readRememberedCredentials(nextBase)
    setAccount(remembered?.account ?? '')
    setPassword(remembered?.password ?? '')
    setRemember(Boolean(remembered))
    setShowPassword(false)
    setError('')
    void requestChallenge(nextBase).catch(reason => setError(shibeiErrorMessage(reason, '获取验证码失败')))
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
      connectionId: 'local',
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
        saveShibeiSession(session)
        if (remember && account.trim()) {
          saveRememberedCredentials(baseUrl, account.trim(), password)
        } else {
          clearRememberedCredentials(baseUrl)
        }
        onSignedIn(session)
        onClose()
      })
      .catch(reason => {
        setError(shibeiErrorMessage(reason))
        // Rotate the captcha, but keep the failure visible. Calling loadChallenge
        // here used to clear the error at its top, so a wrong password looked like
        // a no-op. A captcha-refresh failure is secondary — do not replace the
        // sign-in error with it.
        return requestChallenge(baseUrl).catch(() => {})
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
            <Select onValueChange={changeBase} value={baseUrl}>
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
            <span className="relative block">
              <Input
                autoComplete="current-password"
                className="pr-9"
                onChange={event => setPassword(event.target.value)}
                type={showPassword ? 'text' : 'password'}
                value={password}
              />
              <Button
                aria-label={showPassword ? '隐藏密码' : '显示密码'}
                aria-pressed={showPassword}
                className="absolute inset-y-0 right-0 text-muted-foreground"
                onClick={() => setShowPassword(value => !value)}
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                {showPassword ? <EyeOff /> : <Eye />}
              </Button>
            </span>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={remember} onCheckedChange={value => setRemember(value === true)} />
            记住密码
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

export function ShibeiLoginRow() {
  const [open, setOpen] = useState(false)
  // Reads the shared atom, so a 401 that ends the session also flips this row back
  // to its signed-out copy without the settings page remounting.
  const session = useStore($shibeiSession)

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
          onSignedIn={() => {
            setOpen(false)
          }}
        />
      )}
    </>
  )
}
