import type * as React from 'react'
import { atom } from 'nanostores'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import { providePortalPresentation } from '@/store/shell-presentation'

import { ActionsContextMenu, ActionsMenu, type MenuKit, renderActionItem } from './actions-menu'

afterEach(() => {
  cleanup()
  providePortalPresentation(atom(false))
})

it('keeps action-menu icons as crisp codicon font glyphs under the portal shell', () => {
  // Portal mode used to route every menu icon through Pixelarticons; at 16px those
  // 24-unit pixel glyphs (with `crispEdges`) read as blurred/jagged. Menus must keep
  // the vector codicon font instead.
  providePortalPresentation(atom(true))
  render(
    <div role="menu">
      {renderActionItem({ Item: ({ children }: { children: React.ReactNode }) => <div>{children}</div> } as MenuKit, {
        icon: 'refresh',
        label: 'Reload',
        onSelect: () => {}
      })}
    </div>
  )

  const icon = document.querySelector('.codicon-refresh')
  expect(icon?.tagName.toLowerCase()).toBe('i')
  expect(icon?.getAttribute('data-icon-set')).toBeNull()
  expect(document.querySelector('svg[data-icon-set="pixel"]')).toBeNull()
})

it.each(['dropdown', 'context'] as const)('defers %s items until opened and reads the latest actions', async kind => {
  const selected = vi.fn()
  const items = vi.fn((kit: MenuKit) => <kit.Item onSelect={selected}>Original action</kit.Item>)
  const nextItems = vi.fn((kit: MenuKit) => <kit.Item onSelect={selected}>Latest action</kit.Item>)
  const Menu = kind === 'dropdown' ? ActionsMenu : ActionsContextMenu

  const view = (renderItems: typeof items) => (
    <Menu items={renderItems}>
      <button type="button">Actions</button>
    </Menu>
  )

  const { rerender } = render(view(items))
  expect(items).not.toHaveBeenCalled()
  rerender(view(nextItems))
  expect(nextItems).not.toHaveBeenCalled()

  const trigger = screen.getByRole('button', { name: 'Actions' })

  if (kind === 'dropdown') {
    fireEvent.pointerDown(trigger, { button: 0, pointerType: 'mouse' })
  } else {
    fireEvent.contextMenu(trigger, { clientX: 20, clientY: 20 })
  }

  fireEvent.click(await screen.findByRole('menuitem', { name: 'Latest action' }))
  expect(selected).toHaveBeenCalledTimes(1)
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
  const callsAfterClose = nextItems.mock.calls.length
  rerender(view(nextItems))
  expect(nextItems).toHaveBeenCalledTimes(callsAfterClose)
})
