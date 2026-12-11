import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'

import { afterEach, test, vi } from 'vitest'

import { platformDefaultHermesHome, resolveDesktopHermesHome, resolveDesktopUserData } from './data-paths'
import { controlSocketPath } from './ssh-connection'

afterEach((): void => {
  vi.unstubAllEnvs()
})

test.skipIf(process.platform === 'win32')('local SSH sockets use the suffixed default root', (): void => {
  vi.stubEnv('CECWAGENT_DATA_DIR_SUFFIX', 'magic-test')
  const socket: string = controlSocketPath('user', 'host', 22)

  assert.equal(path.dirname(socket), path.join(platformDefaultHermesHome(os.homedir()), 'desktop-ssh'))
})

test('default data roots append the suffix literally on each platform', (): void => {
  for (const platform of ['linux', 'darwin', 'win32'] as const) {
    const paths: typeof path = platform === 'win32' ? path.win32 : path.posix
    const home: string = platform === 'win32' ? 'C:\\Users\\test' : '/home/test'
    const local: string = paths.join(home, 'AppData', 'Local')
    const userData: string = paths.join(home, 'app-data', 'cecwagent')
    const base: string = platform === 'win32' ? paths.join(local, 'cecwagent') : paths.join(home, '.cecwagent')

    for (const suffix of ['', '-asdfasdf', 'magic-test', ' spaced ']) {
      for (const env of [
        { LOCALAPPDATA: local, CECWAGENT_DATA_DIR_SUFFIX: suffix },
        { LOCALAPPDATA: local, HERMES_DATA_DIR_SUFFIX: suffix }
      ]) {
        assert.equal(platformDefaultHermesHome(home, env, platform), base + suffix)
        assert.equal(resolveDesktopUserData(userData, env), userData + suffix)
        assert.equal(resolveDesktopHermesHome({ home, env, platform }), base + suffix)
      }
    }
  }
})

test('cecwagent owns its home: HERMES_HOME is ignored and no legacy state is adopted', (): void => {
  const home: string = '/home/test'

  const env: NodeJS.ProcessEnv = {
    CECWAGENT_DATA_DIR_SUFFIX: 'magic-test',
    HERMES_HOME: '/hermes/home',
    CECWAGENT_HOME: '/explicit/home',
    CECWAGENT_DESKTOP_USER_DATA_DIR: '/explicit/electron'
  }

  assert.equal(resolveDesktopUserData('/default/electron', env), path.resolve(env.CECWAGENT_DESKTOP_USER_DATA_DIR!))
  assert.equal(resolveDesktopHermesHome({ home, env, platform: 'linux' }), env.CECWAGENT_HOME)
  delete env.CECWAGENT_HOME
  assert.equal(resolveDesktopHermesHome({ home, env, platform: 'linux' }), '/explicit/electron/cecwagent-home')
  // An ambient HERMES_HOME from an installed Hermes client must never win.
  assert.equal(
    resolveDesktopHermesHome({ home, env: { HERMES_HOME: '/hermes/home' }, platform: 'linux' }),
    '/home/test/.cecwagent'
  )

  const windowsHome: string = 'C:\\Users\\test'
  const windowsEnv: NodeJS.ProcessEnv = { CECWAGENT_DATA_DIR_SUFFIX: 'magic-test' }
  const expected: string = path.win32.join(windowsHome, 'AppData', 'Local', 'cecwagentmagic-test')

  assert.equal(resolveDesktopHermesHome({ home: windowsHome, env: windowsEnv, platform: 'win32' }), expected)
  assert.equal(
    resolveDesktopHermesHome({
      home: windowsHome,
      env: windowsEnv,
      platform: 'win32',
      readWindowsHome: (): string => 'C:\\cecwagent-custom'
    }),
    'C:\\cecwagent-custom'
  )
  // Legacy ~/.hermes is never migrated into this product.
  assert.equal(
    resolveDesktopHermesHome({
      home: windowsHome,
      env: { LOCALAPPDATA: path.win32.join(windowsHome, 'AppData', 'Local') },
      platform: 'win32'
    }),
    path.win32.join(windowsHome, 'AppData', 'Local', 'cecwagent')
  )
})
