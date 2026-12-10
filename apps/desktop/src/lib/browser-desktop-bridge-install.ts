import { installBrowserDesktopBridge } from './browser-desktop-bridge'
import { readWebappSession, webappSessionKey } from './browser-launch-session'
import { installBrowserViewport } from './browser-viewport'

type WebappWindow = Window & {
  __HERMES_AUTH_REQUIRED__?: boolean
  __HERMES_BASE_PATH__?: string
  __HERMES_UI_SURFACE__?: string
}

/** A private loopback Webapp tab signs itself in. A gated bind still needs its own login. */
function claimLocalWebappSession(): void {
  const win = window as WebappWindow

  if (win.__HERMES_UI_SURFACE__ !== 'webapp' || win.__HERMES_AUTH_REQUIRED__ === true) {
    return
  }

  const basePath = win.__HERMES_BASE_PATH__ || ''

  if (readWebappSession(basePath)) {
    return
  }

  try {
    const xhr = new XMLHttpRequest()

    xhr.open('POST', `${basePath}/webapp/local-session`, false)
    xhr.send()

    if (xhr.status !== 200) {
      return
    }

    const token = (JSON.parse(xhr.responseText) as { token?: unknown }).token

    if (typeof token === 'string' && token) {
      sessionStorage.setItem(webappSessionKey(basePath), token)
    }
  } catch {
    // Leave the sign-in screen when this browser refuses the request.
  }
}

if (typeof window !== 'undefined') {
  claimLocalWebappSession()

  if (installBrowserDesktopBridge()) {
    installBrowserViewport()
  }
}
