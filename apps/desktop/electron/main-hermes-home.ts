// The cecwagent home the desktop main process runs against, resolved once at boot.
// Resolving it here also registers it with the file-preview read guard, so the
// home's (and every profile's) credential stores are refused before any IPC
// read can be served.

import { resolveDesktopHermesHome } from './data-paths'
import { setSensitiveHermesHome } from './hardening'
import { readWindowsUserEnvVar } from './windows-user-env'

export function resolveMainHermesHome(home: string): string {
  const hermesHome = resolveDesktopHermesHome({
    home,
    // Only cecwagent's own user env var is consulted. Reading HERMES_HOME
    // here would adopt a separately installed Hermes client's state.
    readWindowsHome: (): string | null => readWindowsUserEnvVar('CECWAGENT_HOME')
  })

  setSensitiveHermesHome(hermesHome)

  return hermesHome
}
