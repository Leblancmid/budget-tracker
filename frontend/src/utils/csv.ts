import { saveBlob } from './download'

type Row = Record<string, string | number | null | undefined>

export function exportCsv(filename: string, rows: Row[]): void {
  if (rows.length === 0) return

  const headers = Object.keys(rows[0])
  const escape  = (v: string | number | null | undefined) => {
    const s = v == null ? '' : String(v)
    return s.includes(',') || s.includes('"') || s.includes('\n')
      ? `"${s.replace(/"/g, '""')}"`
      : s
  }

  const lines = [
    headers.join(','),
    ...rows.map((r) => headers.map((h) => escape(r[h])).join(',')),
  ]

  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' })
  saveBlob(blob, filename.endsWith('.csv') ? filename : `${filename}.csv`)
}
