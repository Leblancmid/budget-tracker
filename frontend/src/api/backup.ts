import api from './axios'
import type { ApiError } from '@/utils/api'

/** The file the server sent, named the way it sent it (e.g. budget_tracker.sql) */
export interface DatabaseFile {
  blob: Blob
  filename: string
}

/** The name from Content-Disposition, or the fallback when a server leaves it out. */
export function filenameFrom(disposition: string, fallback: string): string {
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition)
  return match ? decodeURIComponent(match[1]) : fallback
}

/**
 * A failed download's body arrives as a Blob (the call asked for a file), so its JSON message has
 * to be read out before the toast can show it (e.g. why the export failed).
 */
export async function serverMessage(err: unknown): Promise<ApiError> {
  const body = (err as { response?: { data?: unknown } }).response?.data
  if (body instanceof Blob && body.type.includes('json')) {
    try {
      const message = (JSON.parse(await body.text()) as { message?: string }).message
      if (message) return { ...(err as ApiError), message }
    } catch {
      // Not JSON after all: keep the original error
    }
  }
  return err as ApiError
}

/** Admins only: a fresh SQL dump of the whole database */
export const backupApi = {
  export: async (): Promise<DatabaseFile> => {
    try {
      const r = await api.get<Blob>('/admin/database/backup', { responseType: 'blob', timeout: 120_000 })
      return {
        blob: r.data,
        filename: filenameFrom(String(r.headers['content-disposition'] ?? ''), 'budget_tracker.sql'),
      }
    } catch (err) {
      throw await serverMessage(err)
    }
  },
}
