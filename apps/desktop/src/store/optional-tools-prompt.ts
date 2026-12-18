import { atom } from 'nanostores'

/** True while the optional-components dialog should stay open after a status-bar reopen. */
export const $optionalToolsPromptOpen = atom(false)

/** True when at least one optional component is still missing on a local backend. */
export const $optionalToolsHasMissing = atom(false)

export function openOptionalToolsPrompt(): void {
  $optionalToolsPromptOpen.set(true)
}

export function closeOptionalToolsPrompt(): void {
  $optionalToolsPromptOpen.set(false)
}

export function setOptionalToolsHasMissing(missing: boolean): void {
  if ($optionalToolsHasMissing.get() === missing) {
    return
  }

  $optionalToolsHasMissing.set(missing)
}
