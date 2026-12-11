// data-paths.mjs — the pure path-resolution core, shared by the desktop app
// (via data-paths.ts, a typed re-export) and the CI smoke driver (which runs
// under Node's type-stripping and therefore cannot import the app's
// extensionless TypeScript directly). No Electron imports here; only node:path.
//
// data-paths.ts re-exports these names and adds the TypeScript-facing
// `HermesHomeOptions` interface. Keep the two in lockstep: every behavior in
// this file is exercised by data-paths.test.ts through the re-export.

import path from 'node:path'

/** A HERMES_HOME rooted inside a `profiles/` directory names the profile's
 * parent (the home), not the profile directory itself. */
function normalizeHermesHomeRoot(hermesHome, pathModule) {
  if (!hermesHome) {
    return hermesHome
  }
  const resolved = pathModule.resolve(String(hermesHome))
  const parent = pathModule.dirname(resolved)
  if (pathModule.basename(parent).toLowerCase() === 'profiles') {
    return pathModule.dirname(parent)
  }
  return resolved
}

// The internal runtime still calls this root HERMES_HOME, but the directory
// belongs to cecwagent. Never fall back to `%LOCALAPPDATA%\hermes` / `~/.hermes`
// or to a HERMES_HOME inherited from a separately installed Hermes CLI.
function dataDirSuffix(env) {
  return env.CECWAGENT_DATA_DIR_SUFFIX || env.HERMES_DATA_DIR_SUFFIX || ''
}

export function platformDefaultHermesHome(home, env = process.env, platform = process.platform) {
  const suffix = dataDirSuffix(env)
  if (platform === 'win32') {
    const base = (env.LOCALAPPDATA || '').trim() || path.win32.join(home, 'AppData', 'Local')
    return path.win32.join(base, 'cecwagent') + suffix
  }
  return path.posix.join(home, '.cecwagent') + suffix
}

export function resolveDesktopUserData(defaultPath, env = process.env) {
  const override = env.CECWAGENT_DESKTOP_USER_DATA_DIR || env.HERMES_DESKTOP_USER_DATA_DIR

  return override ? path.resolve(override) : defaultPath + dataDirSuffix(env)
}

export function resolveDesktopHermesHome({ home, env = process.env, platform = process.platform, readWindowsHome = () => null }) {
  const paths = platform === 'win32' ? path.win32 : path.posix
  // The only user-facing override is cecwagent's own. HERMES_HOME is ignored
  // on purpose: a Hermes install must not lend us its state (or take ours).
  if (env.CECWAGENT_HOME) {
    return normalizeHermesHomeRoot(env.CECWAGENT_HOME, paths)
  }
  // Fresh-install rehearsals must not touch the real cecwagent home.
  const userDataOverride = env.CECWAGENT_DESKTOP_USER_DATA_DIR || env.HERMES_DESKTOP_USER_DATA_DIR
  if (userDataOverride) {
    return paths.join(paths.resolve(userDataOverride), 'cecwagent-home')
  }
  if (platform === 'win32') {
    // Explorer can miss setx changes; an explicit empty value opts out.
    const registryHome = readWindowsHome()
    if (registryHome) {
      return normalizeHermesHomeRoot(registryHome, paths)
    }
  }
  return platformDefaultHermesHome(home, env, platform)
}
