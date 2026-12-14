/**
 * Canonical outward-facing links for this build.
 *
 * One place so a rebrand is a one-line change: the docs links used by recovery cards, the "docs"
 * affordances and the plugin catalog all resolve here instead of hard-coding a host. This build
 * ships for an internal deployment, so documentation points at the repository tree rather than a
 * hosted docs site.
 */

/** The repository this build comes from. */
export const REPO_URL = 'https://gitlab.cyberwing.cn/iia/llmaip/superagent/super-hermes'

/** The docs source tree (the hosted docs site is not deployed for this build). */
export const DOCS_URL = `${REPO_URL}/-/tree/main/apps/docs/content/zh-Hans`

/** The desktop guide. Only the English copy exists today. */
export const DESKTOP_DOCS_URL = `${REPO_URL}/-/blob/main/apps/docs/content/en/user-guide/desktop.md`

/** Error-recovery deep links. */
export const TLS_HELP_URL = `${REPO_URL}/-/blob/main/apps/docs/content/zh-Hans/user-guide/security.md`
export const LOCAL_MODELS_HELP_URL = `${REPO_URL}/-/blob/main/apps/docs/content/zh-Hans/user-guide/configuring-models.mdx`

/**
 * The Nous-hosted plugin catalog and billing portal are upstream services this build does not
 * ship; their entries are hidden in the UI (see CLOUD_SERVICES_ENABLED). The origin is kept so an
 * install that re-enables them still resolves the feed.
 */
export const CLOUD_SERVICES_ENABLED = false
