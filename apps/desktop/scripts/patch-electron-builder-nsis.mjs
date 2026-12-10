// Spawn makensis.exe directly on Windows. electron-builder resolves the NSIS
// entrypoint to makensis.cmd, which cross-spawn routes through cmd.exe; cmd's
// re-parse mangles -XVIAddVersionKey values containing quoted spaces (e.g.
// "Nous Research"), failing with "unterminated string parsing line".
// The bundle's windows/ directory holds makensis.exe next to Stubs/Include/
// Plugins, so NSISDIR can point there and no .cmd wrapper is needed.
import path from 'node:path'
import { createRequire, registerHooks } from 'node:module'
import { pathToFileURL } from 'node:url'

if (process.platform === 'win32') {
  const require = createRequire(import.meta.url)
  const nsisEntry = require.resolve('app-builder-lib')
  const nsisUrl = pathToFileURL(path.join(path.dirname(nsisEntry), 'toolsets', 'nsis.js')).href

  const needle = `    const entrypointBundle = (bundlePath) => {
        // the entrypoint script auto-sets NSISDIR
        return { path: path.resolve(bundlePath, process.platform === "win32" ? "makensis.cmd" : "makensis") };
    };`
  const replacement = `    const entrypointBundle = (bundlePath) => {
        if (process.platform === "win32") {
            const dir = path.resolve(bundlePath, "windows");
            return { path: path.resolve(dir, "makensis.exe"), env: { NSISDIR: dir } };
        }
        return { path: path.resolve(bundlePath, "makensis") };
    };`

  // Transform the resolver in memory only; an upstream shape change must fail
  // the build instead of silently restoring the broken .cmd entrypoint.
  registerHooks({
    load(url, context, nextLoad) {
      const loaded = nextLoad(url, context)
      if (url !== nsisUrl) return loaded
      const source = loaded.source.toString()
      if (!source.includes(needle)) {
        throw new Error('app-builder-lib NSIS entrypoint shape changed; revalidate patch-electron-builder-nsis.mjs')
      }
      return { ...loaded, source: source.replace(needle, replacement) }
    }
  })
}
