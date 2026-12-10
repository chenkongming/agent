/**
 * Which global-nav destinations this build shows.
 *
 * Every entry defaults to `false`. A deployment turns on exactly the menus its
 * users should reach and leaves the rest off the rail entirely — no code change
 * beyond this object, then rebuild.
 *
 * Hiding a destination only removes its entry point; the route itself stays
 * registered, so an existing deep link keeps working.
 */
export interface MenuVisibility {
  /** 智能体 — the agent profiles landing. */
  agents: boolean
  /** 连接 — the apps/connectors surface. */
  connections: boolean
  /** market — the capability marketplace. */
  market: boolean
  /** 资源库 — artifacts. */
  library: boolean
  /** 例行任务 — scheduled routines. */
  routines: boolean
  /** 收件箱 — the inbox. */
  inbox: boolean
  /** 通知 — the rail's notification bell and its tray. */
  notifications: boolean
  /** 设置 — the Settings row at the foot of the rail. */
  settings: boolean
  /** 在设置中打开 — the device menu group holding View activity / Open system panel. */
  deviceMenuOpenInSettings: boolean
  /** Statusbar build/branch pill (`# vgit.<sha>`). */
  statusbarVersion: boolean
  /** Titlebar's right side-panel toggle (layout-sidebar-right + View menu). */
  titlebarRightSidebar: boolean
}

export type MenuKey = keyof MenuVisibility

export const MENU_VISIBILITY: MenuVisibility = {
  agents: false,
  connections: false,
  market: false,
  library: false,
  routines: false,
  inbox: false,
  notifications: false,
  settings: false,
  deviceMenuOpenInSettings: false,
  statusbarVersion: false,
  titlebarRightSidebar: false
}

/**
 * A test-only replacement for {@link MENU_VISIBILITY}. Production code never
 * writes it; component tests that exercise a destination call
 * {@link overrideMenuVisibility} so the rail is not empty.
 */
let overhaul: MenuVisibility | null = null

/**
 * Replace the menu config for the rest of this test file. Pass `null` to go
 * back to the shipped defaults.
 */
export const overrideMenuVisibility = (next: Partial<MenuVisibility> | null): void => {
  overhaul = next === null ? null : { ...MENU_VISIBILITY, ...next }
}

/** A menu is shown only when the active config says so explicitly. */
export const menuVisible = (key: MenuKey): boolean => (overhaul ?? MENU_VISIBILITY)[key] === true
