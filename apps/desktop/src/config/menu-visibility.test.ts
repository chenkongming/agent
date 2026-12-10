import { describe, expect, it } from 'vitest'

import { MENU_VISIBILITY, menuVisible } from './menu-visibility'

const KEYS = [
  'agents',
  'connections',
  'market',
  'library',
  'routines',
  'inbox',
  'notifications',
  'settings',
  'deviceMenuOpenInSettings',
  'statusbarVersion',
  'titlebarRightSidebar'
] as const

describe('menu visibility config', () => {
  it('ships every destination hidden', () => {
    for (const key of KEYS) {
      expect(MENU_VISIBILITY[key]).toBe(false)
    }
  })

  it('reports a menu as hidden unless the config opts in', () => {
    for (const key of KEYS) {
      expect(menuVisible(key)).toBe(false)
    }
  })
})
