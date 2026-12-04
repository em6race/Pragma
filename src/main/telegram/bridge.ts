import { t, tk, variants } from '@shared/i18n'
import type {
  AnswerEvent,
  AppSnapshot,
  ChatImage,
  Profile,
  QuestionEvent,
  Settings
} from '@shared/types'

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>

const API_ROOT = 'https://api.telegram.org'
const BASE_STREAM_EDIT_INTERVAL_MS = 1300
const BACKOFF_STREAM_EDIT_INTERVAL_MS = 2600
const BACKOFF_TTL_MS = 120_000
const MAX_TG_IMAGE_BYTES = 8 * 1024 * 1024
const MAX_TG_TEXT_CHARS = 8000
const MAX_PENDING_REPLIES = 100

const BTN_ANSWER = tk('⚡ Ответить сейчас')
const BTN_VS = tk('👁 Голос+Экран')
const BTN_SCREEN = tk('📸 Скрин')
const BTN_PROFILE = tk('📂 Профиль')
const BTN_MODEL = tk('🔄 Модель')
const BTN_PAUSE = tk('⏸ Пауза')
const BTN_RESUME = tk('▶ Продолжить')
const BTN_STATUS = tk('ℹ️ Статус')
const BTN_STOP = tk('❌ Стоп')

export function phoneRemoteKeyboard() {
  return {
    keyboard: [
      [{ text: t(BTN_ANSWER) }, { text: t(BTN_VS) }, { text: t(BTN_SCREEN) }],
      [{ text: t(BTN_PROFILE) }, { text: t(BTN_MODEL) }, { text: t(BTN_PAUSE) }],
      [{ text: t(BTN_STATUS) }, { text: t(BTN_STOP) }]
    ],
    resize_keyboard: true,
    is_persistent: true
  }
}

function isBtn(raw: string, key: string, cmd: string): boolean {
  return raw === cmd || variants(key).includes(raw)
}

/** Split long Telegram messages cleanly without cutting mid-line or breaking Telegram's 4096-char ceiling. */
export function chunkTelegramMessage(text: string, maxLen = 2800): string[] {
  const clean = text.trim()
  if (!clean) return []
  if (clean.length <= maxLen) return [clean]

  const chunks: string[] = []
  let rest = clean
  while (rest.length > maxLen) {
    let splitAt = rest.lastIndexOf('\n\n', maxLen)
    if (splitAt < maxLen * 0.45) splitAt = rest.lastIndexOf('\n', maxLen)
    if (splitAt < maxLen * 0.45) splitAt = rest.lastIndexOf(' ', maxLen)
    if (splitAt < 1) splitAt = maxLen
    chunks.push(rest.slice(0, splitAt).trimEnd())
    rest = rest.slice(splitAt).trimStart()
  }
  if (rest) chunks.push(rest)
  return chunks
}

interface TgUpdate {
  update_id: number
  message?: TgMessage
  callback_query?: {
    id: string
    data?: string
    from: { id: number; username?: string; first_name?: string }
    message?: TgMessage
  }
}

interface TgMessage {
  message_id: number
  chat: { id: number; type?: string; title?: string; username?: string; first_name?: string }
  from?: { id: number; username?: string; first_name?: string }
  text?: string
  caption?: string
  photo?: { file_id: string; width: number; height: number; file_size?: number }[]
  document?: { file_id: string; mime_type?: string; file_name?: string }
  reply_to_message?: { message_id: number; text?: string; caption?: string }
}

interface TgResponse<T> {
  ok: boolean
  error_code?: number
  result?: T
  description?: string
  parameters?: { retry_after?: number }
}

function redactToken(text: string, token: string): string {
  const clean = text.replace(/bot\d{6,12}:[A-Za-z0-9_-]{20,}/g, 'bot[secret]')
  return token ? clean.split(token).join('[secret]') : clean
}

async function callTg<T>(
  fetchFn: FetchLike,
  token: string,
  method: string,
  body?: Record<string, unknown>,
  signal?: AbortSignal
): Promise<TgResponse<T>> {
  const url = `${API_ROOT}/bot${token}/${method}`
  const ownSignal = signal ?? AbortSignal.timeout(method === 'getUpdates' ? 35_000 : 15_000)
  const res = await fetchFn(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body ?? {}),
    signal: ownSignal
  })
  return (await res.json()) as TgResponse<T>
}

export async function autodetectChatId(
  token: string,
  fetchFn: FetchLike = globalThis.fetch,
  timeoutS = 20
): Promise<{ ok: true; chatId: string; from: string } | { ok: false; error: string }> {
  const clean = token.trim()
  if (!clean) return { ok: false, error: 'Bot token is empty' }
  const first = await callTg<TgUpdate[]>(fetchFn, clean, 'getUpdates', {
    limit: 20,
    timeout: 0,
    allowed_updates: ['message']
  })
  if (!first.ok) return { ok: false, error: first.description ?? 'Telegram API error' }
  const pick = (updates: TgUpdate[]) => {
    for (let i = updates.length - 1; i >= 0; i--) {
      const msg = updates[i].message
      if (msg?.chat?.id !== undefined) {
        const who = msg.from?.username ? `@${msg.from.username}` : msg.from?.first_name ?? msg.chat.title ?? String(msg.chat.id)
        return { chatId: String(msg.chat.id), from: who, updateId: updates[i].update_id }
      }
    }
    return null
  }
  const existing = pick(first.result ?? [])
  if (existing) return { ok: true, chatId: existing.chatId, from: existing.from }

  const waited = await callTg<TgUpdate[]>(fetchFn, clean, 'getUpdates', {
    limit: 5,
    timeout: timeoutS,
    allowed_updates: ['message']
  })
  if (!waited.ok) return { ok: false, error: waited.description ?? 'Telegram API error' }
  const found = pick(waited.result ?? [])
  if (found) return { ok: true, chatId: found.chatId, from: found.from }
  return { ok: false, error: 'No messages found yet — send /start to your bot in Telegram and retry' }
}

export async function sendTestMessage(
  token: string,
  chatId: string,
  fetchFn: FetchLike = globalThis.fetch
): Promise<{ ok: boolean; error?: string }> {
  const cleanToken = token.trim()
  const cleanChat = chatId.trim()
  if (!cleanToken || !cleanChat) return { ok: false, error: 'Token or Chat ID is missing' }
  try {
    const res = await callTg<TgMessage>(fetchFn, cleanToken, 'sendMessage', {
      chat_id: cleanChat,
      text: 'Pragma: Telegram remote connected successfully.',
      reply_markup: phoneRemoteKeyboard()
    })
    return res.ok ? { ok: true } : { ok: false, error: redactToken(res.description ?? 'Failed to send test message', cleanToken) }
  } catch (e) {
    return { ok: false, error: redactToken(e instanceof Error ? e.message : String(e), cleanToken) }
  }
}

export async function downloadFileBytes(
  token: string,
  fileId: string,
  fetchFn: FetchLike = globalThis.fetch
): Promise<ChatImage | null> {
  const info = await callTg<{ file_path?: string; file_size?: number }>(fetchFn, token, 'getFile', { file_id: fileId })
  const filePath = info.result?.file_path
  if (!info.ok || !filePath) return null
  if (filePath.includes('..') || filePath.startsWith('/') || !/^[A-Za-z0-9_.\-/]{1,300}$/.test(filePath)) return null
  if (info.result?.file_size && info.result.file_size > MAX_TG_IMAGE_BYTES) return null

  const res = await fetchFn(`${API_ROOT}/file/bot${token}/${filePath}`, { signal: AbortSignal.timeout(15_000) })
  if (!res.ok) return null
  const contentLen = Number(res.headers.get('content-length') ?? '0')
  if (Number.isFinite(contentLen) && contentLen > MAX_TG_IMAGE_BYTES) return null
  const rawBuf = await res.arrayBuffer()
  if (rawBuf.byteLength === 0 || rawBuf.byteLength > MAX_TG_IMAGE_BYTES) return null
  const buf = Buffer.from(rawBuf)
  const mime = filePath.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg'
  return { mime, base64: buf.toString('base64') }
}

export function toTelegramHtml(text: string): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const slots: string[] = []
  const hold = (html: string) => {
    const idx = slots.push(html) - 1
    return `\x00H${idx}\x00`
  }
  let out = text.replace(/\r/g, '')
  out = out.replace(/```[\w+#.-]*\n([\s\S]*?)```/g, (_m, code: string) => hold(`<pre><code>${esc(code.trimEnd())}</code></pre>`))
  out = out.replace(/`([^`\n]+)`/g, (_m, code: string) => hold(`<code>${esc(code)}</code>`))
  out = esc(out)
  out = out.replace(/^#{1,6}\s+(.+)$/gm, (_m, h: string) => `<b>${h.trim()}</b>`)
  out = out.replace(/\*\*([^*\n]+?)\*\*/g, '<b>$1</b>')
  return out.replace(/\x00H(\d+)\x00/g, (_m, i: string) => slots[Number(i)] ?? '')
}

export interface TelegramDeps {
  fetch: FetchLike
  getToken: () => string | null
  getSettings: () => Settings
  getSnapshot: () => AppSnapshot
  getProfiles: () => Profile[]
  setProfile: (id: string) => void
  cycleAnswerModel?: () => Promise<string | null> | string | null
  onAnswerNow: () => void
  onVoiceScreen: () => void
  onScreenCapture: () => void
  onTogglePause: () => void
  onPanicStop: () => void
  onAskText: (text: string) => QuestionEvent | null
  onAskPhoto: (image: ChatImage, caption: string) => Promise<QuestionEvent | null>
  onExpand: () => void
  onCancel: () => void
  onNotice?: (msg: string) => void
  log: (ev: string, data?: unknown) => void
}

interface PendingFlush {
  token: string
  chatId: string
  snapshot: string
  replyMarkup?: { inline_keyboard: { text: string; callback_data: string }[][] }
  isTerminal: boolean
}

interface StreamSlot {
  questionId: string
  revision: number
  questionText: string
  fromTelegram: boolean
  replyToMessageId?: number
  sayText: string
  pointsText: string
  screenText: string
  deepText: string
  errorText: string
  activeStatus: AnswerEvent['status']
  statuses: Partial<Record<AnswerEvent['kind'], AnswerEvent['status']>>
  messageIds: number[]
  sentChunks: string[]
  sentMarkups: string[]
  lastRendered: string
  lastSentAt: number
  typingSent: boolean
  flushing: boolean
  timer: ReturnType<typeof setTimeout> | null
  pending: PendingFlush | null
}

export class TelegramBridge {
  private pollCtrl: AbortController | null = null
  private pollActive = false
  private offset = 0
  private slots = new Map<string, StreamSlot>()
  private pendingReplyByQuestion = new Map<string, number>()
  private incomingReplyId: number | undefined
  private rateLimitUntil = 0

  constructor(private d: TelegramDeps) {}

  private streamIntervalMs(): number {
    return Date.now() < this.rateLimitUntil ? BACKOFF_STREAM_EDIT_INTERVAL_MS : BASE_STREAM_EDIT_INTERVAL_MS
  }

  private activeConfig(): { token: string; chatId: string; settings: Settings } | null {
    const s = this.d.getSettings()
    const token = this.d.getToken()?.trim() ?? ''
    const chatId = s.telegram?.chatId?.trim() ?? ''
    if (!s.telegram?.enabled || !token || !chatId || s.offline) return null
    return { token, chatId, settings: s }
  }

  refresh(): void {
    const cfg = this.activeConfig()
    if (!cfg) {
      this.stop()
      return
    }
    if (!this.pollActive) this.startLoop()
  }

  stop(): void {
    this.pollActive = false
    this.pollCtrl?.abort()
    this.pollCtrl = null
  }

  dispose(): void {
    this.stop()
    for (const slot of this.slots.values()) {
      if (slot.timer) clearTimeout(slot.timer)
    }
    this.slots.clear()
    this.pendingReplyByQuestion.clear()
  }

  /** Called whenever a SessionManager AnswerEvent emits (streaming delta, done, error, etc.). */
  onAnswerEvent(ev: AnswerEvent, question?: Pick<QuestionEvent, 'text' | 'trigger'>): void {
    if (ev.status === 'stale') return
    const key = `${ev.questionId}:${ev.revision}`
    const fromTelegram = question?.trigger === 'telegram' || this.pendingReplyByQuestion.has(ev.questionId)
    const cfg = this.activeConfig()
    if (!cfg) return
    if (!fromTelegram && cfg.settings.outputMode === 'overlay') return

    let slot = this.slots.get(key)
    if (!slot) {
      const queuedReplyId = this.pendingReplyByQuestion.get(ev.questionId)
      if (queuedReplyId !== undefined) this.pendingReplyByQuestion.delete(ev.questionId)
      const replyId = queuedReplyId ?? (question?.trigger === 'telegram' ? this.incomingReplyId : undefined)
      slot = {
        questionId: ev.questionId,
        revision: ev.revision,
        questionText: question?.text ?? '',
        fromTelegram,
        replyToMessageId: replyId,
        sayText: '',
        pointsText: '',
        screenText: '',
        deepText: '',
        errorText: '',
        activeStatus: ev.status,
        statuses: {},
        messageIds: [],
        sentChunks: [],
        sentMarkups: [],
        lastRendered: '',
        lastSentAt: 0,
        typingSent: false,
        flushing: false,
        timer: null,
        pending: null
      }
      this.slots.set(key, slot)
      if (this.slots.size > 40) {
        const first = this.slots.keys().next().value
        if (first) {
          const evicted = this.slots.get(first)
          if (evicted?.timer) clearTimeout(evicted.timer)
          this.slots.delete(first)
        }
      }
    } else if (!slot.replyToMessageId && question?.trigger === 'telegram' && this.incomingReplyId !== undefined) {
      slot.replyToMessageId = this.incomingReplyId
    }

    if (question?.text && !slot.questionText) slot.questionText = question.text
    if (ev.kind === 'say') slot.sayText = ev.text
    else if (ev.kind === 'points') slot.pointsText = ev.text
    else if (ev.kind === 'screen') slot.screenText = ev.text
    else if (ev.kind === 'deep') slot.deepText = ev.text
    if (ev.error) slot.errorText = ev.error.message
    else if (ev.status === 'streaming') slot.errorText = ''
    slot.activeStatus = ev.status
    slot.statuses[ev.kind] = ev.status

    const hasBodyContent = Boolean(slot.sayText || slot.screenText || slot.pointsText || slot.deepText || slot.errorText)
    const statuses = Object.values(slot.statuses)
    const isTerminal = statuses.length > 0 && statuses.every((s) => s === 'done' || s === 'error' || s === 'blocked' || s === 'cancelled')

    // Never waste the initial rate-limit window on an empty "❓ Question" stub before tokens arrive:
    // show Telegram's native "typing..." indicator once and deliver the real answer immediately on first text.
    if (!hasBodyContent && !isTerminal) {
      if (!slot.typingSent) {
        slot.typingSent = true
        void callTg(this.d.fetch, cfg.token, 'sendChatAction', { chat_id: cfg.chatId, action: 'typing' }).catch(() => undefined)
      }
      return
    }

    const flushUrgent = isTerminal || ev.status === 'done' || ev.status === 'error' || ev.status === 'blocked'
    const anyFailed = statuses.some((s) => s === 'error' || s === 'blocked')
    const anyDone = statuses.some((s) => s === 'done')

    const enqueue = (urgent: boolean) => {
      const latestCfg = this.activeConfig()
      if (!latestCfg) return
      const snapshot = this.formatSlot(slot)
      if (!snapshot || snapshot === slot.lastRendered) return
      const latestStatuses = Object.values(slot.statuses)
      const terminalNow = latestStatuses.length > 0 && latestStatuses.every((s) => s === 'done' || s === 'error' || s === 'blocked' || s === 'cancelled')
      const doneNow = latestStatuses.some((s) => s === 'done')
      const failedNow = latestStatuses.some((s) => s === 'error' || s === 'blocked')
      const inlineMarkup =
        terminalNow && doneNow && !failedNow && (slot.sayText || slot.screenText) && !slot.deepText && !slot.errorText
          ? { inline_keyboard: [[{ text: t('📖 Подробнее'), callback_data: 'deep' }]] }
          : !terminalNow
            ? { inline_keyboard: [[{ text: t('⏹ Отменить'), callback_data: 'cancel' }]] }
            : undefined

      slot.lastRendered = snapshot
      slot.pending = {
        token: latestCfg.token,
        chatId: latestCfg.chatId,
        snapshot,
        replyMarkup: inlineMarkup,
        isTerminal: terminalNow || urgent || (slot.pending?.isTerminal ?? false)
      }
      if (!slot.flushing) {
        slot.flushing = true
        void this.drainSlot(slot)
      }
    }

    const now = Date.now()
    const elapsed = now - slot.lastSentAt
    const editIntervalMs = this.streamIntervalMs()
    if (!flushUrgent && (slot.flushing || elapsed < editIntervalMs)) {
      if (!slot.flushing && !slot.timer) {
        const waitMs = Math.max(40, editIntervalMs - elapsed)
        slot.timer = setTimeout(() => {
          slot.timer = null
          enqueue(false)
        }, waitMs)
      } else if (slot.flushing) {
        const pendingSnapshot = this.formatSlot(slot)
        if (pendingSnapshot && pendingSnapshot !== slot.lastRendered) {
          slot.pending = {
            token: cfg.token,
            chatId: cfg.chatId,
            snapshot: pendingSnapshot,
            replyMarkup:
              isTerminal && anyDone && !anyFailed && (slot.sayText || slot.screenText) && !slot.deepText && !slot.errorText
                ? { inline_keyboard: [[{ text: t('📖 Подробнее'), callback_data: 'deep' }]] }
                : { inline_keyboard: [[{ text: t('⏹ Отменить'), callback_data: 'cancel' }]] },
            isTerminal: slot.pending?.isTerminal ?? false
          }
        }
      }
      return
    }

    if (slot.timer) {
      clearTimeout(slot.timer)
      slot.timer = null
    }
    enqueue(flushUrgent)
  }

  private formatSlot(slot: StreamSlot): string {
    const lines: string[] = []
    if (slot.questionText) lines.push(`❓ ${slot.questionText}`)
    const main = slot.screenText || slot.sayText
    if (main) lines.push(main)
    if (slot.pointsText) lines.push(`${t('📌 Тезисы:')}\n${slot.pointsText}`)
    if (slot.deepText) lines.push(`${t('📖 Подробнее:')}\n${slot.deepText}`)
    if (slot.errorText) lines.push(`⚠ ${slot.errorText}`)
    if (slot.activeStatus === 'cancelled' && !main) lines.push(t('⏹ Отменено'))
    return lines.join('\n\n').trim()
  }

  private async drainSlot(slot: StreamSlot): Promise<void> {
    try {
      while (slot.pending) {
        const job = slot.pending
        slot.pending = null
        await this.flushSlot(job.token, job.chatId, slot, job.snapshot, job.replyMarkup, job.isTerminal)
      }
    } finally {
      slot.flushing = false
    }
  }

  private async callWithRetry<T>(
    token: string,
    slot: StreamSlot,
    isTerminal: boolean,
    method: string,
    body: Record<string, unknown>,
    plainFallback?: string
  ): Promise<TgResponse<T> | null> {
    const maxAttempts = isTerminal ? 4 : 2
    let currentBody = body
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const res = await callTg<T>(this.d.fetch, token, method, currentBody)
      if (res.ok) return res
      const desc = res.description ?? ''
      if (method === 'editMessageText' && /message is not modified/i.test(desc)) {
        return { ok: true }
      }
      if (plainFallback !== undefined && currentBody.parse_mode && /parse|entities/i.test(desc)) {
        currentBody = { ...currentBody, text: plainFallback }
        delete currentBody.parse_mode
        const retryPlain = await callTg<T>(this.d.fetch, token, method, currentBody)
        if (retryPlain.ok) return retryPlain
        if (method === 'editMessageText' && /message is not modified/i.test(retryPlain.description ?? '')) return { ok: true }
      }
      const retryAfter = Number(res.parameters?.retry_after ?? 0)
      if (retryAfter > 0 || res.error_code === 429) {
        this.rateLimitUntil = Date.now() + BACKOFF_TTL_MS
      }
      if (retryAfter > 0 && attempt + 1 < maxAttempts) {
        if (!isTerminal && slot.pending) return null
        const waitMs = Math.min(isTerminal ? 35_000 : 15_000, Math.max(500, retryAfter * 1000))
        await new Promise((r) => setTimeout(r, waitMs))
        if (!isTerminal && slot.pending) return null
        continue
      }
      this.d.log('tg_send_error', { method, error: redactToken(desc || 'Telegram API error', token) })
      return res
    }
    return null
  }

  private async flushSlot(
    token: string,
    chatId: string,
    slot: StreamSlot,
    text: string,
    replyMarkup?: { inline_keyboard: { text: string; callback_data: string }[][] },
    isTerminal = false
  ): Promise<void> {
    const chunks = chunkTelegramMessage(text)
    if (!chunks.length) return
    let hadFailure = false
    for (let i = 0; i < chunks.length; i++) {
      if (!isTerminal && slot.pending) return
      const isLast = i === chunks.length - 1
      const markup = isLast ? replyMarkup : undefined
      const markupKey = JSON.stringify(markup ?? null)
      const existingId = slot.messageIds[i]
      if (existingId && slot.sentChunks[i] === chunks[i] && slot.sentMarkups[i] === markupKey) continue
      slot.lastSentAt = Date.now()
      const html = toTelegramHtml(chunks[i])
      const useHtml = html.length <= 4000
      const renderedText = useHtml ? html : chunks[i]
      try {
        if (existingId) {
          const res = await this.callWithRetry(
            token,
            slot,
            isTerminal,
            'editMessageText',
            {
              chat_id: chatId,
              message_id: existingId,
              text: renderedText,
              ...(useHtml ? { parse_mode: 'HTML' } : {}),
              ...(markup ? { reply_markup: markup } : {})
            },
            chunks[i]
          )
          if (res?.ok) {
            slot.sentChunks[i] = chunks[i]
            slot.sentMarkups[i] = markupKey
          } else {
            hadFailure = true
          }
        } else {
          const res = await this.callWithRetry<TgMessage>(
            token,
            slot,
            isTerminal,
            'sendMessage',
            {
              chat_id: chatId,
              text: renderedText,
              ...(useHtml ? { parse_mode: 'HTML' } : {}),
              ...(i === 0 && slot.replyToMessageId ? { reply_to_message_id: slot.replyToMessageId } : {}),
              ...(markup ? { reply_markup: markup } : {})
            },
            chunks[i]
          )
          if (res?.ok && res.result?.message_id) {
            slot.messageIds[i] = res.result.message_id
            slot.sentChunks[i] = chunks[i]
            slot.sentMarkups[i] = markupKey
          } else {
            hadFailure = true
          }
        }
      } catch (e) {
        hadFailure = true
        this.d.log('tg_send_error', { error: redactToken(e instanceof Error ? e.message : String(e), token) })
      }
    }
    slot.lastSentAt = Date.now()
    if (hadFailure) slot.lastRendered = ''
  }

  private startLoop(): void {
    this.pollActive = true
    void this.pollLoop()
  }

  private async pollLoop(): Promise<void> {
    while (this.pollActive) {
      const cfg = this.activeConfig()
      if (!cfg) {
        this.pollActive = false
        return
      }
      this.pollCtrl = new AbortController()
      try {
        const res = await callTg<TgUpdate[]>(
          this.d.fetch,
          cfg.token,
          'getUpdates',
          {
            offset: this.offset,
            timeout: 25,
            allowed_updates: ['message', 'callback_query']
          },
          this.pollCtrl.signal
        )
        if (!res.ok) {
          this.d.log('tg_poll_fail', { description: redactToken(res.description ?? '', cfg.token) })
          const waitSec = Math.min(60, Math.max(2, Number(res.parameters?.retry_after ?? 3)))
          await new Promise((r) => setTimeout(r, waitSec * 1000))
          continue
        }
        for (const u of res.result ?? []) {
          this.offset = Math.max(this.offset, u.update_id + 1)
          await this.handleUpdate(u, cfg.token, cfg.chatId)
        }
      } catch (e) {
        if (!this.pollActive) return
        const msg = redactToken(e instanceof Error ? e.message : String(e), cfg.token)
        if (!/abort/i.test(msg)) this.d.log('tg_poll_err', { msg })
        await new Promise((r) => setTimeout(r, 1500))
      }
    }
  }

  private rememberReply(questionId: string, messageId: number): void {
    let attached = false
    for (const slot of this.slots.values()) {
      if (slot.questionId === questionId) {
        if (!slot.replyToMessageId) slot.replyToMessageId = messageId
        attached = true
      }
    }
    if (attached) return
    this.pendingReplyByQuestion.set(questionId, messageId)
    if (this.pendingReplyByQuestion.size > MAX_PENDING_REPLIES) {
      const oldest = this.pendingReplyByQuestion.keys().next().value
      if (oldest) this.pendingReplyByQuestion.delete(oldest)
    }
  }

  /** Exposed for deterministic unit testing of incoming Telegram updates. */
  async handleUpdate(u: TgUpdate, token: string, expectedChatId: string): Promise<void> {
    if (u.callback_query) {
      const cb = u.callback_query
      const chatId = String(cb.message?.chat.id ?? '')
      if (chatId !== expectedChatId) {
        this.d.log('tg_unauthorized_chat', { chatId })
        return
      }
      await callTg(this.d.fetch, token, 'answerCallbackQuery', { callback_query_id: cb.id }).catch(() => undefined)
      const data = cb.data ?? ''
      if (data === 'cancel') this.d.onCancel()
      else if (data === 'deep') this.d.onExpand()
      else if (data.startsWith('prof:')) {
        const id = data.slice(5)
        this.d.setProfile(id)
        const p = this.d.getProfiles().find((pr) => pr.id === id)
        await this.sendPlain(token, chatId, t('✅ Профиль переключён: {name}', { name: p?.name ?? id }))
      }
      return
    }

    const msg = u.message
    if (!msg) return
    const chatId = String(msg.chat.id)
    if (chatId !== expectedChatId) {
      this.d.log('tg_unauthorized_chat', { chatId })
      return
    }

    const photoId = msg.photo?.at(-1)?.file_id ?? (msg.document?.mime_type?.startsWith('image/') ? msg.document.file_id : undefined)
    if (photoId) {
      const img = await downloadFileBytes(token, photoId, this.d.fetch)
      if (!img) {
        await this.sendPlain(token, chatId, t('⚠ Не удалось загрузить фото из Telegram.'))
        return
      }
      const replyCtx = (msg.reply_to_message?.text || msg.reply_to_message?.caption || '').slice(0, MAX_TG_TEXT_CHARS)
      const baseCaption = (msg.caption?.trim() || t('Объясни то, что на изображении.')).slice(0, MAX_TG_TEXT_CHARS)
      const fullPrompt = replyCtx ? `${baseCaption}\n\n${t('[Контекст предыдущего сообщения: {ctx}]', { ctx: replyCtx })}` : baseCaption
      this.incomingReplyId = msg.message_id
      try {
        const q = await this.d.onAskPhoto(img, fullPrompt)
        if (q) this.rememberReply(q.questionId, msg.message_id)
      } finally {
        this.incomingReplyId = undefined
      }
      return
    }

    const raw = (msg.text?.trim() ?? '').slice(0, MAX_TG_TEXT_CHARS)
    if (!raw) return

    if (raw === '/start') {
      await this.sendStatus(token, chatId, t('✅ Pragma на связи. Пишите вопросы сюда или управляйте сессией кнопками ниже.'))
      return
    }
    if (isBtn(raw, BTN_ANSWER, '/answer')) {
      this.d.onAnswerNow()
      return
    }
    if (isBtn(raw, BTN_VS, '/vs')) {
      this.d.onVoiceScreen()
      return
    }
    if (isBtn(raw, BTN_SCREEN, '/screen')) {
      this.d.onScreenCapture()
      return
    }
    if (isBtn(raw, BTN_PAUSE, '/pause') || isBtn(raw, BTN_RESUME, '/resume')) {
      this.d.onTogglePause()
      const listening = this.d.getSnapshot().listening
      await this.sendPlain(token, chatId, listening ? t('▶ Слушаю дальше.') : t('⏸ На паузе.'))
      return
    }
    if (isBtn(raw, BTN_STOP, '/stop')) {
      this.d.onPanicStop()
      await this.sendPlain(token, chatId, t('⏹ Сессия остановлена.'))
      return
    }
    if (isBtn(raw, BTN_MODEL, '/model')) {
      const next = await this.d.cycleAnswerModel?.()
      await this.sendPlain(
        token,
        chatId,
        next ? t('🔄 Активная модель ответов: {model}', { model: next }) : t('ℹ️ Добавьте ещё провайдер в Настройках для быстрого переключения.')
      )
      return
    }
    if (isBtn(raw, BTN_PROFILE, '/profile')) {
      const profiles = this.d.getProfiles()
      const activeId = this.d.getSettings().activeProfileId
      const rows = profiles.slice(0, 8).map((p) => [{ text: `${p.id === activeId ? '✓ ' : ''}${p.name}`, callback_data: `prof:${p.id}` }])
      await callTg(this.d.fetch, token, 'sendMessage', {
        chat_id: chatId,
        text: t('📂 Выберите профиль / предмет:'),
        reply_markup: { inline_keyboard: rows }
      }).catch(() => undefined)
      return
    }
    if (isBtn(raw, BTN_STATUS, '/status')) {
      await this.sendStatus(token, chatId)
      return
    }

    const replyCtx = (msg.reply_to_message?.text || msg.reply_to_message?.caption || '').slice(0, MAX_TG_TEXT_CHARS)
    const questionText = replyCtx ? `${raw}\n\n${t('[Контекст предыдущего сообщения: {ctx}]', { ctx: replyCtx })}` : raw
    this.incomingReplyId = msg.message_id
    try {
      const q = this.d.onAskText(questionText)
      if (q) this.rememberReply(q.questionId, msg.message_id)
    } finally {
      this.incomingReplyId = undefined
    }
  }

  private async sendPlain(token: string, chatId: string, text: string): Promise<void> {
    await callTg(this.d.fetch, token, 'sendMessage', {
      chat_id: chatId,
      text,
      reply_markup: phoneRemoteKeyboard()
    }).catch(() => undefined)
  }

  private async sendStatus(token: string, chatId: string, prefix?: string): Promise<void> {
    const snap = this.d.getSnapshot()
    const profile = this.d.getProfiles().find((p) => p.id === this.d.getSettings().activeProfileId)
    const msg = [
      prefix,
      t('Состояние: {state}', { state: snap.state }),
      t('Аудио: {audio}', { audio: snap.listening ? t('слушает') : t('пауза') }),
      t('Профиль: {profile}', { profile: profile?.name ?? '—' })
    ]
      .filter(Boolean)
      .join('\n')
    await this.sendPlain(token, chatId, msg)
  }
}
