import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Clipboard, Download, FileText, Megaphone, Share2 } from 'lucide-react'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { useRucoyAccounts } from '@/hooks/useRucoyAccounts'
import { useLoadedImages } from '@/hooks/useLoadedImages'
import { readJson, STORAGE_KEYS, writeJson } from '@/lib/storage'
import { toast } from '@/lib/toast'
import { errorMessage } from '@/utils/api'
import type { RucoyAccount } from '@/types'
import type { KitImage } from '@/api/business'
import {
  DEFAULT_CROP, isNewListing, listingPrice, listingCaption, listingTitle, sameOriginPath, sortForListing,
  type CropInsets,
} from '@/utils/listing'
import { accessoriesFor } from '@/utils/accessories'
import { AccountPickRow } from './listing/AccountPickRow'
import { PublishToWebsite } from './listing/PublishToWebsite'
import { GoldRatesCard } from './listing/GoldRatesCard'
import { LikelyBuyersModal } from './listing/LikelyBuyersModal'
import { useLikelyBuyers } from '@/hooks/useLikelyBuyers'
import { canvasToBlob, drawListing, pngUnder, type ListingTile } from './listing/drawListing'

interface KitSettings {
  columns: number
  newForDays: number
  headline: string
  promos: string
  /** Website link for the caption */
  link: string
  /** How much of each screenshot edge to cut, to keep just the stats panel */
  crop: CropInsets
}

const CROP_SIDES: { key: keyof CropInsets; label: string }[] = [
  { key: 'top', label: 'Top' },
  { key: 'bottom', label: 'Bottom' },
  { key: 'left', label: 'Left' },
  { key: 'right', label: 'Right' },
]

const DEFAULTS: KitSettings = {
  columns: 3,
  newForDays: 3,
  headline: 'Rucoy accounts for sale',
  promos: 'SELL GOLD\nBUY 700 - 800 ACCOUNT',
  link: 'https://leblancmid.pages.dev/',
  crop: DEFAULT_CROP,
}

/**
 * Copy text even on a plain http:// address (where the modern clipboard is off), using the older
 * select-and-copy way. True if it worked.
 */
function copyTextAnywhere(text: string): boolean {
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.opacity = '0'
  document.body.appendChild(area)
  area.select()
  let ok = false
  try { ok = document.execCommand('copy') } catch { ok = false }
  area.remove()
  return ok
}

/**
 * Builds the image posted in Discord / WhatsApp straight from the accounts for sale:
 * screenshots cropped to the stats panel, NEW ribbons, optional prices and promo tags.
 */
export default function ListingKit() {
  const { accounts, loading, error, refetch, update } = useRucoyAccounts()
  const [settings, setSettings] = useState<KitSettings>(() => ({ ...DEFAULTS, ...readJson<Partial<KitSettings>>(STORAGE_KEYS.listingKit, {}) }))
  const [savingPriceId, setSavingPriceId] = useState<number | null>(null)
  const [savingHiddenId, setSavingHiddenId] = useState<number | null>(null)
  const [nowMs] = useState(() => Date.now())
  const canvasRef = useRef<HTMLCanvasElement>(null)
  /** The preview as a JPEG, ready for the phone's share sheet (see the drawing effect) */
  const shareFile = useRef<File | null>(null)
  // Past buyers of a similar account, per account (message them first), and whose list is open
  const likelyBuyers = useLikelyBuyers()
  const [regularsFor, setRegularsFor] = useState<RucoyAccount | null>(null)

  const patch = (p: Partial<KitSettings>) => {
    const next = { ...settings, ...p }
    setSettings(next)
    writeJson(STORAGE_KEYS.listingKit, next)
  }

  const ordered  = useMemo(() => sortForListing(accounts), [accounts])
  const included = useMemo(() => ordered.filter((a) => a.screenshot && !a.listing_hidden), [ordered])
  const promos   = useMemo(() => settings.promos.split('\n').map((p) => p.trim()).filter(Boolean), [settings.promos])
  const urls     = useMemo(() => included.map((a) => sameOriginPath(a.screenshot!)), [included])
  const { images, failed, loading: shotsLoading } = useLoadedImages(urls)
  // Accessory icons used by the included accounts (bundled with the app, so they always load)
  const iconSrcs = useMemo(
    () => [...new Set(included.flatMap((a) => accessoriesFor(a.accessories).map((x) => x.src)))].sort(),
    [included],
  )
  const { images: icons, loading: iconsLoading } = useLoadedImages(iconSrcs)
  const imagesLoading = shotsLoading || iconsLoading

  const tiles: ListingTile[] = useMemo(() => included.flatMap((a, i) => {
    const image = images.get(urls[i])
    if (!image) return []
    return [{
      image,
      isNew: isNewListing(a.listed_at, nowMs, settings.newForDays),
      priceLabel: a.show_price ? listingPrice(a) : null,
      accessories: accessoriesFor(a.accessories).flatMap((x) => icons.get(x.src) ?? []),
    }]
  }), [included, images, icons, urls, nowMs, settings.newForDays])

  // Paint the canvas (an external system) whenever what's on it changes
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !tiles.length) return
    drawListing(canvas, tiles, { columns: settings.columns, promos, crop: settings.crop })
    // Ready the picture for "Share to WhatsApp" now: a phone only opens its share sheet if it's
    // asked right on the tap, with no time spent preparing
    shareFile.current = null
    let current = true
    canvasToBlob(canvas, 'image/jpeg', 0.92)
      .then((blob) => { if (current) shareFile.current = new File([blob], 'Leblanc.jpg', { type: 'image/jpeg' }) })
      .catch(() => {})
    return () => { current = false }
  }, [tiles, settings.columns, settings.crop, promos])

  const toggleHidden = async (a: RucoyAccount) => {
    const hide = !a.listing_hidden
    setSavingHiddenId(a.id)
    try {
      await update(a.id, { email: a.email, listing_hidden: hide })
      toast.success(hide ? `${listingTitle(a)} is hidden from the for-sale post.` : `${listingTitle(a)} is back in the for-sale post.`)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setSavingHiddenId(null)
    }
  }

  const toggleShowPrice = async (a: RucoyAccount) => {
    setSavingPriceId(a.id)
    try {
      await update(a.id, { email: a.email, show_price: !a.show_price })
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setSavingPriceId(null)
    }
  }

  const copyImage = async () => {
    if (!canvasRef.current) return
    try {
      const { blob, scale } = await pngUnder(canvasRef.current)
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
      toast.success(scale < 1
        ? `Image copied at ${Math.round(scale * 100)}% size to fit Discord’s 10 MB limit. Use Download for full size.`
        : 'Image copied — paste it into Discord with Ctrl+V.')
    } catch {
      toast.error('Your browser blocked copying the image. Use Download instead.')
    }
  }

  const downloadImage = async () => {
    if (!canvasRef.current) return
    try {
      const blob = await canvasToBlob(canvasRef.current, 'image/jpeg', 0.92)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = 'Leblanc.jpg'
      link.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  /** The image as drawn, under Discord's size limit, with the caption: for the Discord listings channel */
  const kitImage = async (): Promise<KitImage | null> => {
    if (!canvasRef.current || tiles.length === 0) return null
    const { blob } = await pngUnder(canvasRef.current)
    return { blob, caption: listingCaption(included, { headline: settings.headline, link: settings.link, promos }) }
  }

  /**
   * Share to WhatsApp groups. Phone: the phone's share sheet with the image and caption, so you
   * pick WhatsApp and tick several groups at once (you send it yourself: no bot, no risk to your
   * number). Computer (no share sheet for files): copies the image and opens WhatsApp Web.
   */
  const shareToWhatsApp = () => {
    const caption = listingCaption(included, { headline: settings.headline, link: settings.link, promos })
    const phone = window.matchMedia('(pointer: coarse)').matches
    if (phone) {
      // The share sheet must open right on the tap (the browser refuses it after a delay), so the
      // image was prepared beforehand, when the preview was drawn
      const file = shareFile.current
      if (!file) { toast.error('The image is still being prepared. Try again in a second.'); return }
      if (!navigator.canShare?.({ files: [file] })) {
        toast.error("This browser can't share pictures. Use Download, then send it in WhatsApp.")
        return
      }
      // Some phones drop the text when sharing a picture: keep it on the clipboard to paste
      navigator.clipboard?.writeText(caption).catch(() => {})
      navigator.share({ files: [file], text: caption }).catch((err: unknown) => {
        const name = err instanceof DOMException ? err.name : 'Error'
        if (name === 'AbortError') return // closed the share sheet
        toast.error(`Sharing didn't open (${name}). Use Download, then send it in WhatsApp.`)
      })
      return
    }
    void copyForWhatsAppWeb(caption)
  }

  /** Computer: copy the image and open WhatsApp Web, to paste it into each group */
  const copyForWhatsAppWeb = async (caption: string) => {
    if (!canvasRef.current) return
    // Copying pictures only works on a secure address (https or localhost); over a plain http://
    // address the browser has no image clipboard, so save the picture instead
    try {
      if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') throw new Error('no image clipboard')
      const { blob } = await pngUnder(canvasRef.current)
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
      window.open('https://web.whatsapp.com/', '_blank', 'noopener')
      toast.success('Image copied. In WhatsApp Web, open a group and press Ctrl+V, then use Copy caption for the text.')
      return
    } catch { /* fall back to saving it */ }

    await downloadImage()
    const captionCopied = copyTextAnywhere(caption)
    window.open('https://web.whatsapp.com/', '_blank', 'noopener')
    toast.success(`Saved Leblanc.jpg${captionCopied ? ' and copied the caption' : ''}. In WhatsApp Web, open a group, drag the picture in (or click 📎 and pick it)${captionCopied ? ', and paste the caption' : ''}.`)
  }

  const copyCaption = async () => {
    const caption = listingCaption(included, { headline: settings.headline, link: settings.link, promos })
    try {
      await navigator.clipboard.writeText(caption)
      toast.success('Caption copied.')
    } catch {
      // A plain http:// address has no modern clipboard: the older way still works there
      if (copyTextAnywhere(caption)) toast.success('Caption copied.')
      else toast.error('Your browser blocked copying the caption.')
    }
  }

  const missingShots = ordered.filter((a) => !a.screenshot).length

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-bold text-gray-900 dark:text-gray-100">
          <Megaphone className="h-5 w-5 text-teal-600 dark:text-teal-400" /> Listing Kit
        </h1>
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
          The image you post in Discord and WhatsApp, built from the accounts you have for sale.
        </p>
      </div>

      {error ? (
        <Card className="p-6 text-center">
          <p className="text-sm text-red-500">{error}</p>
          <Button variant="secondary" size="sm" className="mt-3" onClick={refetch}>Try again</Button>
        </Card>
      ) : loading ? (
        <Card className="p-10 text-center text-sm text-gray-400">Loading accounts…</Card>
      ) : ordered.length === 0 ? (
        <Card className="p-10 text-center">
          <p className="text-sm text-gray-600 dark:text-gray-300">No accounts for sale right now.</p>
          <Link to="/business/transactions" className="mt-2 inline-block text-sm font-semibold text-indigo-600 dark:text-indigo-400 hover:underline">
            Add one in Sales
          </Link>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">

          {/* Left: what goes in the image */}
          <div className="flex flex-col gap-6">
            <Card className="overflow-hidden">
              <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3 dark:border-gray-800">
                <h2 className="text-sm font-semibold text-gray-800 dark:text-gray-100">Accounts ({included.length} in image)</h2>
                {missingShots > 0 && (
                  <span className="text-xs text-amber-600 dark:text-amber-400">{missingShots} without screenshot</span>
                )}
              </div>
              <ul className="divide-y divide-gray-100 scrollbar-thin dark:divide-gray-800 xl:max-h-[420px] xl:overflow-y-auto">
                {ordered.map((a) => (
                  <AccountPickRow
                    key={a.id}
                    a={a}
                    included={!a.listing_hidden}
                    isNew={isNewListing(a.listed_at, nowMs, settings.newForDays)}
                    nowMs={nowMs}
                    savingPrice={savingPriceId === a.id}
                    savingHidden={savingHiddenId === a.id}
                    regulars={likelyBuyers[a.id]?.length ?? 0}
                    onToggleHidden={() => toggleHidden(a)}
                    onToggleShowPrice={() => toggleShowPrice(a)}
                    onShowRegulars={() => setRegularsFor(a)}
                  />
                ))}
              </ul>
            </Card>
            {regularsFor && (
              <LikelyBuyersModal title={listingTitle(regularsFor)} buyers={likelyBuyers[regularsFor.id] ?? []} onClose={() => setRegularsFor(null)} />
            )}

            <Card className="flex flex-col gap-4 p-4">
              <h2 className="text-sm font-semibold text-gray-800 dark:text-gray-100">Image settings</h2>
              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <label htmlFor="kit-columns" className="text-sm font-medium text-gray-700 dark:text-gray-300">Columns</label>
                  <select
                    id="kit-columns"
                    value={settings.columns}
                    onChange={(e) => patch({ columns: Number(e.target.value) })}
                    className="block w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                  >
                    {[2, 3, 4].map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <Input
                  label="NEW for (days)"
                  type="number"
                  min={0}
                  max={30}
                  value={settings.newForDays}
                  onChange={(e) => patch({ newForDays: Math.max(0, Math.min(30, Number(e.target.value) || 0)) })}
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="kit-promos" className="text-sm font-medium text-gray-700 dark:text-gray-300">Promo tags (one per line)</label>
                <textarea
                  id="kit-promos"
                  rows={2}
                  value={settings.promos}
                  onChange={(e) => patch({ promos: e.target.value })}
                  className="block w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                />
              </div>
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <p className="text-sm font-medium text-gray-700 dark:text-gray-300">Crop screenshots (%)</p>
                  <button
                    type="button"
                    onClick={() => patch({ crop: DEFAULT_CROP })}
                    className="text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    Reset
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                  {CROP_SIDES.map(({ key, label }) => (
                    <label key={key} className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-300">
                      <span className="w-12 shrink-0">{label}</span>
                      <input
                        type="range"
                        min={0}
                        max={60}
                        value={settings.crop[key]}
                        onChange={(e) => patch({ crop: { ...settings.crop, [key]: Number(e.target.value) } })}
                        className="min-w-0 flex-1 accent-indigo-600"
                      />
                      <span className="w-7 text-right tabular-nums">{settings.crop[key]}</span>
                    </label>
                  ))}
                </div>
                <p className="mt-1 text-xs text-gray-400 dark:text-gray-500">Keeps just the stats panel and the account name. Adjust once if your screenshots are framed differently.</p>
              </div>
              <Input label="Website link (caption)" value={settings.link} onChange={(e) => patch({ link: e.target.value })} />
              <Input label="Caption headline" value={settings.headline} onChange={(e) => patch({ headline: e.target.value })} />
            </Card>

            <PublishToWebsite kitImage={kitImage} />
            <GoldRatesCard />
          </div>

          {/* Right: preview + actions */}
          <Card className="flex flex-col gap-4 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="mr-auto text-sm font-semibold text-gray-800 dark:text-gray-100">Preview</h2>
              <Button size="sm" icon={<Share2 size={14} />} onClick={shareToWhatsApp} disabled={!tiles.length || imagesLoading}
                title="Phone: pick WhatsApp and tick your groups. Computer: copies the image and opens WhatsApp Web.">
                Share to WhatsApp
              </Button>
              <Button size="sm" variant="secondary" icon={<Clipboard size={14} />} onClick={copyImage} disabled={!tiles.length || imagesLoading}>
                Copy image
              </Button>
              <Button size="sm" variant="secondary" icon={<FileText size={14} />} onClick={copyCaption} disabled={!included.length}>
                Copy caption
              </Button>
              <button
                type="button"
                onClick={downloadImage}
                disabled={!tiles.length || imagesLoading}
                title="Download image"
                aria-label="Download image"
                className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 hover:text-gray-700 disabled:opacity-40 dark:text-gray-400 dark:hover:bg-gray-800"
              >
                <Download size={16} />
              </button>
            </div>

            {failed.length > 0 && (
              <p className="text-xs text-red-500">{failed.length} screenshot{failed.length > 1 ? 's' : ''} could not be loaded and {failed.length > 1 ? 'are' : 'is'} left out.</p>
            )}

            {included.length === 0 ? (
              <div className="flex h-64 items-center justify-center rounded-lg border border-dashed border-gray-300 text-sm text-gray-400 dark:border-gray-700">
                Pick at least one account with a screenshot.
              </div>
            ) : imagesLoading ? (
              <div className="flex h-64 items-center justify-center rounded-lg bg-gray-50 text-sm text-gray-400 dark:bg-gray-800/50">
                Loading screenshots…
              </div>
            ) : null}
            <canvas
              ref={canvasRef}
              className={['h-auto w-full rounded-lg', tiles.length && !imagesLoading ? '' : 'hidden'].join(' ')}
            />
            <p className="text-xs text-gray-400 dark:text-gray-500">
              Copy image, then paste it with Ctrl+V in each server. Posting stays manual on purpose: automating your own Discord account breaks Discord’s rules and puts your name at risk.
            </p>
          </Card>
        </div>
      )}
    </div>
  )
}
