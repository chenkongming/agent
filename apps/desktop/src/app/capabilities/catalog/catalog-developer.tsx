import type { ReactNode } from 'react'

import { useI18n } from '@/i18n'

import type { CatalogKind } from './catalog-data'

/** One banner for every catalog. The wing, copy and docs links are shared; the page supplies its own management actions. */
export function CatalogDeveloper({ actions }: { kind: CatalogKind; actions?: ReactNode }) {
  const { t } = useI18n()
  const d = t.catalog.developer

  return (
    <section data-catalog-section="developer">
      <header className="catalog-section-heading"><h2>{d.heading}</h2></header>
      <div className="catalog-developer">
        <div className="catalog-developer-content">
          <h3>{d.title}</h3>
          <p className="text-sm text-(--ui-text-secondary)">{d.pitch}<br />{d.pitchFollowUp}</p>
        </div>
      </div>
      {actions && <div className="catalog-developer-management">{actions}</div>}
    </section>
  )
}
