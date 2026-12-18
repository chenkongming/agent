export type OfferId = 'ffmpeg' | 'chromium' | 'git' | 'local-runtime'

export interface OfferInput {
  local: boolean
  onboarding: boolean
  snoozed: boolean
  ffmpegInstalled: boolean
  chromiumInstalled: boolean
  gitInstalled: boolean
  /** null while the local-models status has not answered. */
  runtimeInstalled: boolean | null
  localModelsEnabled: boolean
}

/** Which missing pieces to offer. Empty means the dialog stays closed. */
export function offersToShow(input: OfferInput): OfferId[] {
  if (!input.local || input.onboarding || input.snoozed) {
    return []
  }

  const offers: OfferId[] = []

  if (!input.ffmpegInstalled) {
    offers.push('ffmpeg')
  }

  if (!input.chromiumInstalled) {
    offers.push('chromium')
  }

  if (!input.gitInstalled) {
    offers.push('git')
  }

  if (input.localModelsEnabled && input.runtimeInstalled === false) {
    offers.push('local-runtime')
  }

  return offers
}
