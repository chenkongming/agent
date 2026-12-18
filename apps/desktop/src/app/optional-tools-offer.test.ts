import { describe, expect, it } from 'vitest'

import { type OfferInput, offersToShow } from './optional-tools-offer'

const ready: OfferInput = {
  local: true,
  onboarding: false,
  snoozed: false,
  ffmpegInstalled: false,
  chromiumInstalled: false,
  gitInstalled: false,
  runtimeInstalled: false,
  localModelsEnabled: true
}

describe('offersToShow', () => {
  it('offers ffmpeg, chromium, git, and the local engine on a local connection', () => {
    expect(offersToShow(ready)).toEqual(['ffmpeg', 'chromium', 'git', 'local-runtime'])
  })

  it('stays quiet for a remote connection, during onboarding, or after Not now', () => {
    expect(offersToShow({ ...ready, local: false })).toEqual([])
    expect(offersToShow({ ...ready, onboarding: true })).toEqual([])
    expect(offersToShow({ ...ready, snoozed: true })).toEqual([])
  })

  it('skips pieces that are already installed and hides the engine when that surface is off', () => {
    expect(
      offersToShow({
        ...ready,
        ffmpegInstalled: true,
        chromiumInstalled: true,
        gitInstalled: true,
        localModelsEnabled: false,
        runtimeInstalled: false
      })
    ).toEqual([])
    expect(
      offersToShow({
        ...ready,
        runtimeInstalled: null,
        ffmpegInstalled: true,
        chromiumInstalled: true,
        gitInstalled: true
      })
    ).toEqual([])
  })
})
