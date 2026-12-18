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

type MissingInput = Omit<OfferInput, 'snoozed'>

/** Missing optional pieces on a local, finished-onboarding connection. */
export function missingOffers(input: MissingInput): OfferId[] {
  if (!input.local || input.onboarding) {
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

/** Which missing pieces to auto-offer. Empty means the dialog stays closed until reopened. */
export function offersToShow(input: OfferInput): OfferId[] {
  if (input.snoozed) {
    return []
  }

  return missingOffers(input)
}
