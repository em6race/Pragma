import { locale, t, tk, tMsg } from '@shared/i18n'
import type {
  AnswerEvent,
  AnswerKind,
  AppSnapshot,
  ChatImage,
  ComponentStatus,
  ModelRole,
  Profile,
  ProviderConfig,
  QuestionEvent,
  QuestionTrigger,
  ScreenTask,
  SessionMode,
  SessionStartOptions,
  Settings,
  Source,
  StatusMsg,
  TranscriptSegment
} from '@shared/types'
import type { BudgetManager } from '../budget/budget'
import { buildPrompt } from '../context/prompt'
import { Bm25Index, extractCodeSlice, extractFunctionBlock, extractProjectSymbols, retrieveKnowledge, type Chunk } from '../context/retrieval'
import type { ProviderAdapter } from '../providers/adapter'
import { appError, ProviderError, toAppError } from '../providers/errors'
import { runStream } from '../providers/runner'
import type { Db } from '../storage/db'
import { AnswerBoard } from './board'
import { DEFAULT_COORDINATOR, QuestionCoordinator, type Decision, type Joins } from './coordinator'
import { classify, isFunctionWalkRequest, isNextCodePartRequest, isWholeCodeRequest } from './detector'
import type { SpeechWait } from './settle'

export interface ResolvedTarget {
  cfg: ProviderConfig
  model: string
  adapter: ProviderAdapter
  isLocal: boolean
}

export interface SessionDeps {
  settings(): Settings
  db: Db
  profile(): Profile
  resolve(role: ModelRole): ResolvedTarget | null
  fallback(role: ModelRole, excludeProviderId: string, excludeModels?: Set<string>, preferSameProvider?: boolean): ResolvedTarget | null
  budget: BudgetManager
  newId(): string
  now(): number
  emit(): void
  log(kind: string, data: unknown): void
  outcome?(providerId: string, model: string, ok: boolean): void
  /** Lets the phrase being spoken right now reach a pause and be transcribed; the wait is bounded. */
  settleSpeech?(sources: Source[]): SpeechWait
  /** Optional screen + OCR context hook when screenAwareDefense is enabled or mentor references a line/screen. */
  captureAutoScreen?(): Promise<{ image: ChatImage | null; ocrText: string | null } | null>
  /** Ensures the overlay window is visible when a line/screen-referenced answer starts. */
  showOverlay?(): void
  /** Appends structured Q&A diagnostics for post-session prompt quality review. */
  logQa?(entry: Record<string, unknown>): void
}

interface Inflight {
  ctrl: AbortController
  questionId: string
  revision: number
  kind: AnswerKind
  /** Without a single character by this time the stream counts as stuck. */
  stuckAt: number
  /** I free the budget slot now: abort() settles asynchronously, and a replacement request starts in the same tick. */
  release: () => void
}

// Long enough to read a short answer out loud; a new question heard sooner waits for the answer key.
const READ_HOLD_MS = 20_000
// Faster than the 30 s of a provider timeout, yet longer than a working model takes; a local one may have to be loaded first.
const STUCK_MS = 10_000
const STUCK_LOCAL_MS = 20_000
// With auto-answer each phrase that joins a question starts its answer over; after a few the rest waits for that answer.
const MAX_REVISIONS = 4
// A phrase lasts 20 s at most; past this its final has been lost.
const PHRASE_LIMIT_MS = 35_000

export function msgStatus(state: ComponentStatus['state'], k: string, v?: Record<string, string | number>): ComponentStatus {
  return { state, label: tMsg(k, v), msg: { k, v } }
}

const off = (): ComponentStatus => msgStatus('off', tk('выкл.'))

export function emptySnapshot(): AppSnapshot {
  return {
    sessionId: null,
    state: 'idle',
    listening: false,
    activeQuestion: null,
    candidates: [],
    waiting: [],
    answers: {},
    recentQuestions: [],
    partial: {},
    segments: [],
    status: {
      mic: off(),
      system: off(),
      asr: off(),
      llm: off(),
      vision: off(),
      overlay: off(),
      protection: off(),
      network: { state: 'ok', label: t('онлайн') }
    },
    cost: { usd: 0, unknownPriced: 0, requests: 0 },
    budgetBlocked: null,
    levels: { user: 0, remote: 0 },
    answerPending: false,
    notice: null
  }
}

export class SessionManager {
  readonly snap: AppSnapshot = emptySnapshot()
  private coord: QuestionCoordinator | null = null
  private board = new AnswerBoard()
  private inflight = new Map<string, Inflight>()
  private cooledDown = new Map<string, number>()
  private nextWalkTarget: { docId: string; startLine: number } | null = null
  private sessionMode: SessionMode = 'practice'
  private finals: TranscriptSegment[] = []
  private allChunks: Chunk[] = []
  private index: Bm25Index | null = null
  private startedAt = 0
  private persist = true
  private answerUserSource = false
  /** The answer-now press that is waiting for its phrase; a later action of the user replaces it. */
  private press: SpeechWait | null = null
  private requestedId: string | null = null
  private answeredAt = 0
  private pausedAt = 0
  private said: string | null = null
  private warning: StatusMsg | null = null
  private warningText: string | null = null
  private auto = false
  private heldTimer: ReturnType<typeof setTimeout> | undefined
  /** Phrases being spoken now, known from their partials. */
  private phrases: Partial<Record<Source, { id: string; startMs: number; text: string }>> = {}

  private stopListeners: (() => void)[] = []

  constructor(private d: SessionDeps) {}

  /** stop() is the only way a session ends (panic and start() go through it), so leftovers of a session are released from here. */
  onStop(cb: () => void): void {
    this.stopListeners.push(cb)
  }

  get active(): boolean {
    return this.snap.sessionId !== null
  }

  get mode(): SessionMode {
    return this.sessionMode
  }

  sessionClockMs(): number {
    return this.startedAt ? this.d.now() - this.startedAt : 0
  }

  start(opts: SessionStartOptions): string {
    if (this.snap.sessionId) this.stop()
    const id = this.d.newId()
    const s = this.d.settings()
    this.persist = s.history && s.consent.history
    this.startedAt = this.d.now()
    this.sessionMode = opts.mode
    this.answerUserSource = opts.mode === 'practice' || opts.mode === 'tasks'
    this.phrases = {}
    this.coord = new QuestionCoordinator(id, { ...DEFAULT_COORDINATOR, answerUserSource: this.answerUserSource }, this.d.newId)
    this.board.setActive(null)
    this.finals = []
    this.reloadKnowledge()
    this.d.budget.resetSession()
    if (this.persist) {
      const title = `${new Date(this.startedAt).toLocaleString(locale())} · ${this.d.profile().name}`
      this.d.db.startSession(id, this.d.profile().id, opts.mode, title)
    }
    Object.assign(this.snap, {
      sessionId: id,
      state: 'listening',
      listening: opts.mode !== 'tasks',
      activeQuestion: null,
      candidates: [],
      waiting: [],
      answers: {},
      recentQuestions: [],
      partial: {},
      segments: [],
      budgetBlocked: null,
      notice: null
    })
    this.syncCost()
    this.d.emit()
    return id
  }

  /** Continue a prior session: start fresh, then preload its transcript so the conversation keeps its context. */
  continuePrevious(prior: TranscriptSegment[], mode: SessionMode): string {
    const id = this.start({ mode })
    const recent = prior.slice(-300)
    if (recent.length) {
      // The old timestamps are on the old session's clock; I rebase them to just-before-now so they fall in the context window.
      const shift = -1000 - recent[recent.length - 1].endMs
      this.finals = recent.map((f) => ({ ...f, sessionId: id, startMs: f.startMs + shift, endMs: f.endMs + shift }))
      this.snap.segments = this.finals.slice(-40)
    }
    this.snap.notice = t('Продолжена прошлая сессия — контекст восстановлен.')
    this.d.emit()
    return id
  }

  stop(): void {
    if (!this.snap.sessionId) return
    this.cancelPress()
    this.cancelAll()
    if (this.persist) this.d.db.endSession(this.snap.sessionId)
    Object.assign(this.snap, { sessionId: null, state: 'stopped', listening: false, partial: {}, candidates: [], waiting: [], walkProgress: null })
    // Capture statuses come from the renderer only while it captures; after stop nothing else would reset them, so I do it here.
    this.snap.status.mic = off()
    this.snap.status.system = off()
    this.snap.levels = { user: 0, remote: 0 }
    this.coord = null
    this.startedAt = 0
    this.syncHeld()
    for (const cb of this.stopListeners) cb()
    this.d.emit()
  }

  pause(): void {
    if (!this.active) return
    this.cancelPress()
    if (this.snap.listening) this.pausedAt = this.d.now()
    this.snap.listening = false
    this.snap.state = 'paused'
    this.snap.partial = {}
    this.phrases = {}
    this.syncHeld()
    this.d.emit()
  }

  resume(): void {
    if (!this.active) return
    // The reading time stands still on pause, so a waiting question does not jump in the moment the user is back.
    if (!this.snap.listening) this.answeredAt += this.d.now() - Math.max(this.pausedAt, this.answeredAt)
    this.snap.listening = true
    this.snap.state = this.snap.activeQuestion ? 'answer_ready' : 'listening'
    this.syncHeld()
    this.d.emit()
  }

  settingsChanged(): void {
    const { autoAnswer } = this.d.settings()
    // What was held until the key was pressed gets its reading time from here, not from an answer given long ago.
    if (autoAnswer && !this.auto) this.answeredAt = this.d.now()
    this.auto = autoAnswer
    this.syncHeld()
  }

  /** Emergency stop: I end every stream and request now. */
  panic(): void {
    this.cancelAll()
    this.stop()
  }

  reloadKnowledge(): void {
    const p = this.d.profile()
    const chunks = this.d.db.chunksForProfile(p.id)
    this.allChunks = chunks
    this.index = chunks.length ? new Bm25Index(chunks) : null
  }

  /** After a language switch: statuses that were built from a key get their text again. */
  retranslateStatuses(): void {
    for (const st of Object.values(this.snap.status)) if (st.msg) st.label = tMsg(st.msg.k, st.msg.v)
    this.showNotice(this.ordinaryNotice())
    this.d.emit()
  }

  setStatus(key: keyof AppSnapshot['status'], st: ComponentStatus): void {
    this.snap.status[key] = st
    this.d.emit()
  }

  setLevel(source: Source, rms: number): void {
    this.snap.levels[source] = rms
  }

  notice(text: string | null): void {
    this.showNotice(text)
    this.d.emit()
  }

  /** Stays on screen, after whatever ordinary notices come and go, until it is taken back. */
  warn(msg: StatusMsg | null): void {
    const ordinary = this.ordinaryNotice()
    this.warning = msg
    this.showNotice(ordinary)
    this.d.emit()
  }

  private ordinaryNotice(): string | null {
    const cur = this.snap.notice
    return this.warningText && cur?.endsWith(this.warningText) ? cur.slice(0, -this.warningText.length).trimEnd() || null : cur
  }

  private showNotice(ordinary: string | null): void {
    this.warningText = this.warning && tMsg(this.warning.k, this.warning.v)
    this.snap.notice = [ordinary, this.warningText].filter(Boolean).join(' ') || null
  }

  onSegment(seg: TranscriptSegment): void {
    if (!this.coord || !this.snap.listening || seg.sessionId !== this.snap.sessionId) return
    if (!seg.isFinal) {
      // In a call my own speech is not answered, so I don't surface its partial as the overlay's live question.
      if (seg.source === 'user' && !this.answerUserSource) return
      this.snap.partial = { ...this.snap.partial, [seg.source]: seg.text }
      // A clipped partial starts later than its phrase.
      const known = this.phrases[seg.source]
      this.phrases[seg.source] = { id: seg.segmentId, startMs: known?.id === seg.segmentId ? known.startMs : seg.startMs, text: seg.text }
      this.syncHeld()
      if (this.snap.state === 'listening' || this.snap.state === 'answer_ready') this.snap.state = 'partial_transcript'
      this.d.emit()
      return
    }
    this.snap.partial = { ...this.snap.partial, [seg.source]: undefined }
    delete this.phrases[seg.source]
    if (!seg.text.trim()) {
      this.syncHeld()
      this.d.emit()
      return
    }
    this.finals.push(seg)
    const cutoff = seg.endMs - 30 * 60_000
    while (this.finals.length && this.finals[0].endMs < cutoff) this.finals.shift()
    this.snap.segments = this.finals.slice(-40)
    if (this.persist) this.d.db.addSegment(seg)
    this.handle(this.coord.onUtterance({ source: seg.source, text: seg.text, startMs: seg.startMs, endMs: seg.endMs }, this.reading(), this.joins()), 'auto')
  }

  /** Without auto-answer only the user switches questions; with it, a fresh answer gets time to be read first. */
  private reading(): boolean {
    const shown = this.board.answers.say ?? this.board.answers.screen
    if (!this.d.settings().autoAnswer) return !!shown && (!!shown.text || shown.status === 'streaming')
    // Those that wait already come first, so a new one does not drop them by opening at once.
    if (this.coord?.waiting) return true
    return !!shown?.text && shown.status === 'done' && this.d.now() - this.answeredAt < READ_HOLD_MS
  }

  /** An answer the user has asked for is not started over by every phrase that follows, and one that failed by none at all. */
  private joins(): Joins {
    const shown = this.board.answers.say ?? this.board.answers.screen
    if (!shown) return 'any'
    if (shown.status === 'error' || shown.status === 'blocked') return 'none'
    return this.d.settings().autoAnswer && (this.coord?.active?.revision ?? 0) < MAX_REVISIONS ? 'any' : 'tail'
  }

  /** I set the timer anew after anything that may change whether, when and which waiting question gets answered by itself. */
  private syncHeld(): void {
    clearTimeout(this.heldTimer)
    const waiting = this.coord?.waiting
    if (!waiting || !this.snap.listening || this.press || !this.d.settings().autoAnswer) return
    const shown = this.board.answers.say ?? this.board.answers.screen
    if (shown?.status === 'streaming' || [...this.inflight.values()].some((f) => f.kind !== 'points')) return
    const now = this.d.now()
    let at = shown ? this.answeredAt + READ_HOLD_MS : now
    for (const [source, p] of Object.entries(this.phrases) as [Source, { startMs: number; text: string }][]) {
      if (this.coord!.mayContinueWaiting(source, p.startMs, p.text)) at = Math.max(at, this.startedAt + p.startMs + PHRASE_LIMIT_MS)
    }
    this.heldTimer = setTimeout(() => this.answerWaiting(), Math.max(0, at - now))
  }

  private answerWaiting(): void {
    const waiting = this.coord?.waiting
    if (waiting && this.d.settings().autoAnswer) this.handle(this.coord!.confirmCandidate(waiting.questionId, 'auto'), 'auto')
  }

  answerNow(kind: AnswerKind = 'say', trigger: 'manual' | 'hotkey' = 'manual'): void {
    if (!this.coord) return
    if (kind === 'deep' && this.coord.active) {
      this.generate(this.coord.active, ['deep'])
      return
    }
    // While paused nothing is captured, so there is no phrase to wait for.
    if (!this.d.settleSpeech || !this.snap.listening) {
      this.answerHeard(trigger)
      return
    }
    if (this.press) {
      this.press.hurry()
      return
    }
    const before = this.activeKey()
    // The transcript on screen is ahead of the coordinator, which only gets finished phrases.
    const press = this.d.settleSpeech(this.answerUserSource ? ['remote', 'user'] : ['remote'])
    this.setPress(press)
    const proceed = (cut: boolean) => {
      if (this.press !== press) return
      this.setPress(null)
      this.answerHeard(trigger, before, cut)
    }
    press.done.then(proceed, () => proceed(false))
  }

  private setPress(press: SpeechWait | null): void {
    this.press = press
    this.snap.answerPending = press !== null
    this.syncHeld()
    this.d.emit()
  }

  /** A later action of the user replaces the press that still waits. */
  private cancelPress(): void {
    if (!this.press) return
    this.press.cancel()
    this.setPress(null)
  }

  private answerHeard(trigger: 'manual' | 'hotkey', before = this.activeKey(), cut = false): void {
    if (!this.coord) return
    const dec = this.coord.manual(trigger)
    this.coord.phraseCut(cut)
    const say = this.board.answers.say?.status
    // Auto-answer may have taken the very phrase this press waited for.
    if (dec.type === 'reanswer' && before !== this.activeKey() && (say === 'streaming' || say === 'done')) {
      this.requestedId = dec.question.questionId
      return
    }
    this.handle(dec, 'manual')
  }

  private activeKey(): string | null {
    const a = this.coord?.active
    return a ? `${a.questionId}#${a.revision}` : null
  }

  askTyped(text: string, trigger: QuestionTrigger = 'typed'): QuestionEvent | null {
    this.cancelPress()
    if (!this.coord) this.start({ mode: 'practice' })
    const dec = this.coord!.manual(trigger, text)
    this.handle(dec, 'manual')
    return dec.type === 'new' || dec.type === 'revise' || dec.type === 'reanswer' ? dec.question : null
  }

  confirmCandidate(id: string): void {
    this.cancelPress()
    if (this.coord) this.handle(this.coord.confirmCandidate(id), 'manual')
  }

  dismissCandidate(id: string): void {
    this.coord?.dismissCandidate(id)
    this.syncQuestions()
    this.d.emit()
  }

  editQuestion(text: string): void {
    this.cancelPress()
    if (this.coord) this.handle(this.coord.edit(text), 'manual')
  }

  nextQuestion(): void {
    if (!this.coord) return
    this.cancelPress()
    this.cancelAll()
    this.coord.clear()
    this.board.setActive(null)
    this.snap.walkProgress = null
    this.snap.state = 'listening'
    this.syncQuestions()
    this.d.emit()
  }

  /** Advance chunked whole-code walkthrough to the next sequential slice of lines. */
  nextCodeWalkPart(): void {
    const cur = this.snap.walkProgress
    const cap = cur?.stopLine ?? cur?.totalLines ?? 0
    if (!this.coord || !cur || cur.endLine >= cap) return
    this.cancelPress()
    const nextStart = cur.endLine + 1
    const nextEnd = Math.min(cap, nextStart + 39)
    this.nextWalkTarget = { docId: cur.docId, startLine: nextStart }
    const dec = this.coord.manual('manual', `${cur.docName} L${nextStart}–${nextEnd}`)
    if (dec.type !== 'new' && dec.type !== 'revise') return
    this.applyQuestion(dec.question)
    this.syncQuestions()
    this.generate(dec.question, ['say'])
    this.d.emit()
  }

  approveBudget(): void {
    this.d.budget.approveOverride()
    this.snap.budgetBlocked = null
    this.d.emit()
  }

  async screen(
    image: ChatImage | null,
    ocrText: string | null,
    task: ScreenTask,
    withCode: boolean,
    codeLang: string,
    questionText?: string,
    trigger: QuestionTrigger = 'manual'
  ): Promise<QuestionEvent | null> {
    this.cancelPress()
    if (!this.coord) this.start({ mode: 'practice' })
    const labels: Record<ScreenTask, string> = {
      solve: t('Решить тест / задачу'),
      explain: t('Объясни условие'),
      approach: t('Предложи подход'),
      review: t('Разбери код'),
      line_breakdown: t('Поясни по строкам'),
      theory: t('Теория из лекций')
    }
    const promptText = questionText?.trim() || t('[Экран] {v}', { v: labels[task] })
    const decision = this.coord!.manual(trigger, promptText)
    if (decision.type !== 'new') return null
    this.applyQuestion(decision.question)
    this.syncQuestions()
    this.generate(decision.question, ['screen'], { image, ocrText, task, withCode, codeLang })
    this.d.emit()
    return decision.question
  }

  /** Capture live spoken question + screenshot context (for Voice+Screen or Telegram). */
  answerWithScreen(
    image: ChatImage | null,
    ocrText: string | null,
    questionText?: string,
    trigger: QuestionTrigger = 'voice_screen'
  ): QuestionEvent | null {
    this.cancelPress()
    if (!this.coord) this.start({ mode: 'practice' })
    const heard =
      questionText?.trim() ||
      this.coord!.active?.text ||
      this.finals.filter((f) => f.source === 'remote').at(-1)?.text ||
      this.finals.at(-1)?.text ||
      t('[Экран] {v}', { v: t('Разбери код') })
    const decision = this.coord!.manual(trigger, heard)
    if (decision.type !== 'new') return null
    this.applyQuestion(decision.question)
    this.syncQuestions()
    this.generate(decision.question, ['screen'], { image, ocrText, task: 'review', withCode: true, codeLang: '' })
    this.d.emit()
    return decision.question
  }

  private handle(dec: Decision, via: 'auto' | 'manual'): void {
    const s = this.d.settings()
    switch (dec.type) {
      case 'new':
      case 'revise': {
        this.applyQuestion(dec.question)
        if (via === 'manual') this.requestedId = dec.question.questionId
        // A question the user asked to answer is answered once more when the tail of its phrase arrives, even with auto-answer off.
        const tail = dec.type === 'revise' && !!dec.tail && dec.question.questionId === this.requestedId
        if (tail) this.requestedId = null
        const auto = via === 'manual' || s.autoAnswer || tail
        const walkReq =
          isWholeCodeRequest(dec.question.text) ||
          isFunctionWalkRequest(dec.question.text) ||
          (!!this.snap.walkProgress &&
            this.snap.walkProgress.endLine < (this.snap.walkProgress.stopLine ?? this.snap.walkProgress.totalLines) &&
            isNextCodePartRequest(dec.question.text))
        if (auto) this.generate(dec.question, walkReq ? ['say'] : ['say', 'points'])
        else this.snap.state = 'question_confirmed'
        break
      }
      case 'reanswer': {
        this.requestedId = dec.question.questionId
        const walkReq =
          isWholeCodeRequest(dec.question.text) ||
          isFunctionWalkRequest(dec.question.text) ||
          (!!this.snap.walkProgress &&
            this.snap.walkProgress.endLine < (this.snap.walkProgress.stopLine ?? this.snap.walkProgress.totalLines) &&
            isNextCodePartRequest(dec.question.text))
        this.generate(dec.question, walkReq ? ['say'] : ['say', 'points'])
        break
      }
      case 'expand':
        this.generate(dec.question, ['deep'])
        break
      case 'candidate':
        if (!dec.candidate.held) this.snap.state = 'question_candidate'
        else if (this.snap.state === 'partial_transcript') this.snap.state = 'answer_ready'
        break
      case 'duplicate':
        this.d.log('duplicate_suppressed', { of: dec.of })
        break
      case 'ignore':
        if (via === 'manual') this.ownNotice(dec.reason === 'nothing_to_answer' ? t('Пока нечего отвечать — вопрос не распознан') : null)
        if (this.snap.state === 'partial_transcript') this.snap.state = this.snap.activeQuestion ? 'answer_ready' : 'listening'
        break
    }
    this.syncQuestions()
    this.d.emit()
  }

  /** A notice of somebody else's is neither replaced nor cleared: mine goes before it and leaves alone. */
  private ownNotice(text: string | null): void {
    const cur = this.ordinaryNotice()
    const others = this.said && cur?.startsWith(this.said) ? cur.slice(this.said.length).trimStart() : cur
    this.said = text
    this.showNotice([text, others].filter(Boolean).join(' ') || null)
  }

  private applyQuestion(q: QuestionEvent): void {
    this.drop((f) => f.questionId !== q.questionId || f.revision !== q.revision)
    this.board.setActive(q.questionId, q.revision)
    if (q.supersedes) this.snap.state = 'superseded'
    if (this.persist) this.d.db.upsertQuestion(q)
  }

  private syncQuestions(): void {
    const c = this.coord
    const a = c?.active ?? null
    this.snap.activeQuestion = a ? { questionId: a.questionId, revision: a.revision, text: a.text, source: a.source, kind: a.kind, trigger: a.trigger } : null
    this.snap.candidates = c?.candidates ?? []
    this.snap.waiting = c?.waitingIds ?? []
    this.snap.recentQuestions = (c?.questions ?? [])
      .filter((q) => q.questionId !== a?.questionId)
      .slice(-6)
      .reverse()
      .map((q) => ({ questionId: q.questionId, text: q.text }))
    this.snap.answers = this.board.answers
    this.syncHeld()
  }

  private syncCost(): void {
    this.snap.cost = this.d.budget.snapshot()
  }

  private cancelAll(): void {
    this.drop(() => true)
  }

  private drop(which: (f: Inflight) => boolean): void {
    for (const [id, f] of this.inflight) {
      if (!which(f)) continue
      f.ctrl.abort()
      f.release()
      this.inflight.delete(id)
    }
  }

  /** Say-it first; I start points once say has its first token and reuse exact retrieved knowledge so both stay consistent. */
  private generate(
    q: QuestionEvent,
    kinds: AnswerKind[],
    screen?: { image: ChatImage | null; ocrText: string | null; task: ScreenTask; withCode: boolean; codeLang: string }
  ): void {
    const [first, ...rest] = kinds
    // Pressed again while it is being written: a second request would only take the slot and the text from the first.
    if (this.board.answers[first]?.status === 'streaming' && !this.stuck(first)) return
    // What is left of the previous answer must not take a slot from the new one.
    this.drop((f) => kinds.includes(f.kind))
    this.snap.state = 'generating'
    void this.request(q, first, screen, (resolved, sharedKnowledge) => {
      for (const k of rest) void this.request(q, k, resolved, undefined, sharedKnowledge)
    })
  }

  private stuck(kind: AnswerKind): boolean {
    const now = this.d.now()
    return !this.board.answers[kind]?.text && [...this.inflight.values()].some((f) => f.kind === kind && now >= f.stuckAt)
  }

  private notifySwitch(from: ResolvedTarget, to: ResolvedTarget, message: string): void {
    this.notice(
      to.cfg.id === from.cfg.id
        ? t('{label}: {message}. Переключено на модель {model2} (вместо {model}).', {
            label: from.cfg.label,
            message,
            model2: to.model,
            model: from.model
          })
        : t('{label} ({model}): {message}. Переключено на {label2} ({model2}) — вы разрешили его как запасной.', {
            label: from.cfg.label,
            model: from.model,
            message,
            label2: to.cfg.label,
            model2: to.model
          })
    )
  }

  private async request(
    q: QuestionEvent,
    kind: AnswerKind,
    screen?: { image: ChatImage | null; ocrText: string | null; task: ScreenTask; withCode: boolean; codeLang: string },
    onFirstToken?: (resolvedScreen?: { image: ChatImage | null; ocrText: string | null; task: ScreenTask; withCode: boolean; codeLang: string }, sharedKnowledge?: Chunk[]) => void,
    sharedKnowledge?: Chunk[]
  ): Promise<void> {
    const role: ModelRole = kind === 'deep' ? 'deep_answer' : kind === 'screen' && screen?.image ? 'vision' : 'quick_answer'
    const initial = this.d.resolve(role) ?? (role === 'deep_answer' ? this.d.resolve('quick_answer') : null)
    const answerId = this.d.newId()
    const base: AnswerEvent = {
      sessionId: q.sessionId,
      questionId: q.questionId,
      revision: q.revision,
      answerId,
      kind,
      provider: initial?.cfg.id ?? '',
      model: initial?.model ?? '',
      promptPreset: '',
      text: '',
      status: 'streaming',
      firstTokenMs: null,
      latencyMs: null,
      usage: null,
      usageCostUsd: null,
      error: null
    }
    this.board.claim(kind, answerId)
    const publish = (ev: AnswerEvent) => {
      if (this.board.apply(ev)) {
        this.snap.answers = this.board.answers
        this.d.emit()
      }
    }

    if (!initial) {
      this.finish(
        {
          ...base,
          status: 'error',
          error: appError(
            'unsupported',
            role === 'vision' ? t('Модель для изображений не выбрана') : t('Не выбрана модель для ответов — откройте «Провайдеры»')
          )
        },
        publish
      )
      onFirstToken?.()
      return
    }

    const profile = this.d.profile()
    const s = this.d.settings()
    if (!initial.isLocal && s.offline) {
      this.finish({ ...base, status: 'blocked', error: appError('offline_blocked', t('Офлайн-режим: эта модель работает в облаке')) }, publish)
      onFirstToken?.()
      return
    }
    if (!initial.isLocal && !s.consent.cloud) {
      // The heading of 'unsupported' would blame the model.
      const error = { ...appError('unsupported', t('включите её в «Приватность» или выберите локальную модель')), message: t('Отправка в облако не разрешена') }
      this.finish({ ...base, status: 'blocked', error }, publish)
      onFirstToken?.()
      return
    }
    let resolvedScreen = screen
    const isScreenRef = q.kind === 'screen_reference' || classify(q.text).kind === 'screen_reference'
    const needsAutoScreen = q.trigger === 'telegram' ? isScreenRef : s.screenAwareDefense || isScreenRef
    if (!resolvedScreen && needsAutoScreen && this.d.captureAutoScreen && kind === 'say') {
      try {
        const autoScreen = await this.d.captureAutoScreen()
        if (!this.board.isActive(q.questionId, q.revision)) return
        if (autoScreen && (autoScreen.image || autoScreen.ocrText)) {
          resolvedScreen = { task: 'review', withCode: true, codeLang: '', image: autoScreen.image, ocrText: autoScreen.ocrText }
          if (isScreenRef && s.outputMode !== 'telegram') this.d.showOverlay?.()
        }
      } catch {
        // Screen auto-capture failure must not block the spoken/text answer path
      }
    }
    const windowStart = q.endMs - s.contextWindowMin * 60_000
    const recentTranscript = this.finals.filter((f) => f.endMs >= windowStart && f.endMs <= q.endMs + 1000)
    const explicitWalk = kind === 'say' ? this.nextWalkTarget : null
    if (explicitWalk) this.nextWalkTarget = null
    const walkCont = Boolean(
      !explicitWalk &&
        this.snap.walkProgress &&
        this.snap.walkProgress.endLine < (this.snap.walkProgress.stopLine ?? this.snap.walkProgress.totalLines) &&
        isNextCodePartRequest(q.text)
    )
    const wholeReq = isWholeCodeRequest(q.text) || walkCont || Boolean(explicitWalk)
    const fnReq = !wholeReq && isFunctionWalkRequest(q.text)
    const contextHint = [resolvedScreen?.ocrText ?? '', ...recentTranscript.slice(-4).map((t) => t.text)].join(' ').trim()
    let knowledge: Chunk[] = []
    let codeWalk: {
      docName: string
      startLine: number
      endLine: number
      totalLines: number
      stopLine?: number
      blockTitle?: string
      blockIndex?: number
      totalBlocks?: number
      blockStartLine?: number
      blockEndLine?: number
      startsBlock?: boolean
    } | null = null
    if ((wholeReq || fnReq) && this.index) {
      const startAt = explicitWalk?.startLine ?? (walkCont ? this.snap.walkProgress!.endLine + 1 : 1)
      const docId = explicitWalk?.docId ?? (walkCont ? this.snap.walkProgress!.docId : undefined)
      const prevStop = walkCont ? this.snap.walkProgress?.stopLine : undefined
      const slice = wholeReq
        ? extractCodeSlice(this.index, this.allChunks, q.text, contextHint, startAt, 28, docId)
        : extractFunctionBlock(this.allChunks, q.text, contextHint, 1, 28)
      if (slice) {
        const stopLine = prevStop ?? slice.stopLine
        knowledge = [slice.chunk]
        codeWalk = {
          docName: slice.docName,
          startLine: slice.startLine,
          endLine: slice.endLine,
          totalLines: slice.totalLines,
          stopLine,
          blockTitle: slice.blockTitle,
          blockIndex: slice.blockIndex,
          totalBlocks: slice.totalBlocks,
          blockStartLine: slice.blockStartLine,
          blockEndLine: slice.blockEndLine,
          startsBlock: slice.startsBlock
        }
        if (kind === 'say') {
          this.snap.walkProgress = { docId: slice.docId, ...codeWalk }
          this.d.emit()
        }
      } else {
        knowledge = retrieveKnowledge(this.index, this.allChunks, q.text, 14, wholeReq, contextHint)
        if (kind === 'say') this.snap.walkProgress = null
      }
    } else if (sharedKnowledge?.length && !fnReq && !wholeReq) {
      knowledge = sharedKnowledge
      if (kind === 'say' && this.snap.walkProgress) {
        this.snap.walkProgress = null
        this.d.emit()
      }
    } else {
      knowledge = this.index ? retrieveKnowledge(this.index, this.allChunks, q.text, 14, false, contextHint) : []
      if (kind === 'say' && this.snap.walkProgress) {
        this.snap.walkProgress = null
        this.d.emit()
      }
    }
    const projectSymbols = this.allChunks.length ? extractProjectSymbols(this.allChunks) : []
    const wholeCode = Boolean(codeWalk || wholeReq)
    const hasCodeKnowledge = knowledge.some((c) => c.kind === 'code')
    const defenseThink =
      kind === 'say' &&
      (hasCodeKnowledge || ['defense_code', 'defense_theory', 'mentorship', 'os_lab', 'security_lab', 'coding'].includes(profile.preset))
        ? ('low' as const)
        : undefined
    const buildSlicePrompt = (sliceKnowledge: Chunk[], walkMeta: typeof codeWalk, withScreen: boolean) =>
      buildPrompt({
        question: q.text,
        kind,
        profile,
        answerLang: s.answerLang,
        speechLang: s.asr.language,
        uiLang: s.uiLang,
        bilingualUaHint: s.bilingualUaHint,
        transcript: recentTranscript,
        earlierQuestions: (this.coord?.questions ?? [])
          .filter((h) => h.questionId !== q.questionId)
          .slice(-8)
          .map((h) => h.text),
        knowledge: sliceKnowledge,
        projectSymbols,
        wholeCode,
        sessionMode: this.sessionMode,
        codeWalk: walkMeta,
        screen:
          withScreen && resolvedScreen
            ? {
                task: resolvedScreen.task,
                withCode: resolvedScreen.withCode,
                codeLang: resolvedScreen.codeLang,
                ocrText: resolvedScreen.ocrText ?? undefined,
                image: resolvedScreen.image ?? undefined
              }
            : undefined
      })
    let prompt = buildSlicePrompt(knowledge, codeWalk, true)
    base.promptPreset = prompt.preset

    const nowMs = this.d.now()
    for (const [k, until] of this.cooledDown) {
      if (until <= nowMs) this.cooledDown.delete(k)
    }
    const tried = new Set<string>(this.cooledDown.keys())
    let target: ResolvedTarget = initial
    if (tried.has(`${initial.cfg.id}/${initial.model}`)) {
      const pre = this.d.fallback(role, initial.cfg.id, tried, true)
      const now = this.d.settings()
      if (pre && (pre.isLocal || (now.consent.cloud && !now.offline))) {
        target = pre
      }
    }
    let switches = 0
    let midRetries = 0
    let prefixText = ''
    let totalFirstTokenMs: number | null = null
    let totalLatencyMs = 0
    let totalCostUsd: number | null = null

    const extractWalkResume = (raw: string, sliceStart: number): { cleanPrefix: string; nextLine: number } => {
      const matches = [...raw.matchAll(/^[ \t]*[-*•]?\s*\[(\d+)\](?:\s|$)/gm)]
      if (matches.length >= 2) {
        const prevComplete = Number(matches[matches.length - 2][1])
        const lastIdx = matches[matches.length - 1].index ?? 0
        return {
          cleanPrefix: raw.slice(0, lastIdx).trimEnd(),
          nextLine: Number.isFinite(prevComplete) ? Math.max(sliceStart, prevComplete + 1) : sliceStart
        }
      }
      return { cleanPrefix: '', nextLine: sliceStart }
    }

    const prepareWalkFromLine = (fromLine: number, preservePrefix: string, isBoundaryContinuation: boolean): boolean => {
      if (!codeWalk || !this.index) return false
      const nextSlice = extractCodeSlice(this.index, this.allChunks, q.text, contextHint, fromLine, 28, this.snap.walkProgress?.docId)
      if (!nextSlice || nextSlice.startLine > (codeWalk.stopLine ?? codeWalk.totalLines)) return false
      const sep = preservePrefix.trimEnd() ? (isBoundaryContinuation && nextSlice.startsBlock ? '\n\n---\n\n' : '\n') : ''
      prefixText = preservePrefix.trimEnd() + sep
      publish({ ...base, provider: target.cfg.id, model: target.model, text: prefixText, firstTokenMs: totalFirstTokenMs })
      const stopLine = codeWalk.stopLine ?? nextSlice.stopLine
      const startsMidBlock = isBoundaryContinuation ? nextSlice.startsBlock : nextSlice.startLine === codeWalk.blockStartLine
      codeWalk = {
        docName: nextSlice.docName,
        startLine: nextSlice.startLine,
        endLine: nextSlice.endLine,
        totalLines: nextSlice.totalLines,
        stopLine,
        blockTitle: nextSlice.blockTitle,
        blockIndex: nextSlice.blockIndex,
        totalBlocks: nextSlice.totalBlocks,
        blockStartLine: nextSlice.blockStartLine,
        blockEndLine: nextSlice.blockEndLine,
        startsBlock: startsMidBlock
      }
      this.snap.walkProgress = { docId: nextSlice.docId, ...codeWalk }
      this.d.emit()
      prompt = buildSlicePrompt([nextSlice.chunk], codeWalk, false)
      return true
    }

    while (true) {
      tried.add(`${target.cfg.id}/${target.model}`)
      const gate = this.d.budget.canStart(target.isLocal)
      if (!gate.ok) {
        const money = gate.reason !== 'rate' && gate.reason !== 'concurrency'
        if (money) this.snap.budgetBlocked = gate.reason
        if (prefixText.trim()) {
          this.finish({ ...base, provider: target.cfg.id, model: target.model, text: prefixText.trimEnd(), status: 'done', firstTokenMs: totalFirstTokenMs, latencyMs: totalLatencyMs, usageCostUsd: totalCostUsd }, publish)
        } else {
          this.finish(
            {
              ...base,
              provider: target.cfg.id,
              model: target.model,
              status: 'blocked',
              error: appError(money ? 'budget_blocked' : 'rate_limit', money ? gate.reason : t('Лимит запросов приложения — подождите или увеличьте лимит'))
            },
            publish
          )
        }
        onFirstToken?.()
        return
      }
      const ctrl = new AbortController()
      const slot = target
      let held = true
      const release = (usage: { inputTokens: number; outputTokens: number } | null): number | null => {
        if (!held) return null
        held = false
        return this.d.budget.end(slot.cfg.id, slot.model, slot.isLocal, usage)
      }
      this.d.budget.begin()
      const stuckAt = this.d.now() + (target.isLocal ? STUCK_LOCAL_MS : STUCK_MS)
      this.inflight.set(answerId, { ctrl, questionId: q.questionId, revision: q.revision, kind, stuckAt, release: () => void release(null) })
      this.syncHeld()
      let rawText = ''
      let text = prefixText
      let ev: AnswerEvent = { ...base, provider: target.cfg.id, model: target.model, text, firstTokenMs: totalFirstTokenMs }
      publish(ev)
      try {
        const res = await runStream(
          target.adapter,
          { model: target.model, messages: prompt.messages, maxTokens: prompt.maxTokens, temperature: prompt.temperature, ...(defenseThink ? { think: defenseThink } : {}) },
          ctrl.signal,
          {
            onFirstToken: (ms) => {
              if (totalFirstTokenMs == null) totalFirstTokenMs = ms
              ev = { ...ev, firstTokenMs: totalFirstTokenMs }
              onFirstToken?.(resolvedScreen, knowledge)
              onFirstToken = undefined
            },
            onText: (delta) => {
              rawText += delta
              text = prefixText + rawText
              ev = { ...ev, text }
              publish(ev)
            }
          },
          { timeoutMs: target.cfg.timeoutMs }
        )
        const cost = release(res.usage)
        if (cost != null) totalCostUsd = (totalCostUsd ?? 0) + cost
        totalLatencyMs += res.latencyMs
        if (totalFirstTokenMs == null) totalFirstTokenMs = res.firstTokenMs
        const combined = prefixText + res.text
        ev = { ...ev, text: combined, status: 'done', latencyMs: totalLatencyMs, firstTokenMs: totalFirstTokenMs, usage: res.usage, usageCostUsd: totalCostUsd }
        this.d.db.addUsage(this.d.newId(), this.persist ? q.sessionId : null, target.cfg.id, target.model, res.usage.inputTokens, res.usage.outputTokens, cost)
        this.d.outcome?.(target.cfg.id, target.model, !!res.text.trim())
        if (!res.text.trim()) {
          if (prefixText.trim()) {
            this.finish({ ...ev, text: prefixText.trimEnd(), status: 'done' }, publish)
            if (kind === 'say') this.coord?.markAnswered(q.questionId, q.revision)
            return
          }
          // It has been paid for, but a silent «done» with nothing to read looks like a hang.
          const emptyErr = { ...appError('unknown', t('лимит мог уйти на размышления — повторите или выберите другую модель')), message: t('Модель вернула пустой ответ') }
          this.d.log('answer_empty', { provider: target.cfg.id, model: target.model, kind, usage: res.usage })
          const now = this.d.settings()
          const emptyCandidate = switches < 5 ? this.d.fallback(role, target.cfg.id, tried, true) : null
          const fb = emptyCandidate && (emptyCandidate.isLocal || (now.consent.cloud && !now.offline)) ? emptyCandidate : null
          if (fb) {
            this.cooledDown.set(`${target.cfg.id}/${target.model}`, this.d.now() + 90_000)
            this.notifySwitch(target, fb, emptyErr.message)
            target = fb
            switches++
            continue
          }
          this.finish({ ...ev, status: 'error', error: emptyErr }, publish)
          onFirstToken?.()
          return
        }

        // Auto-continue next 28-line slice up to stopLine (full function or EOF): keep same list mid-function, divider only on new function.
        if (
          kind === 'say' &&
          codeWalk &&
          codeWalk.endLine < (codeWalk.stopLine ?? codeWalk.totalLines) &&
          !ctrl.signal.aborted &&
          this.board.isActive(q.questionId, q.revision) &&
          prepareWalkFromLine(codeWalk.endLine + 1, combined, true)
        ) {
          switches = 0
          midRetries = 0
          continue
        }

        this.finish(ev, publish)
        this.d.logQa?.({
          at: new Date(this.d.now()).toISOString(),
          sessionId: q.sessionId,
          profile: profile.name,
          preset: profile.preset,
          questionId: q.questionId,
          question: q.text,
          trigger: q.trigger,
          kind,
          hasScreen: !!(resolvedScreen?.image || resolvedScreen?.ocrText),
          knowledgeDocs: knowledge.map((k) => `${k.docName}${k.section ? ':' + k.section : ''}`),
          provider: target.cfg.label,
          model: target.model,
          firstTokenMs: totalFirstTokenMs,
          latencyMs: totalLatencyMs,
          status: 'done',
          text: combined
        })
        if (kind === 'say' || kind === 'screen') this.coord?.markAnswered(q.questionId, q.revision)
        return
      } catch (e) {
        release(null)
        const err = e instanceof ProviderError ? e.appError : toAppError(e)
        if (err.code === 'cancelled') {
          this.finish({ ...ev, text, status: this.board.isActive(q.questionId, q.revision) ? 'cancelled' : 'stale', error: err }, publish)
          return
        }
        const retryableCode = ['timeout', 'server', 'rate_limit', 'quota', 'network', 'not_found'].includes(err.code)
        const canResumeMid = Boolean(kind === 'say' && codeWalk && retryableCode)
        const preferSameProvider = err.code !== 'network'
        const candidate =
          switches < 5 && retryableCode && (canResumeMid || !rawText || rawText.trim().length < 40)
            ? this.d.fallback(role, target.cfg.id, tried, preferSameProvider)
            : null
        const now = this.d.settings()
        const fb = candidate && (candidate.isLocal || (now.consent.cloud && !now.offline)) ? candidate : null

        const prepareMidResume = () => {
          if (!canResumeMid || !codeWalk) return
          const { cleanPrefix, nextLine } = extractWalkResume(rawText, codeWalk.startLine)
          const merged = [prefixText.trimEnd(), cleanPrefix].filter(Boolean).join('\n')
          if (nextLine > codeWalk.startLine) midRetries = 0
          prepareWalkFromLine(nextLine, merged, false)
        }

        const markCooledDown = () => {
          if (!retryableCode) return
          const ttl =
            err.code === 'not_found'
              ? 3_600_000
              : err.code === 'quota'
                ? 600_000
                : err.code === 'rate_limit'
                  ? Math.max(15_000, Math.min(90_000, err.retryAfterMs ?? 45_000))
                  : err.code === 'server'
                    ? 25_000
                    : err.code === 'timeout'
                      ? 45_000
                      : 60_000
          this.cooledDown.set(`${target.cfg.id}/${target.model}`, this.d.now() + ttl)
        }

        if (fb) {
          markCooledDown()
          prepareMidResume()
          this.d.outcome?.(target.cfg.id, target.model, false)
          this.d.log('answer_error', { provider: target.cfg.id, model: target.model, code: err.code, status: err.status, detail: err.detail })
          this.notifySwitch(target, fb, err.message)
          target = fb
          switches++
          continue
        }

        // No fallback model available: on transient mid-stream drop during a multi-slice code walk, retry cleanly from the last completed line.
        if (canResumeMid && ['server', 'timeout', 'rate_limit', 'network'].includes(err.code) && midRetries < 2) {
          prepareMidResume()
          midRetries++
          const waitMs = err.code === 'rate_limit' ? Math.min(4000, Math.max(800, err.retryAfterMs ?? 1800)) : 900
          await new Promise((r) => setTimeout(r, waitMs))
          if (ctrl.signal.aborted || !this.board.isActive(q.questionId, q.revision)) return
          this.d.log('answer_mid_retry', { provider: target.cfg.id, model: target.model, attempt: midRetries, fromLine: codeWalk?.startLine })
          continue
        }

        markCooledDown()
        this.d.outcome?.(target.cfg.id, target.model, false)
        this.d.log('answer_error', { provider: target.cfg.id, model: target.model, code: err.code, status: err.status, detail: err.detail })
        this.finish({ ...ev, text: canResumeMid && prefixText ? prefixText.trimEnd() : text, status: 'error', error: err }, publish)
        this.d.logQa?.({
          at: new Date(this.d.now()).toISOString(),
          sessionId: q.sessionId,
          profile: profile.name,
          preset: profile.preset,
          questionId: q.questionId,
          question: q.text,
          trigger: q.trigger,
          kind,
          hasScreen: !!(resolvedScreen?.image || resolvedScreen?.ocrText),
          provider: target.cfg.label,
          model: target.model,
          status: 'error',
          error: err.message + (err.detail ? ` — ${err.detail}` : ''),
          text
        })
        onFirstToken?.()
        return
      } finally {
        this.inflight.delete(answerId)
        this.syncHeld()
        this.syncCost()
      }
    }
  }

  getQuestion(questionId: string): QuestionEvent | undefined {
    return this.coord?.questions.find((q) => q.questionId === questionId)
  }

  private finish(ev: AnswerEvent, publish: (ev: AnswerEvent) => void): void {
    publish(ev)
    // A failure takes the reading time as well: without it a waiting question would go to a broken provider at once.
    if (ev.kind !== 'points' && this.board.isActive(ev.questionId, ev.revision)) this.answeredAt = this.d.now()
    if (this.persist && ev.status !== 'stale') this.d.db.upsertAnswer(ev)
    this.inflight.delete(ev.answerId)
    // The last events of a stopped session still arrive, also after the next one has started.
    if (
      this.snap.sessionId === ev.sessionId &&
      this.board.isActive(ev.questionId, ev.revision) &&
      ![...this.inflight.values()].some((f) => f.questionId === ev.questionId)
    ) {
      // On pause nothing is captured, and the end of an answer does not change that.
      this.snap.state = !this.snap.listening ? 'paused' : ev.status === 'error' || ev.status === 'blocked' ? 'error' : 'answer_ready'
    }
    this.d.emit()
  }
}
