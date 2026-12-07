import { EMOJI_FALLBACK, THAI_SANS_FALLBACK } from './font-stacks'
import type { DesktopTheme } from './types'

// Portal /ds primitives and Figma Brand rev, adapted to readable desktop pairs.
// Dark mode's primary is the lighter blue that reads as text on the navy canvas.
export const portalTheme: DesktopTheme = {
  name: 'portal',
  label: 'cecwhermes',
  description: 'Warm paper and copper, the cecwhermes desktop surfaces',
  colors: {
    background: '#f4efe6',
    foreground: '#241c16',
    card: '#fffaf4',
    cardForeground: '#241c16',
    muted: '#ebe3d6',
    mutedForeground: '#6b5c4e',
    popover: '#fffaf4',
    popoverForeground: '#241c16',
    primary: '#8a3d24',
    primaryForeground: '#f7f1e8',
    secondary: '#e7dccb',
    secondaryForeground: '#3a2c22',
    accent: '#efe4d4',
    accentForeground: '#241c16',
    border: '#e0d3c2',
    input: '#cbbba6',
    ring: '#8a3d24',
    destructive: '#9f2d2d',
    destructiveForeground: '#ffffff',
    sidebarBackground: '#efe6d8',
    sidebarBorder: '#e0d3c2',
    userBubble: '#e7dccb',
    userBubbleBorder: '#e0d3c2'
  },
  darkColors: {
    background: '#100c0a',
    foreground: '#fffaf3',
    card: '#1a1410',
    cardForeground: '#fffaf3',
    muted: '#221a15',
    mutedForeground: '#cbbba6',
    popover: '#1c1612',
    popoverForeground: '#fffaf3',
    primary: '#f0c9a8',
    primaryForeground: '#1a1410',
    secondary: '#3a2e26',
    secondaryForeground: '#fffaf3',
    accent: '#2a211b',
    accentForeground: '#fffaf3',
    border: '#4a3b30',
    input: '#5c4a3c',
    ring: '#f0c9a8',
    destructive: '#f0a8a0',
    destructiveForeground: '#1a1410',
    sidebarBackground: '#120e0b',
    sidebarBorder: '#3a2e26',
    userBubble: '#241c16',
    userBubbleBorder: '#3a2e26'
  },
  typography: {
    fontSans: `"Segoe UI", "Microsoft YaHei", "PingFang SC", ${THAI_SANS_FALLBACK}, system-ui, sans-serif, ${EMOJI_FALLBACK}`,
    fontUrl: '',
    lineHeight: '1.5',
    letterSpacing: '0'
  },
  // Palette surfaces only; brand marks and the flat-overlay look belong to the redesigned shell
  // (app/redesign/tokens/color.css), so they follow the shell rather than this skin.
  // `--portal-skin-window` is the redesigned shell's window canvas (rails and band): dark is the pages'
  // and Variation 1's navy #0a0a1a (895/856, 147:7470), light Brand rev's #ededed. The panels are
  // derived from it and from the background above (#07071a, the stage). Nothing outside the
  // redesign reads it.
  customCSS: `
    :root {
      --ui-bg-chrome: var(--theme-background-seed);
      --ui-bg-elevated: var(--theme-elevated-seed);
      --portal-skin-window: #efe6d8;
    }
    :root.dark {
      --portal-skin-window: #1c1612;
    }
  `
}
