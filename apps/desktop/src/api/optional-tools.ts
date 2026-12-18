import { hermesApi } from './client'

export interface OptionalToolRow {
  id: 'ffmpeg' | 'chromium' | 'git'
  installed: boolean
  status: 'idle' | 'running' | 'done' | 'error' | string
  error: string
}

export function getOptionalTools(): Promise<{ tools: OptionalToolRow[] }> {
  return hermesApi<{ tools: OptionalToolRow[] }>({ path: '/api/optional-tools' })
}

/** The server starts the download and returns. The row's status is polled with getOptionalTools. */
export function installOptionalTool(name: 'ffmpeg' | 'chromium' | 'git'): Promise<{ tools: OptionalToolRow[] }> {
  return hermesApi<{ tools: OptionalToolRow[] }>({
    method: 'POST',
    path: `/api/optional-tools/${name}/install`,
    timeoutMs: 60_000
  })
}
