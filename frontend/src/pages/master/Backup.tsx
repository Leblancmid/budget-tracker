import { useState } from 'react'
import { Database, Download, HardDriveDownload, ShieldCheck } from 'lucide-react'
import { backupApi } from '@/api/backup'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { toast } from '@/lib/toast'
import { errorMessage } from '@/utils/api'
import { saveBlob } from '@/utils/download'

const RESTORE_STEPS = [
  'Keep the .sql file somewhere safe. It holds every record in the app.',
  'Try it on a copy database first, never straight onto the live one.',
  'When it looks right, import it with phpMyAdmin, or: mysql -u root budget_tracker < the-file.sql',
]

/** Admins: download a fresh SQL dump of the database (also useful before moving to another PC). */
export default function Backup() {
  const [busy, setBusy] = useState(false)

  const download = async () => {
    setBusy(true)
    try {
      const { blob, filename } = await backupApi.export()
      saveBlob(blob, filename)
      toast.success(`Downloaded ${filename}. Keep it somewhere safe.`)
    } catch (err) {
      toast.error(errorMessage(err, 'Could not download the database.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-gray-900 dark:text-white">Backup &amp; restore</h1>
        <p className="text-sm text-gray-500 dark:text-gray-400">Get a copy of the database on this PC, or keep one before a restore.</p>
      </div>

      <Card className="overflow-hidden">
        <div className="flex items-start gap-4 p-5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-violet-100 text-violet-600 dark:bg-violet-900/40 dark:text-violet-300">
            <Database size={20} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">Download the database</h2>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
              Makes a fresh <span className="font-medium text-gray-700 dark:text-gray-300">.sql</span> dump of the whole database
              and saves it through your browser, like any other download.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3 border-t border-gray-100 bg-gray-50/60 px-5 py-3 dark:border-gray-800 dark:bg-gray-800/20">
          <Button icon={<Download className="h-4 w-4" />} onClick={download} loading={busy}>Download database</Button>
          <p className="text-xs text-gray-400 dark:text-gray-500">Takes a few seconds. The file can be a few MB.</p>
        </div>
      </Card>

      <Card className="p-5">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
          <HardDriveDownload size={16} className="text-violet-500" /> Restoring this file
        </h2>
        <ol className="mt-3 flex list-decimal flex-col gap-2 pl-5 text-sm text-gray-600 dark:text-gray-300">
          {RESTORE_STEPS.map((step) => <li key={step}>{step}</li>)}
        </ol>
      </Card>

      <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-300">
        <ShieldCheck size={14} className="mt-0.5 shrink-0" />
        <p>Only admins can download this file. It contains every record and password hash, so don't share it or leave it in a public folder.</p>
      </div>
    </div>
  )
}
