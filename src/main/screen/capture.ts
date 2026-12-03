import { t, tk } from '@shared/i18n'
import { createHash } from 'node:crypto'
import { screen } from 'electron'
import type { ChatImage, ScreenSyncResult } from '@shared/types'
import { screenSources } from '../media/permissions'
import type { ProviderRegistry } from '../providers/registry'
import type { Ocr } from '../screen/ocr'
import type { SettingsStore } from '../storage/settings'
import { displayProtectionSupported } from '../windows/windows'

export const SCREEN_DENIED = tk('Снимки экрана выключены — разрешите их в «Настройки → Приватность»')

export interface CaptureContext {
  settings: () => ReturnType<SettingsStore['get']>
  overlay: () => Electron.BrowserWindow | null
  registry: ProviderRegistry
  ocr: Ocr
  notice: (msg: string) => void
}

let ocrInstalling: Promise<boolean> | null = null

async function grabDisplayThumbnail(maxWidth: number): Promise<Electron.NativeImage> {
  const cursor = screen.getCursorScreenPoint()
  const display = screen.getDisplayNearestPoint(cursor)
  const fullW = Math.round(display.size.width * display.scaleFactor)
  const fullH = Math.round(display.size.height * display.scaleFactor)
  const reqW = Math.min(fullW, maxWidth)
  const reqH = Math.max(1, Math.round((fullH * reqW) / Math.max(1, fullW)))
  const sources = await screenSources({ types: ['screen'], thumbnailSize: { width: reqW, height: reqH } })
  const src = sources.find((x) => x.display_id === String(display.id)) ?? sources[0]
  if (!src) throw new Error(t('Не удалось получить изображение экрана'))
  let img = src.thumbnail
  const { width } = img.getSize()
  if (width > maxWidth) img = img.resize({ width: maxWidth, quality: 'best' })
  return img
}

async function ensureOcrInstalled(ctx: Pick<CaptureContext, 'ocr' | 'notice'>): Promise<boolean> {
  if (ctx.ocr.installed()) return true
  if (!ocrInstalling) {
    ctx.notice(t('Загружаю локальный OCR для слежения за экраном…'))
    ocrInstalling = ctx.ocr
      .install()
      .then(() => true)
      .catch(() => false)
      .finally(() => {
        ocrInstalling = null
      })
  }
  return ocrInstalling
}

/** Captures the active display near the cursor and downscales oversized frames. */
export async function captureDisplayPng(ctx: Pick<CaptureContext, 'settings' | 'overlay' | 'notice'>): Promise<{ png: Buffer; image: ChatImage } | null> {
  if (!ctx.settings().consent.screen) {
    ctx.notice(t(SCREEN_DENIED))
    return null
  }
  const ov = ctx.overlay()
  const overlayWasVisible = !!ov?.isVisible()
  const protectedOverlay = ctx.settings().overlay.protect && displayProtectionSupported() && process.platform !== 'darwin'
  if (overlayWasVisible && !protectedOverlay) ov!.hide()
  try {
    const img = await grabDisplayThumbnail(1600)
    const png = img.toPNG()
    return { png, image: { mime: 'image/png', base64: png.toString('base64') } }
  } catch (e) {
    ctx.notice(e instanceof Error ? e.message : String(e))
    return null
  } finally {
    if (overlayWasVisible && !protectedOverlay) ov?.showInactive()
  }
}

/**
 * Silent, zero-cost screen sync for overlay teleprompter scrolling:
 * skips PNG encoding & OCR unless the downscaled screen bitmap changed.
 */
export async function captureScreenSync(
  ctx: Pick<CaptureContext, 'settings' | 'ocr' | 'notice'>,
  prevHash?: string
): Promise<ScreenSyncResult> {
  if (!ctx.settings().consent.screen) return { ok: false, reason: 'consent' }
  try {
    const img = await grabDisplayThumbnail(1280)
    const hash = createHash('sha1').update(img.resize({ width: 320 }).toBitmap()).digest('hex')
    if (prevHash && hash === prevHash) return { ok: true, changed: false, hash }
    if (!(await ensureOcrInstalled(ctx))) return { ok: false, reason: 'ocr' }
    const ocrText = await ctx.ocr.recognize(img.toPNG())
    return { ok: true, changed: true, hash, ocrText }
  } catch {
    return { ok: false, reason: 'error' }
  }
}

/** Sends image to vision model if available, falling back cleanly to local OCR text. */
export async function dispatchScreenImage(
  png: Buffer,
  ctx: Pick<CaptureContext, 'settings' | 'registry' | 'ocr' | 'notice'>,
  send: (image: ChatImage | null, ocrText: string | null) => Promise<void> | void
): Promise<void> {
  const st = ctx.settings()
  const target = ctx.registry.resolve('vision', st) ?? ctx.registry.resolve('quick_answer', st)
  const visionKnownBad = target ? ctx.registry.visionOk.get(`${target.cfg.id}/${target.model}`) === false : true
  if (target && !visionKnownBad) {
    await send({ mime: 'image/png', base64: png.toString('base64') }, null)
    return
  }
  try {
    ctx.notice(t('Модель без vision — использован локальный OCR (качество зависит от чёткости текста)'))
    const text = await ctx.ocr.recognize(png)
    await send(null, text || t('(OCR не нашёл текста)'))
  } catch (e) {
    ctx.notice(t('Снимок не отправлен: {v}', { v: e instanceof Error ? e.message : String(e) }))
  }
}

/** Auto-capture helper when screenAwareDefense is enabled for voice questions. */
export async function captureAutoScreenContext(
  ctx: CaptureContext
): Promise<{ image: ChatImage | null; ocrText: string | null } | null> {
  const snap = await captureDisplayPng(ctx)
  if (!snap) return null
  const st = ctx.settings()
  const quick = ctx.registry.resolve('quick_answer', st)
  const key = quick ? `${quick.cfg.id}/${quick.model}` : ''
  const visionState = key ? ctx.registry.visionOk.get(key) : false
  const visionTarget = ctx.registry.resolve('vision', st)
  const sameAsVisionRole = !!(quick && visionTarget && visionTarget.cfg.id === quick.cfg.id && visionTarget.model === quick.model)
  const likelyVisionPreset = !!(quick && ['gemini', 'openai', 'anthropic', 'openrouter'].includes(quick.cfg.preset))
  if (visionState === true || (visionState === undefined && (sameAsVisionRole || likelyVisionPreset))) {
    return { image: snap.image, ocrText: null }
  }
  if (!ctx.ocr.installed()) return null
  try {
    const text = await ctx.ocr.recognize(snap.png)
    return text.trim() ? { image: null, ocrText: text } : null
  } catch {
    return null
  }
}
