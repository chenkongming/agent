/**
 * docs.ts — canonical docs-site links used by the renderer's recovery and
 * setup surfaces. Single authority so the "reinstall the app" affordance
 * (bundled installs with a damaged payload) and any future doc links point
 * at the same place.
 *
 * The URLs live in lib/endpoints so a deployment change is a one-file edit.
 */
export { DESKTOP_DOCS_URL, DOCS_URL } from './endpoints'
