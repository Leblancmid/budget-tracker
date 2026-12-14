import { useState } from 'react'
import { Copy } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { toast } from '@/lib/toast'
import { copyText } from '@/utils/clipboard'
import { reviewMessage } from '@/utils/reviews'

export interface ReviewLink {
  url: string
  item: string
  days: number
}

/** The review link for a trade just marked done: copy it and send it to the buyer. */
export function ReviewLinkModal({ open, onClose, link }: {
  open: boolean
  onClose: () => void
  link: ReviewLink | null
}) {
  const [busy, setBusy] = useState(false)

  const copy = async () => {
    if (!link) return
    setBusy(true)
    try {
      if (await copyText(reviewMessage(link.url))) {
        toast.success(`Copied. Paste it to the buyer on Discord or WhatsApp. The link works for ${link.days} days.`)
      } else {
        toast.error(`Couldn't copy. The link: ${link.url}`)
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open={open && !!link} onClose={onClose} title="Trade done" size="lg">
      {link && (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-gray-600 dark:text-gray-300">
            {link.item} is done. Send the buyer a review link so their review can show on the website.
          </p>
          <code className="block overflow-x-auto rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-600 dark:bg-gray-800 dark:text-gray-300">
            {link.url}
          </code>
          <p className="text-xs text-gray-400 dark:text-gray-500">The link works for {link.days} days.</p>
          <div className="modal-footer flex justify-end gap-3 pt-1">
            <Button variant="secondary" onClick={onClose}>Close</Button>
            <Button icon={<Copy className="h-4 w-4" />} onClick={copy} loading={busy}>Copy review link</Button>
          </div>
        </div>
      )}
    </Modal>
  )
}
