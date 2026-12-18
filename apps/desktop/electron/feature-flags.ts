import { randomUUID } from 'node:crypto'

const featureFlags = {
  /** Local-models GUI surfaces (settings pane, pickers, statusbar, tips). */
  localModels: ({ argv }) =>
    process.platform === 'win32' ||
    process.platform === 'darwin' ||
    (process.platform === 'linux' && (process.arch === 'x64' || process.arch === 'arm64')) ||
    argv.includes('--local'),
  /** Desktop self-update. On unless this launch explicitly turns it off. */
  autoUpdates: input => autoUpdatesEnabled(input)
} satisfies Record<string, (args: FeatureFlagInput) => boolean>

export type FeatureFlags = { [K in keyof typeof featureFlags]: boolean }

/** Desktop's SSH connections attach to the remote host's own gateway (`hermes gateway attach`,
 *  ssh-gateway-attach.ts) instead of starting a private `serve --isolated` there. On unless the
 *  launch argv carries `--no-ssh-gateway-attach`; main reads it once at startup. */
export function sshGatewayAttachEnabled(argv: readonly string[]): boolean {
  return !argv.includes('--no-ssh-gateway-attach')
}

/** A canary tag: canary.<UTC stamp>-vX.Y.Z (hermes_cli/update_channel.py _CANARY_TAG_RE). */
export function isCanaryTag(tag: string | null | undefined): boolean {
  return /^canary\.20\d{6}T\d{6}Z-v\d+\.\d+\.\d+$/.test(tag || '')
}

/** The version a release identity tag carries: X.Y.Z, or X.Y.Z+canary.<stamp> /
 * X.Y.Z+commit.<stamp> for a canary or commit build (hermes_cli/update_channel.py release_version).
 * Never strip a leading `v`: canary and commit tags start with their kind. */
export function releaseTagVersion(tag: string | null | undefined): string | null {
  const match = /^(?:(canary|commit)\.(20\d{6}T\d{6}Z)-)?v(\d+\.\d+\.\d+)$/.exec(tag || '')

  if (!match) {
    return null
  }

  return match[1] ? `${match[3]}+${match[1]}.${match[2]}` : match[3]
}

export interface FeatureFlagInput {
  /** desktop launch flags */
  argv: readonly string[]
  /** Whether this artifact is a canary-channel build. */
  canary: boolean
  /** Launch environment. Read once at startup; not a runtime preference. */
  env?: NodeJS.ProcessEnv
}

/**
 * Whether the desktop self-update feature may be shown at all.
 *
 * On by default. A packaged client checks its baked feed (or
 * `updates.desktop_feed_base_url` / `updates.desktop_update_check_url`) and
 * can download a newer installer. Turn it off for one launch with
 * `CECWAGENT_DESKTOP_SHOW_UPDATES=0` or `--no-auto-updates`.
 * `CECWAGENT_DESKTOP_SHOW_UPDATES=1` and `--auto-updates` force it on.
 */
export function autoUpdatesEnabled({ argv, env }: Pick<FeatureFlagInput, 'argv' | 'env'>): boolean {
  if (env?.CECWAGENT_DESKTOP_SHOW_UPDATES === '1' || argv.includes('--auto-updates')) {
    return true
  }

  return env?.CECWAGENT_DESKTOP_SHOW_UPDATES !== '0' && !argv.includes('--no-auto-updates')
}

export function resolveFeatureFlags(input: FeatureFlagInput): FeatureFlags {
  return Object.fromEntries(Object.entries(featureFlags).map(([k, v]) => [k, v(input)])) as FeatureFlags
}

/** This main process's identity: every window of one launch reads the same id, a relaunch mints a
 *  new one. The renderer keys per-launch choices on it (the redesign's rotating artwork). */
const LAUNCH_ID = randomUUID()

export interface LaunchFacts extends FeatureFlags {
  assumeFreshInstall: boolean
  launchId: string
}

/** What `hermes:feature-flags` answers each window's preload before its first paint. */
export function resolveLaunchFacts(input: FeatureFlagInput & { packaged: boolean }): LaunchFacts {
  return {
    ...resolveFeatureFlags(input),
    // Dev-only: `--fresh-install` makes onboarding treat this launch as a fresh install.
    assumeFreshInstall: !input.packaged && input.argv.includes('--fresh-install'),
    launchId: LAUNCH_ID
  }
}
