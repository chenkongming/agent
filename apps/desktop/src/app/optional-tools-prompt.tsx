import { useStore } from '@nanostores/react'
import { useEffect, useState } from 'react'

import { getLocalModelsStatus } from '@/api/local-models'
import { getOptionalTools, installOptionalTool, type OptionalToolRow } from '@/api/optional-tools'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useI18n } from '@/i18n'
import { $localModelsEnabled } from '@/store/local-models-flag'
import { localRuntimeInstallBusy, startLocalRuntimeInstall } from '@/store/local-runtime-jobs'
import { $onboardingSurfaceClear } from '@/store/onboarding-presence'
import {
  $optionalToolsPromptOpen,
  closeOptionalToolsPrompt,
  setOptionalToolsHasMissing
} from '@/store/optional-tools-prompt'
import { $connection } from '@/store/session'

import { missingOffers, type OfferId, offersToShow } from './optional-tools-offer'

const SNOOZE_KEY = 'cecwagent.optional-tools.snooze'

const OFFER_COPY: Record<OfferId, (copy: OfferCopy) => { title: string; text: string }> = {
  ffmpeg: copy => ({ title: copy.ffmpegTitle, text: copy.ffmpegText }),
  chromium: copy => ({ title: copy.chromiumTitle, text: copy.chromiumText }),
  git: copy => ({ title: copy.gitTitle, text: copy.gitText }),
  'local-runtime': copy => ({ title: copy.runtimeTitle, text: copy.runtimeText })
}

interface OfferCopy {
  ffmpegTitle: string
  ffmpegText: string
  chromiumTitle: string
  chromiumText: string
  gitTitle: string
  gitText: string
  runtimeTitle: string
  runtimeText: string
}

interface OfferSnapshot {
  ffmpegInstalled: boolean
  chromiumInstalled: boolean
  gitInstalled: boolean
  runtimeInstalled: boolean | null
  rows: Partial<Record<'ffmpeg' | 'chromium' | 'git', OptionalToolRow>>
}

function readSnooze(): boolean {
  if (typeof sessionStorage === 'undefined') {
    return false
  }

  try {
    return sessionStorage.getItem(SNOOZE_KEY) === '1'
  } catch {
    return false
  }
}

function writeSnooze(): void {
  try {
    sessionStorage.setItem(SNOOZE_KEY, '1')
  } catch {
    // A private window that blocks storage still closes the dialog for this render.
  }
}

async function loadOfferState(localModelsEnabled: boolean): Promise<OfferSnapshot | null> {
  try {
    const listed = await getOptionalTools()
    const rows: OfferSnapshot['rows'] = {}

    for (const row of listed.tools) {
      rows[row.id] = row
    }

    let runtimeInstalled: boolean | null = null

    if (localModelsEnabled) {
      try {
        runtimeInstalled = (await getLocalModelsStatus()).runtime_installed
      } catch {
        runtimeInstalled = null
      }
    }

    return {
      ffmpegInstalled: rows.ffmpeg?.installed === true,
      chromiumInstalled: rows.chromium?.installed === true,
      gitInstalled: rows.git?.installed === true,
      runtimeInstalled,
      rows
    }
  } catch {
    return null
  }
}

function offerText(id: OfferId, copy: OfferCopy): { title: string; text: string } {
  return OFFER_COPY[id](copy)
}

export function OptionalToolsPrompt() {
  const { t } = useI18n()
  const connection = useStore($connection)
  const localModels = useStore($localModelsEnabled)
  const onboardingClear = useStore($onboardingSurfaceClear)
  const forcedOpen = useStore($optionalToolsPromptOpen)
  const [snoozed, setSnoozed] = useState(readSnooze)
  const [snapshot, setSnapshot] = useState<OfferSnapshot | null>(null)
  const [busy, setBusy] = useState<OfferId | null>(null)
  const [failed, setFailed] = useState<Partial<Record<OfferId, string>>>({})

  const probing = connection?.mode === 'local' && onboardingClear
  const offerInput = snapshot
    ? {
        local: connection?.mode === 'local',
        onboarding: !onboardingClear,
        snoozed,
        localModelsEnabled: localModels,
        ffmpegInstalled: snapshot.ffmpegInstalled,
        chromiumInstalled: snapshot.chromiumInstalled,
        gitInstalled: snapshot.gitInstalled,
        runtimeInstalled: snapshot.runtimeInstalled
      }
    : null
  const missing = offerInput ? missingOffers(offerInput) : []
  const autoOffers = offerInput ? offersToShow(offerInput) : []
  const offers = forcedOpen ? missing : autoOffers
  const dialogOpen = offers.length > 0 && (forcedOpen || autoOffers.length > 0)

  useEffect(() => {
    if (!probing) {
      setOptionalToolsHasMissing(false)
      return
    }

    let cancelled = false

    void loadOfferState(localModels).then(next => {
      if (cancelled || !next) {
        return
      }

      setSnapshot(next)
      setOptionalToolsHasMissing(
        missingOffers({
          local: true,
          onboarding: false,
          localModelsEnabled: localModels,
          ffmpegInstalled: next.ffmpegInstalled,
          chromiumInstalled: next.chromiumInstalled,
          gitInstalled: next.gitInstalled,
          runtimeInstalled: next.runtimeInstalled
        }).length > 0
      )
    })

    return () => {
      cancelled = true
    }
  }, [probing, localModels])

  useEffect(() => {
    if (!probing || missing.length === 0) {
      return
    }

    const timer = window.setInterval(() => {
      void loadOfferState(localModels).then(next => {
        if (!next) {
          return
        }

        setSnapshot(next)
        setOptionalToolsHasMissing(
          missingOffers({
            local: true,
            onboarding: false,
            localModelsEnabled: localModels,
            ffmpegInstalled: next.ffmpegInstalled,
            chromiumInstalled: next.chromiumInstalled,
            gitInstalled: next.gitInstalled,
            runtimeInstalled: next.runtimeInstalled
          }).length > 0
        )
      })
    }, 2000)

    return () => window.clearInterval(timer)
  }, [probing, localModels, missing.length])

  useEffect(() => {
    if (missing.length === 0) {
      closeOptionalToolsPrompt()
    }
  }, [missing.length])

  if (!dialogOpen) {
    return null
  }

  const dismiss = () => {
    writeSnooze()
    setSnoozed(true)
    closeOptionalToolsPrompt()
  }

  const install = async (id: OfferId) => {
    setBusy(id)
    setFailed(current => ({ ...current, [id]: undefined }))

    try {
      if (id === 'local-runtime') {
        await startLocalRuntimeInstall()

        if (!localRuntimeInstallBusy()) {
          const status = await getLocalModelsStatus()

          if (!status.runtime_installed) {
            setFailed(current => ({ ...current, [id]: t.optionalTools.installFailed }))
          }
        }
      } else {
        await installOptionalTool(id)
      }

      const next = await loadOfferState(localModels)

      if (next) {
        setSnapshot(next)
        setOptionalToolsHasMissing(
          missingOffers({
            local: true,
            onboarding: false,
            localModelsEnabled: localModels,
            ffmpegInstalled: next.ffmpegInstalled,
            chromiumInstalled: next.chromiumInstalled,
            gitInstalled: next.gitInstalled,
            runtimeInstalled: next.runtimeInstalled
          }).length > 0
        )
      }
    } catch (error) {
      const message = error instanceof Error && error.message ? error.message : t.optionalTools.installFailed

      setFailed(current => ({ ...current, [id]: message }))
    } finally {
      setBusy(null)
    }
  }

  const installing = (id: OfferId): boolean => {
    if (busy === id) {
      return true
    }

    if (id === 'local-runtime') {
      return localRuntimeInstallBusy()
    }

    return snapshot?.rows[id]?.status === 'running'
  }

  return (
    <Dialog
      onOpenChange={next => {
        if (!next) {
          dismiss()
        }
      }}
      open
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t.optionalTools.title}</DialogTitle>
          <DialogDescription>{t.optionalTools.description}</DialogDescription>
        </DialogHeader>
        <ul className="flex flex-col gap-3">
          {offers.map(id => {
            const copy = offerText(id, t.optionalTools)
            const error = failed[id] || (id !== 'local-runtime' ? snapshot?.rows[id]?.error : '')

            return (
              <li className="flex items-start justify-between gap-3" key={id}>
                <div className="min-w-0">
                  <p className="text-sm font-medium">{copy.title}</p>
                  <p className="text-xs text-muted-foreground">{copy.text}</p>
                  {error ? <p className="text-xs text-destructive">{error}</p> : null}
                </div>
                <Button
                  disabled={busy !== null || offers.some(installing)}
                  onClick={() => void install(id)}
                  size="sm"
                >
                  {installing(id) ? t.optionalTools.installing : t.optionalTools.install}
                </Button>
              </li>
            )
          })}
        </ul>
        <DialogFooter>
          <Button onClick={dismiss} variant="outline">
            {t.optionalTools.later}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
