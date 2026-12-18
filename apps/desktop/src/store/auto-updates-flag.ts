import { atom } from 'nanostores'

/**
 * Feature-flag gate for every desktop self-update surface.
 *
 * The main process turns this feature on unless the launch explicitly disables it. The
 * renderer reads the launch fact before first paint; a stale bridge (or a
 * browser host with no bridge at all) keeps the legacy behaviour so tests and
 * webapp surfaces are not silently changed by an older shell.
 */
export const $autoUpdatesEnabled = atom<boolean>(
  typeof window === 'undefined' || window.hermesDesktop?.autoUpdatesEnabled !== false
)
