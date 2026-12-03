import { detectUiLang, profileName, setLang, t, tk } from '@shared/i18n'
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  safeStorage,
  screen,
  session,
  shell,
  Tray
} from 'electron'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { cpus, homedir, release, totalmem, userInfo } from 'node:os'
import { join } from 'node:path'
import type { PrivacyPane } from '@shared/media'
import type {
  AnswerKind,
  AppSnapshot,
  AsrBackend,
  AsrInstallResult,
  DeepPartial,
  GpuInfo,
  KnowledgeDoc,
  Lang,
  ModelRole,
  OutgoingPreview,
  Profile,
  ProviderConfig,
  QuestionTrigger,
  ScreenTask,
  SessionMode,
  Settings,
  ShortcutAction,
  ShortcutResult,
  Source
} from '@shared/types'
import { AsrAssets } from './asr/assets'
import { fallbackNotifier } from './audioNotice'
import { NativeLoopback } from './audio/loopback'
import { SYSTEM_FALLBACK } from '@shared/loopback'
import { AsrManager } from './asr/manager'
import { checkEnvironment, checkServer, systemPreflightDeps, type EnvFacts } from './asr/preflight'
import { ensureHighPerformanceGpu } from './asr/whisper'
import { SileroGate } from './asr/silero'
import { BudgetManager } from './budget/budget'
import { extractInProcess } from './context/import-host'
import { readDocument, scanProjectDir } from './context/importers'
import { stopImports } from './context/isolate'
import { chunkText } from './context/retrieval'
import { runDiagnostics } from './diagnostics'
import { exportSession } from './export'
import { bypassProxyForLoopback, forbiddenSwitch, ignoreDevServer, requireValidCertificates } from './lockdown'
import { buildReport } from './report'
import { ensureMicrophone, mediaAccess, openPrivacyPane, screenSources } from './media/permissions'
import { checkEndpoint, NetGuard } from './net/guard'
import { PRESETS } from './providers/presets'
import { OmniRouteManager } from './providers/omniroute'
import { ProviderRegistry } from './providers/registry'
import { runStream } from './providers/runner'
import { qaDataDir } from './qaData'
import { Ocr } from './screen/ocr'
import { captureAutoScreenContext, captureDisplayPng, captureScreenSync, dispatchScreenImage, SCREEN_DENIED } from './screen/capture'
import { msgStatus, SessionManager } from './session/manager'
import { SpeechSettler } from './session/settle'
import { Db } from './storage/db'
import { redact, redactDeep, registerSecret, unregisterSecret } from './storage/redact'
import { SecretStore } from './storage/secrets'
import { normalizeAccelerator } from '@shared/shortcuts'
import { pickBestModel } from '@shared/models'
import { SettingsStore } from './storage/settings'
import { autodetectChatId, sendTestMessage, TelegramBridge } from './telegram/bridge'
import { UpdaterManager } from './updater'
import { appIcon, trayTemplateIcon } from './util/png'
import { createDashboard, createOverlay, createPicker, displayProtectionSupported, sanitizeBounds } from './windows/windows'

bypassProxyForLoopback(process.env)
// Chromium opens the debugging port only after this script has run, so leaving here means it never opens.
if (forbiddenSwitch(app, __COPILOT_QA__)) process.exit(1)
ignoreDevServer(app, process.env)
requireValidCertificates(app, process.env)
app.setAppUserModelId(__COPILOT_QA__ ? 'app.pragma.qa' : 'app.pragma.defense')
// I keep runtime data outside OneDrive/Cyrillic paths: whisper.cpp opens model files with ANSI APIs.
// Pragma v3 stores its data in Pragma-Copilot (avoiding collision with legacy Python v2 Pragma/pragma.db).
const dataHome = app.getPath('appData')
const newData = join(dataHome, 'Pragma-Copilot')
const oldData = join(dataHome, 'copilot')
const qaData = __COPILOT_QA__
  ? qaDataDir({ switched: app.commandLine.getSwitchValue('user-data-dir'), appData: dataHome, home: homedir(), ownHome: userInfo().homedir })
  : null
try {
  if (!qaData && !existsSync(newData) && existsSync(oldData)) renameSync(oldData, newData)
} catch {
  // a locked file aborts the move; fall back to whichever folder exists
}
app.setPath('userData', qaData ?? (existsSync(newData) ? newData : oldData))
// I key the lock by userData, so it has to come after setPath; app.quit() alone would leave this module
// running, and a second instance would run migrations and mark the live session as interrupted.
if (!app.requestSingleInstanceLock()) process.exit(0)

const dataDir = app.getPath('userData')
const loopbackExe = app.isPackaged ? join(process.resourcesPath, 'loopback.exe') : join(app.getAppPath(), 'resources/bin/loopback.exe')
const systemAudio = new NativeLoopback(loopbackExe, (kind, data) => log(kind, data))
mkdirSync(dataDir, { recursive: true })

const guard = new NetGuard()
const settings = new SettingsStore(join(dataDir, 'settings.json'), join(dataDir, 'providers.json'), detectUiLang(app.getPreferredSystemLanguages()))
setLang(settings.get().uiLang)
const dbPath =
  !existsSync(join(dataDir, 'pragma-v3.db')) && existsSync(join(dataDir, 'kairos.db'))
    ? join(dataDir, 'kairos.db')
    : join(dataDir, 'pragma-v3.db')
const db = new Db(dbPath)
const interrupted = db.recoverInterrupted()
let secrets: SecretStore
let registry: ProviderRegistry
let omnirouteMgr: OmniRouteManager
let updaterMgr: UpdaterManager
let asr: AsrManager
let assets: AsrAssets
let ocr: Ocr
let sessionMgr: SessionManager
let budget: BudgetManager

let dashboard: BrowserWindow | null = null
let overlay: BrowserWindow | null = null
let picker: BrowserWindow | null = null
let tray: Tray | null = null
let quitting = false
const settler = new SpeechSettler({
  cut: (id, sources, when) => {
    if (!dashboard || dashboard.isDestroyed()) return false
    dashboard.webContents.send('km:capture', { action: 'cut', id, sources, when })
    return true
  },
  transcribed: (sources) => asr.settled(sources)
})
const shortcutConflicts: string[] = []
// The last ASR environment check, for the diagnostics report.
let lastEnv: EnvFacts | null = null
const TELEGRAM_TOKEN_SECRET = 'telegram:bot_token'
let telegramBridge: TelegramBridge | null = null
let cachedTrayIcon: Electron.NativeImage | null = null
const sentTgState = new Map<string, string>()

function syncTelegramAnswers(): void {
  if (!telegramBridge || !sessionMgr) return
  const snap = sessionMgr.snap
  for (const kind of ['say', 'points', 'screen', 'deep'] as const) {
    const ev = snap.answers[kind]
    if (!ev) continue
    const sig = `${ev.answerId}:${ev.revision}:${ev.status}:${ev.text.length}`
    if (sentTgState.get(kind) === sig) continue
    sentTgState.set(kind, sig)
    const q = sessionMgr.getQuestion(ev.questionId) ?? snap.activeQuestion ?? undefined
    telegramBridge.onAnswerEvent(ev, q)
  }
}

function log(kind: string, data: unknown): void {
  try {
    db.logDiag(kind, redactDeep(data))
  } catch {
    // I never let diagnostics break the app
  }
}

process.on('uncaughtException', (e) => log('uncaught', { message: redact(String(e?.stack ?? e)) }))
process.on('unhandledRejection', (e) => log('unhandled', { message: redact(String((e as Error)?.stack ?? e)) }))

function s(): Settings {
  return settings.get()
}

function ensureDefaultProfile(): void {
  if (!db.listProfiles().length) {
    db.upsertProfile({
      id: 'default',
      name: t('Основной'),
      preset: 'defense_code',
      style: 'natural',
      notes: '',
      bilingualUa: true,
      answerLang: s().answerLang,
      speechLang: s().asr.language
    })
  }
}

function profile(): Profile {
  const all = db.listProfiles()
  const p = all.find((p) => p.id === s().activeProfileId) ?? all[0]
  return { ...p, name: profileName(p) }
}

// I coalesce the snapshot broadcast: streaming emits per token, the UI needs ≤ 30 fps.
let emitTimer: NodeJS.Timeout | null = null
let lastOverlayActivityKey = ''

function emit(): void {
  syncTelegramAnswers()
  if (emitTimer) return
  emitTimer = setTimeout(() => {
    emitTimer = null
    const snap: AppSnapshot = sessionMgr.snap
    const actKey = `${snap.activeQuestion?.questionId ?? ''}:${snap.answers.say?.text.length ?? 0}:${snap.answers.points?.text.length ?? 0}:${snap.answers.deep?.text.length ?? 0}:${snap.answers.screen?.text.length ?? 0}`
    if (actKey !== lastOverlayActivityKey) {
      lastOverlayActivityKey = actKey
      if (overlay && !overlay.isDestroyed() && overlay.isVisible()) scheduleOverlayAutoHide()
    }
    for (const w of [dashboard, overlay]) if (w && !w.isDestroyed()) w.webContents.send('km:snapshot', snap)
  }, 33)
}

function broadcast(channel: string, payload: unknown): void {
  for (const w of [dashboard, overlay]) if (w && !w.isDestroyed()) w.webContents.send(channel, payload)
}

function asrConfig() {
  const a = s().asr
  const language: 'auto' | Lang = a.language
  return { backend: a.backend as AsrBackend, model: a.model, language, vocabulary: a.vocabulary, threads: a.threads, aiCorrection: Boolean(a.aiCorrection) }
}

async function correctTranscript(
  text: string,
  opts: { language: 'auto' | Lang; vocabulary: string[]; signal: AbortSignal }
): Promise<string> {
  const st = s()
  const target = registry.resolve('quick_answer', st)
  if (!target) return text
  if (!target.isLocal && (st.offline || !st.consent.cloud)) return text
  const langHint =
    opts.language === 'auto'
      ? 'Slovak (sk), Ukrainian (uk), Russian (ru), or English (en)'
      : opts.language === 'sk'
        ? 'Slovak (sk)'
        : opts.language === 'uk'
          ? 'Ukrainian (uk)'
          : opts.language === 'ru'
            ? 'Russian (ru)'
            : 'English (en)'
  const terms = opts.vocabulary.slice(0, 12).join(', ')
  const sys = [
    'You repair speech-to-text transcription errors ONLY. Never answer the question or add commentary.',
    `Target spoken language hint: ${langHint}.`,
    'Fix phonetic / cross-script mistakes (for instance Slovak words written phonetically in Cyrillic, mangled diacritics, numbers like "2,9" -> "dva, deväť" or code/file names). Preserve the intended spoken language.',
    terms ? `Known domain terms: ${terms}.` : '',
    'Output ONLY the corrected utterance in one line, or return the input unchanged if already valid.'
  ]
    .filter(Boolean)
    .join('\n')
  let out = ''
  for await (const ch of target.adapter.stream(
    {
      model: target.model,
      messages: [
        { role: 'system', content: sys },
        { role: 'user', content: text }
      ],
      maxTokens: 160,
      temperature: 0
    },
    opts.signal
  )) {
    if (ch.type === 'text') out += ch.text
  }
  const clean = out.replace(/\s+/g, ' ').replace(/^["'«]|["'»]$/g, '').trim()
  if (!clean || clean.length > Math.max(80, text.length * 2.5)) return text
  return clean
}

function updateLlmStatus(): void {
  const st = s()
  const quick = registry.resolve('quick_answer', st)
  const vision = registry.resolve('vision', st)
  const tOk = quick ? registry.textOk.get(`${quick.cfg.id}/${quick.model}`) : undefined
  sessionMgr.snap.status.llm = quick
    ? {
        state: st.offline && !quick.isLocal ? 'error' : tOk ? 'ok' : tOk === false ? 'error' : 'warn',
        label: [
          quick.cfg.label,
          quick.model,
          quick.isLocal ? t('локально') : t('облако'),
          tOk === undefined ? t('не проверено') : tOk ? '' : t('последний запрос с ошибкой')
        ]
          .filter(Boolean)
          .join(' · ')
      }
    : { state: 'warn', label: t('модель не выбрана') }
  const vOk = vision ? registry.visionOk.get(`${vision.cfg.id}/${vision.model}`) : undefined
  sessionMgr.snap.status.vision = vision
    ? {
        state: vOk === false ? 'error' : vOk ? 'ok' : 'warn',
        label: vOk ? vision.model : `${vision.model} · ${vOk === false ? t('проверка не пройдена') : t('не проверено')}`
      }
    : { state: ocr.installed() ? 'warn' : 'off', label: ocr.installed() ? t('только локальный OCR') : t('выкл.') }
  sessionMgr.snap.status.network = st.offline ? { state: 'warn', label: t('офлайн-режим: внешние вызовы заблокированы') } : { state: 'ok', label: t('онлайн') }
  emit()
}

function syncProfileLanguages(p: Profile | undefined): boolean {
  if (!p) return false
  const patch: DeepPartial<Settings> = {}
  const st = s()
  if (p.answerLang && p.answerLang !== st.answerLang) patch.answerLang = p.answerLang
  if (p.speechLang && p.speechLang !== st.asr.language) patch.asr = { language: p.speechLang }
  if (!Object.keys(patch).length) return false
  settings.patch(patch)
  return true
}

function applySettings(prev: Settings | null): void {
  const switchedProfile = Boolean(prev && prev.activeProfileId !== s().activeProfileId)
  if (switchedProfile && prev) {
    const all = db.listProfiles()
    const oldProf = all.find((p) => p.id === prev.activeProfileId)
    if (oldProf && (!oldProf.answerLang || !oldProf.speechLang)) {
      db.upsertProfile({
        ...oldProf,
        answerLang: oldProf.answerLang ?? prev.answerLang,
        speechLang: oldProf.speechLang ?? prev.asr.language
      })
    }
    syncProfileLanguages(all.find((p) => p.id === s().activeProfileId))
    sessionMgr.reloadKnowledge()
  } else if (prev && (prev.answerLang !== s().answerLang || prev.asr.language !== s().asr.language)) {
    const curProf = db.listProfiles().find((p) => p.id === s().activeProfileId)
    if (curProf && (curProf.answerLang !== s().answerLang || curProf.speechLang !== s().asr.language)) {
      db.upsertProfile({ ...curProf, answerLang: s().answerLang, speechLang: s().asr.language })
    }
  }
  const st = s()
  setLang(st.uiLang)
  if (prev && prev.uiLang !== st.uiLang) {
    refreshTray()
    applyProtection()
    sessionMgr.retranslateStatuses()
  }
  guard.setOffline(st.offline)
  budget.update(st.budget, st.pricing)
  asr.setConfig(asrConfig())
  sessionMgr.settingsChanged()
  if (!prev || JSON.stringify(prev.shortcuts) !== JSON.stringify(st.shortcuts)) registerShortcuts()
  if (overlay && prev) {
    const o = st.overlay
    overlay.setAlwaysOnTop(o.pinned, 'screen-saver')
    if (prev.overlay.protect !== o.protect) applyProtection()
    if ((prev.overlay.autoHideMin ?? 0) !== (o.autoHideMin ?? 0)) scheduleOverlayAutoHide()
    if (o.width && o.width !== prev.overlay.width && !overlay.isDestroyed()) {
      const cur = overlay.getBounds()
      overlay.setBounds(sanitizeBounds({ ...cur, width: o.width }))
    }
  }
  if (!prev || prev.window.protectFromCapture !== st.window.protectFromCapture) applyWindowProtection()
  if (prev && prev.window.hideTrayIcon !== st.window.hideTrayIcon && cachedTrayIcon) ensureTray(cachedTrayIcon)
  telegramBridge?.refresh()
  updateLlmStatus()
  broadcast('km:settings', st)
}

// Windows gives no feedback on whether a capture tool honours the flag, so I never show 'set' as a green guarantee.
function applyProtection(): void {
  const want = s().overlay.protect
  const supported = displayProtectionSupported()
  const live = !!overlay && !overlay.isDestroyed()
  if (live) overlay!.setContentProtection(want && supported)
  sessionMgr.setStatus(
    'protection',
    !want
      ? { state: 'off', label: t('выкл.') }
      : !supported
        ? { state: 'error', label: t('не поддерживается этой версией Windows') }
        : live
          ? { state: 'warn', label: t('флаг установлен — работает не со всеми программами захвата, проверьте у получателя') }
          : { state: 'warn', label: t('включится при показе подсказок') }
  )
}

function ensureOverlay(): BrowserWindow {
  if (overlay && !overlay.isDestroyed()) return overlay
  overlay = createOverlay(s().overlay)
  let saveTimer: NodeJS.Timeout | null = null
  const save = () => {
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = setTimeout(() => {
      if (!overlay || overlay.isDestroyed()) return
      const b = overlay.getBounds()
      settings.patch({ overlay: { bounds: b, displayId: screen.getDisplayMatching(b).id } })
    }, 400)
  }
  overlay.on('moved', save)
  overlay.on('resized', save)
  overlay.on('hide', clearOverlayAutoHide)
  overlay.on('closed', () => {
    clearOverlayAutoHide()
    overlay = null
    sessionMgr.setStatus('overlay', msgStatus('off', tk('скрыт')))
  })
  overlay.webContents.once('did-finish-load', () => {
    overlay?.webContents.send('km:settings', s())
    overlay?.webContents.send('km:snapshot', sessionMgr.snap)
  })
  applyProtection()
  return overlay
}

let overlayAutoHideTimer: ReturnType<typeof setTimeout> | null = null

function clearOverlayAutoHide(): void {
  if (!overlayAutoHideTimer) return
  clearTimeout(overlayAutoHideTimer)
  overlayAutoHideTimer = null
}

function scheduleOverlayAutoHide(): void {
  clearOverlayAutoHide()
  const mins = s().overlay.autoHideMin ?? 0
  if (!mins || mins <= 0 || !overlay || overlay.isDestroyed() || !overlay.isVisible()) return
  overlayAutoHideTimer = setTimeout(() => {
    overlayAutoHideTimer = null
    if (overlay && !overlay.isDestroyed() && overlay.isVisible()) {
      overlay.hide()
      sessionMgr.setStatus('overlay', msgStatus('off', tk('скрыт')))
    }
  }, mins * 60_000)
}

function showOverlay(): void {
  const w = ensureOverlay()
  w.setBounds(sanitizeBounds(w.getBounds()))
  // I show it inactive so the foreground window (IDE, Zoom) keeps keyboard focus (spike S1).
  w.showInactive()
  sessionMgr.setStatus('overlay', msgStatus('ok', s().overlay.expanded ? tk('развёрнут') : tk('компактный')))
  scheduleOverlayAutoHide()
}

function toggleOverlay(): void {
  if (overlay?.isVisible()) {
    overlay.hide()
    sessionMgr.setStatus('overlay', msgStatus('off', tk('скрыт')))
  } else showOverlay()
}

function showDashboard(): void {
  if (!dashboard || dashboard.isDestroyed()) dashboard = makeDashboard()
  if (dashboard.isMinimized()) dashboard.restore()
  dashboard.show()
  dashboard.focus()
}

function makeDashboard(): BrowserWindow {
  const w = createDashboard()
  w.on('closed', () => systemAudio.stopAll())
  w.webContents.on('render-process-gone', () => systemAudio.stopAll())
  w.webContents.on('did-start-loading', () => systemAudio.stopAll())
  let trayHintShown = false
  const toTray = () => {
    w.hide()
    // I nudge once so the window doesn't just "vanish" the first time.
    if (!trayHintShown && tray) {
      trayHintShown = true
      tray.displayBalloon?.({ title: 'Pragma', content: t('Свёрнуто в трей. Нажмите значок, чтобы открыть.') })
    }
  }
  w.on('close', (e) => {
    // I hide to tray on close unless the user is quitting; the session (and its capture) keeps running.
    if (!quitting && (s().window.minimizeToTray || sessionMgr.active)) {
      e.preventDefault()
      toTray()
    }
  })
  // 'minimize' fires after the fact and preventDefault is unreliable, so I hide the already-minimized window instead.
  w.on('minimize', () => {
    if (!quitting && s().window.minimizeToTray) toTray()
  })
  w.on('closed', () => {
    dashboard = null
    if (!quitting) app.quit()
  })
  w.setContentProtection(s().window.protectFromCapture && displayProtectionSupported())
  return w
}

// I tie the main window and the region picker to one flag; the overlay keeps its own (overlay.protect).
function applyWindowProtection(): void {
  const want = s().window.protectFromCapture && displayProtectionSupported()
  if (dashboard && !dashboard.isDestroyed()) dashboard.setContentProtection(want)
  if (picker && !picker.isDestroyed()) picker.setContentProtection(want)
}

function afterStart(id: string, mode: SessionMode): string {
  warmLocalModel()
  if (mode !== 'tasks') {
    asr.resetSession()
    void asr.ensure()
    dashboard?.webContents.send('km:capture', { action: 'start', sessionId: id, startedAt: Date.now() - sessionMgr.sessionClockMs() })
  }
  if (mode !== 'meeting' && s().outputMode !== 'telegram') showOverlay()
  refreshTray()
  return id
}

function startSession(mode: SessionMode): string {
  return afterStart(sessionMgr.start({ mode }), mode)
}

function resumeSession(): string | null {
  const r = db.lastResumable()
  if (!r) return null
  return afterStart(sessionMgr.continuePrevious(db.sessionSegments(r.id), r.mode), r.mode)
}

// A cold local model costs 20–60 s on its first request, so I load it while the user is still settling in.
function warmLocalModel(): void {
  const t = registry.resolve('quick_answer', s())
  if (!t?.isLocal) return
  void runStream(
    t.adapter,
    { model: t.model, messages: [{ role: 'user', content: 'OK' }], maxTokens: 1, temperature: 0 },
    AbortSignal.timeout(120_000),
    { onText: () => {} },
    { timeoutMs: 120_000, retries: 0 }
  ).catch(() => {})
}

function stopSession(): void {
  sessionMgr.stop()
  dashboard?.webContents.send('km:capture', { action: 'stop' })
  refreshTray()
}

function toggleListen(): void {
  if (!sessionMgr.active) {
    startSession('live')
    return
  }
  if (sessionMgr.snap.listening) {
    sessionMgr.pause()
    dashboard?.webContents.send('km:capture', { action: 'pause' })
  } else {
    sessionMgr.resume()
    dashboard?.webContents.send('km:capture', { action: 'resume' })
  }
  refreshTray()
}

function panic(): void {
  sessionMgr.panic()
  asr.stop()
  dashboard?.webContents.send('km:capture', { action: 'stop' })
  overlay?.hide()
  picker?.close()
  refreshTray()
  // Opt-in: emergency stop leaves nothing running — the whole app quits after capture is down.
  if (s().window.panicQuits) {
    quitting = true
    app.quit()
  }
}

function screenCtx() {
  return {
    settings: s,
    overlay: () => overlay,
    registry,
    ocr,
    notice: (msg: string) => sessionMgr.notice(msg)
  }
}

async function captureAndAnswerWithScreen(questionText?: string, trigger: QuestionTrigger = 'voice_screen'): Promise<void> {
  if (!sessionMgr.active) startSession('practice')
  const snap = await captureDisplayPng(screenCtx())
  if (!snap) return
  await dispatchScreenImage(snap.png, screenCtx(), (img, ocrText) => {
    sessionMgr.answerWithScreen(img, ocrText, questionText, trigger)
  })
}

async function voiceAndScreen(): Promise<void> {
  await captureAndAnswerWithScreen(undefined, 'voice_screen')
}

async function quickSnapScreen(): Promise<void> {
  if (!sessionMgr.active) startSession('tasks')
  const snap = await captureDisplayPng(screenCtx())
  if (!snap) return
  await dispatchScreenImage(snap.png, screenCtx(), async (img, ocrText) => {
    const isTasks = sessionMgr.mode === 'tasks'
    await sessionMgr.screen(img, ocrText, isTasks ? 'solve' : 'review', !isTasks, '')
  })
}

const SHORTCUT_ACTIONS: Record<ShortcutAction, () => void> = {
  toggleOverlay,
  toggleListen,
  answerNow: () => {
    if (sessionMgr.mode === 'tasks' && !sessionMgr.snap.candidates.length) {
      void quickSnapScreen()
      return
    }
    sessionMgr.answerNow('say', 'hotkey')
  },
  snapRegion: () => void beginRegion(),
  voiceScreen: () => void voiceAndScreen(),
  snapFast: () => void quickSnapScreen(),
  scrollUp: () => {
    if (overlay && !overlay.isDestroyed() && overlay.isVisible()) {
      overlay.webContents.send('km:scroll', -1)
      scheduleOverlayAutoHide()
    }
  },
  scrollDown: () => {
    if (overlay && !overlay.isDestroyed() && overlay.isVisible()) {
      overlay.webContents.send('km:scroll', 1)
      scheduleOverlayAutoHide()
    }
  },
  expand: () => {
    const expanded = !s().overlay.expanded
    settings.patch({ overlay: { expanded } })
    broadcast('km:settings', s())
    if (expanded && !sessionMgr.snap.answers.deep) sessionMgr.answerNow('deep', 'hotkey')
  },
  panic
}

/** I register OS hotkeys, not a keyboard hook, so nothing can leak if the app crashes (FR-O05). */
/** Tries the combination with Electron before it is saved: a rejected or taken one must not replace a working binding. */
function setShortcut(action: ShortcutAction, accel: string): ShortcutResult {
  if (!(action in SHORTCUT_ACTIONS) || typeof accel !== 'string' || !accel || accel.length > 60) return { ok: false, reason: 'invalid' }
  const cur = s().shortcuts
  const norm = normalizeAccelerator(accel)
  const other = (Object.keys(cur) as ShortcutAction[]).find((a) => a !== action && cur[a] && normalizeAccelerator(cur[a]) === norm)
  if (other) return { ok: false, reason: 'duplicate', other }
  if (norm === normalizeAccelerator(cur[action])) return { ok: true }
  let taken = false
  try {
    taken = !globalShortcut.register(accel, SHORTCUT_ACTIONS[action])
  } catch {
    return { ok: false, reason: 'invalid' }
  }
  if (taken) return { ok: false, reason: 'busy' }
  // registerShortcuts below re-registers everything, so the trial registration goes away first.
  globalShortcut.unregister(accel)
  const prev = structuredClone(s())
  settings.patch({ shortcuts: { [action]: accel } })
  applySettings(prev)
  return { ok: true }
}

function registerShortcuts(): void {
  globalShortcut.unregisterAll()
  shortcutConflicts.length = 0
  for (const [action, accel] of Object.entries(s().shortcuts) as [ShortcutAction, string][]) {
    if (!(action in SHORTCUT_ACTIONS) || !accel) continue
    try {
      if (!globalShortcut.register(accel, SHORTCUT_ACTIONS[action])) shortcutConflicts.push(t('{accel} ({action}) занято другой программой', { accel, action }))
    } catch {
      shortcutConflicts.push(t('{accel} ({action}) — некорректное сочетание', { accel, action }))
    }
  }
  if (shortcutConflicts.length) log('shortcut_conflicts', shortcutConflicts)
}

async function beginRegion(): Promise<void> {
  if (picker) return
  if (!s().consent.screen) {
    sessionMgr.notice(t(SCREEN_DENIED))
    return
  }
  const cursor = screen.getCursorScreenPoint()
  const display = screen.getDisplayNearestPoint(cursor)
  const overlayWasVisible = !!overlay?.isVisible()
  // On macOS the flag is no promise, so there I hide the hints before a screenshot anyway.
  const protectedOverlay = s().overlay.protect && displayProtectionSupported() && process.platform !== 'darwin'
  if (overlayWasVisible && !protectedOverlay) overlay!.hide()
  try {
    const size = { width: Math.round(display.size.width * display.scaleFactor), height: Math.round(display.size.height * display.scaleFactor) }
    const sources = await screenSources({ types: ['screen'], thumbnailSize: size })
    const src = sources.find((x) => x.display_id === String(display.id)) ?? sources[0]
    if (!src) throw new Error(t('Не удалось получить изображение экрана'))
    const dataUrl = src.thumbnail.toDataURL()
    picker = createPicker(display)
    applyWindowProtection()
    picker.on('closed', () => {
      picker = null
      if (overlayWasVisible && !protectedOverlay) overlay?.showInactive()
    })
    picker.webContents.once('did-finish-load', () => {
      picker?.webContents.send('km:picker-init', {
        dataUrl,
        scale: display.scaleFactor,
        hasVision: !!registry.resolve('vision', s()),
        ocr: ocr.installed(),
        uiLang: s().uiLang
      })
      picker?.show()
      picker?.focus()
    })
  } catch (e) {
    if (overlayWasVisible && !protectedOverlay) overlay?.showInactive()
    sessionMgr.notice(e instanceof Error ? e.message : String(e))
  }
}

async function submitRegion(pngBase64: string, task: ScreenTask, withCode: boolean, codeLang: string): Promise<void> {
  picker?.close()
  if (!s().consent.screen) {
    sessionMgr.notice(t(SCREEN_DENIED))
    return
  }
  if (s().outputMode !== 'telegram' && overlay && !overlay.isVisible()) overlay.showInactive()
  let img = nativeImage.createFromBuffer(Buffer.from(pngBase64, 'base64'))
  const { width } = img.getSize()
  if (width > 1600) img = img.resize({ width: 1600, quality: 'best' })
  const png = img.toPNG()
  await dispatchScreenImage(png, screenCtx(), async (image, ocrText) => {
    await sessionMgr.screen(image, ocrText, task, withCode, codeLang)
  })
}

function outgoingPreview(): OutgoingPreview {
  const st = s()
  const roles: ModelRole[] = ['quick_answer', 'deep_answer', 'vision']
  const seen = new Map<string, OutgoingPreview['recipients'][number]>()
  for (const r of roles) {
    const t = registry.resolve(r, st)
    if (t) seen.set(t.cfg.id, { label: t.cfg.label, baseUrl: t.cfg.baseUrl, local: t.isLocal })
  }
  return {
    recipients: [...seen.values()],
    items: [
      t('Аудио не покидает компьютер — распознаётся локально (whisper.cpp)'),
      t('Провайдеру ответов уходит: текст текущего вопроса, последние минуты транскрипта, подходящие фрагменты CV/JD и заметки профиля'),
      t('Снимки экрана — только после вашего выделения и подтверждения'),
      st.history && st.consent.history ? t('История сохраняется только на этом компьютере (SQLite)') : t('История не сохраняется')
    ]
  }
}

function trayImage(icon: Electron.NativeImage): Electron.NativeImage {
  if (process.platform !== 'darwin') return icon.resize({ width: 16, height: 16 })
  const img = nativeImage.createEmpty()
  img.addRepresentation({ scaleFactor: 1, buffer: trayTemplateIcon(18) })
  img.addRepresentation({ scaleFactor: 2, buffer: trayTemplateIcon(36) })
  img.setTemplateImage(true)
  return img
}

function ensureTray(icon: Electron.NativeImage): void {
  cachedTrayIcon = icon
  if (s().window.hideTrayIcon) {
    if (tray && !tray.isDestroyed()) tray.destroy()
    tray = null
    return
  }
  if (tray && !tray.isDestroyed()) return
  tray = new Tray(trayImage(icon))
  tray.on('click', showDashboard)
  refreshTray()
}

const BUILD_TAG = typeof __PRAGMA_BUILD__ === 'string' && __PRAGMA_BUILD__ ? __PRAGMA_BUILD__ : 'dev'

function refreshTray(): void {
  if (!tray || tray.isDestroyed()) return
  const active = sessionMgr.active
  const baseTitle = `Pragma v${app.getVersion()} (${BUILD_TAG})`
  tray.setToolTip(active ? (sessionMgr.snap.listening ? t('Pragma — слушает') : t('Pragma — пауза')) : baseTitle)
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: t('Открыть Pragma'), click: showDashboard },
      { label: t('Показать/скрыть подсказки'), click: toggleOverlay },
      active
        ? { label: sessionMgr.snap.listening ? t('Пауза') : t('Продолжить'), click: toggleListen }
        : { label: t('Начать сессию'), click: () => startSession('live') },
      ...(active ? [{ label: t('Завершить сессию'), click: stopSession }] : []),
      { type: 'separator' },
      { label: t('Аварийная остановка'), click: panic },
      { label: t('Выход'), click: () => app.quit() }
    ])
  )
}

function lockDownSessions(): void {
  const dev = process.env.ELECTRON_RENDERER_URL
  const devOrigin = dev ? new URL(dev).origin : null
  // I never let the UI touch the network: provider calls go through main → NetGuard only.
  session.defaultSession.webRequest.onBeforeRequest((details, cb) => {
    const u = details.url
    const allowed =
      u.startsWith('file:') ||
      u.startsWith('devtools:') ||
      u.startsWith('data:') ||
      u.startsWith('blob:') ||
      u.startsWith('chrome-extension:') ||
      (devOrigin !== null && (u.startsWith(devOrigin) || u.startsWith(devOrigin.replace('http', 'ws'))))
    if (!allowed) log('renderer_blocked', { url: u.split('?')[0] })
    cb({ cancel: !allowed })
  })
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb, details) => {
    if (process.platform === 'darwin' && permission === 'media' && 'mediaTypes' in details && details.mediaTypes?.includes('audio')) {
      void ensureMicrophone().then(cb)
      return
    }
    cb(permission === 'media' || permission === 'display-capture' || permission === 'clipboard-sanitized-write')
  })
  session.defaultSession.setDisplayMediaRequestHandler(
    (_req, cb) => {
      void screenSources({ types: ['screen'] }).then(
        // I use only the audio loopback; the renderer stops the video track immediately.
        (sources) => cb(sources[0] ? { video: sources[0], audio: 'loopback' } : {}),
        (e: unknown) => {
          log('display_media_fail', { message: e instanceof Error ? e.message : String(e), access: mediaAccess().screen })
          // Without an answer getDisplayMedia() in the renderer would wait forever.
          cb(null)
        }
      )
    },
    { useSystemPicker: false }
  )
  app.on('web-contents-created', (_e, wc) => {
    wc.setWindowOpenHandler(({ url }) => {
      if (/^https:\/\//.test(url)) void shell.openExternal(url)
      return { action: 'deny' }
    })
    wc.on('will-navigate', (e, url) => {
      if (!devOrigin || !url.startsWith(devOrigin)) e.preventDefault()
    })
  })
}

let cachedGpuInfo: GpuInfo | null = null

function queryNvidiaGpuName(): Promise<string | null> {
  if (process.platform !== 'win32') return Promise.resolve(null)
  return new Promise((resolve) => {
    execFile('nvidia-smi', ['--query-gpu=name', '--format=csv,noheader'], { windowsHide: true, timeout: 1500 }, (err, stdout) => {
      if (err || !stdout) return resolve(null)
      const name = stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find(Boolean)
      resolve(name ?? null)
    })
  })
}

async function getGpuInfo(): Promise<GpuInfo> {
  if (cachedGpuInfo) return cachedGpuInfo
  const info = (await app.getGPUInfo('basic')) as { gpuDevice?: { vendorId: number; active?: boolean }[] }
  const devs = info.gpuDevice ?? []
  const hasNvidia = devs.some((g) => g.vendorId === 0x10de)
  const hasVulkanGpu = devs.some((g) => g.vendorId === 0x10de || g.vendorId === 0x1002 || g.vendorId === 0x8086)
  const gpuName = hasNvidia ? await queryNvidiaGpuName() : null
  const isBlackwell = /\b(rtx\s*50\d\d|rtx\s*pro\s*\d+\s*blackwell|b[12]00|blackwell)\b/i.test(gpuName ?? '')
  cachedGpuInfo = { hasNvidia, hasVulkanGpu, isBlackwell, gpuName }
  return cachedGpuInfo
}

async function hasNvidia(): Promise<boolean> {
  return (await getGpuInfo()).hasNvidia
}

function handle(channel: string, fn: (...args: never[]) => unknown): void {
  ipcMain.handle(channel, async (_e, ...args) => {
    try {
      return { ok: true, value: await (fn as (...a: unknown[]) => unknown)(...args) }
    } catch (e) {
      const message = redact(e instanceof Error ? e.message : String(e))
      log('ipc_error', { channel, message })
      return { ok: false, error: message }
    }
  })
}

function registerIpc(): void {
  for (const action of ['devices', 'start', 'stop'] as const) {
    ipcMain.handle(`km:system-audio:${action}`, async (event, token: string, deviceId: string) => {
      if (event.sender !== dashboard?.webContents) return { ok: false, error: t('Недопустимое окно захвата') }
      try {
        const value =
          action === 'devices'
            ? await systemAudio.devices()
            : action === 'stop'
              ? await systemAudio.stop(token)
              : await systemAudio.tryStart(token, deviceId, (message) => {
                  if (!event.sender.isDestroyed()) event.sender.send('km:system-audio', message)
                })
        return { ok: true, value }
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : String(e) }
      }
    })
  }
  handle('km:getState', () => ({
    snapshot: sessionMgr.snap,
    settings: s(),
    interrupted,
    presets: PRESETS,
    asr: asr.status,
    preview: outgoingPreview(),
    resumable: db.lastResumable(),
    version: app.getVersion(),
    build: BUILD_TAG
  }))
  handle('km:shortcut:set', (action: ShortcutAction, accel: string) => setShortcut(action, accel))
  handle('km:settings:patch', (p: DeepPartial<Settings>) => {
    const prev = structuredClone(s())
    settings.patch(p)
    applySettings(prev)
    return s()
  })

  handle('km:providers:list', () => registry.list())
  handle('km:providers:upsert', (cfg: ProviderConfig, apiKey?: string | null) => {
    const check = checkEndpoint(cfg.baseUrl)
    if (!check.ok) throw new Error(check.error)
    const saved = registry.upsert({ ...cfg, id: cfg.id || randomUUID().slice(0, 8), protocol: PRESETS[cfg.preset].protocol }, apiKey)
    updateLlmStatus()
    return { provider: saved, warning: check.warning ?? null }
  })
  handle('km:providers:remove', (id: string) => {
    registry.remove(id)
    updateLlmStatus()
    broadcast('km:settings', s())
  })
  handle('km:providers:models', (id: string, refresh?: boolean) => registry.models(id, refresh))
  handle('km:providers:test', async (id: string, model: string | null) => {
    const r = await registry.test(id, model)
    updateLlmStatus()
    return r
  })
  handle('km:providers:benchmark', async (autoApply = true) => {
    const report = await registry.benchmarkAll(s(), (p) => broadcast('km:benchmark', p))
    if (autoApply && (report.bestQuick || report.bestDeep || report.bestVision)) {
      const prev = structuredClone(s())
      const patchRoles: Partial<Settings['roles']> = {}
      if (report.bestQuick) patchRoles.quick_answer = { providerId: report.bestQuick.providerId, model: report.bestQuick.model }
      if (report.bestDeep) patchRoles.deep_answer = { providerId: report.bestDeep.providerId, model: report.bestDeep.model }
      if (report.bestVision) patchRoles.vision = { providerId: report.bestVision.providerId, model: report.bestVision.model }
      settings.patch({ roles: patchRoles })
      applySettings(prev)
    }
    updateLlmStatus()
    return report
  })
  handle('km:omniroute:status', () => omnirouteMgr.status(s().omniroute?.port ?? 20128))
  handle('km:omniroute:connect', async () => {
    const port = s().omniroute?.port ?? 20128
    const st = await omnirouteMgr.start(port)
    const existing = registry.list().find((p) => p.preset === 'omniroute')
    const provider = registry.upsert({
      id: existing?.id ?? randomUUID().slice(0, 8),
      label: existing?.label ?? 'OmniRoute',
      preset: 'omniroute',
      protocol: 'openai',
      baseUrl: st.baseUrl,
      hasKey: existing?.hasKey ?? false,
      allowFallback: true,
      timeoutMs: existing?.timeoutMs ?? 25_000
    })
    const prev = structuredClone(s())
    settings.patch({ omniroute: { autoStart: true, port: st.port } })
    applySettings(prev)
    broadcast('km:settings', s())
    let modelsCount = 0
    try {
      const models = await registry.models(provider.id, true)
      modelsCount = models.length
    } catch {
      // Upstream providers inside OmniRoute may not be configured yet
    }
    updateLlmStatus()
    if (modelsCount === 0) void shell.openExternal(st.dashboardUrl)
    return { status: st, provider, modelsCount }
  })
  handle('km:omniroute:stop', () => omnirouteMgr.stop())
  handle('km:omniroute:openDashboard', () => {
    void shell.openExternal(omnirouteMgr.dashboardUrl(s().omniroute?.port ?? 20128))
  })

  handle('km:session:start', (mode: SessionMode) => startSession(mode))
  handle('km:session:resume', () => resumeSession())
  handle('km:session:stop', () => stopSession())
  handle('km:session:toggleListen', () => toggleListen())
  handle('km:session:answerNow', (kind?: AnswerKind) => sessionMgr.answerNow(kind ?? 'say', 'manual'))
  handle('km:session:askTyped', (text: string) => {
    if (!sessionMgr.active) startSession('practice')
    sessionMgr.askTyped(text)
  })
  handle('km:session:askTypedWithScreen', async (text: string) => {
    await captureAndAnswerWithScreen(text, 'typed')
  })
  handle('km:session:voiceScreen', async () => {
    await voiceAndScreen()
  })
  handle('km:session:confirm', (id: string) => sessionMgr.confirmCandidate(id))
  handle('km:session:dismiss', (id: string) => sessionMgr.dismissCandidate(id))
  handle('km:session:edit', (text: string) => sessionMgr.editQuestion(text))
  handle('km:session:next', () => sessionMgr.nextQuestion())
  handle('km:session:nextWalk', () => sessionMgr.nextCodeWalkPart())
  handle('km:session:panic', () => panic())
  handle('km:budget:approve', () => sessionMgr.approveBudget())
  handle('km:preview', () => outgoingPreview())

  ipcMain.on(
    'km:audio',
    (
      _e,
      m: { sessionId: string; utteranceId: string; source: Source; pcm: ArrayBuffer; startAt: number; endAt: number; final: boolean; clipped?: boolean }
    ) => {
      if (!sessionMgr.active || m.sessionId !== sessionMgr.snap.sessionId || !sessionMgr.snap.listening) return
      const startedAt = Date.now() - sessionMgr.sessionClockMs()
      asr.push({
        sessionId: m.sessionId,
        utteranceId: m.utteranceId,
        source: m.source,
        pcm: new Int16Array(m.pcm),
        startMs: Math.max(0, m.startAt - startedAt),
        endMs: Math.max(0, m.endAt - startedAt),
        final: m.final,
        clipped: !m.final && m.clipped === true
      })
    }
  )
  ipcMain.on('km:audio-cut', (e, id: number, cut: boolean) => {
    if (e.sender === dashboard?.webContents) settler.acknowledge(id, cut === true)
  })
  ipcMain.on('km:csp', (_e, m: { url: string; directive: string }) => {
    log('renderer_blocked', { url: String(m.url).split('?')[0].slice(0, 200), by: 'csp', directive: String(m.directive).slice(0, 40) })
  })
  ipcMain.on('km:level', (_e, m: { source: Source; rms: number }) => {
    sessionMgr.setLevel(m.source, m.rms)
    emit()
  })
  const noteFallback = fallbackNotifier(sessionMgr)
  ipcMain.on('km:audio-status', (_e, m: { source: Source; state: 'ok' | 'off' | 'warn' | 'error'; k: string; v?: Record<string, string | number> }) => {
    sessionMgr.setStatus(m.source === 'user' ? 'mic' : 'system', msgStatus(m.state, String(m.k).slice(0, 400), m.v && typeof m.v === 'object' ? m.v : undefined))
    noteFallback({ ...m, k: String(m.k).slice(0, 400), v: m.v && typeof m.v === 'object' ? m.v : undefined })
    if (m.state === 'error') log('audio_error', m)
    else if (m.k === SYSTEM_FALLBACK) log('audio_fallback', m)
  })

  handle('km:overlay:toggle', () => toggleOverlay())
  handle('km:overlay:expand', (v: boolean) => {
    settings.patch({ overlay: { expanded: v } })
    broadcast('km:settings', s())
    if (v && !sessionMgr.snap.answers.deep && sessionMgr.snap.activeQuestion) sessionMgr.answerNow('deep', 'manual')
  })
  handle('km:overlay:fit', (h: number) => {
    if (!overlay) return
    const b = overlay.getBounds()
    overlay.setBounds({ ...b, height: Math.max(120, Math.min(900, Math.round(h))) })
  })
  handle('km:overlay:syncScreen', (prevHash?: string) => captureScreenSync(screenCtx(), prevHash))
  handle('km:copy', (text: string) => {
    clipboard.writeText(text)
  })

  handle('km:screen:begin', () => beginRegion())
  handle('km:screen:submit', (png: string, task: ScreenTask, withCode: boolean, codeLang: string) => submitRegion(png, task, withCode, codeLang))
  handle('km:screen:cancel', () => picker?.close())

  handle('km:profiles:list', () => db.listProfiles().map((p) => ({ ...p, name: profileName(p) })))
  handle('km:profiles:upsert', (p: Profile) => {
    const saved = { ...p, id: p.id || randomUUID().slice(0, 8) }
    db.upsertProfile(saved)
    if (saved.id === s().activeProfileId) {
      const prev = structuredClone(s())
      if (syncProfileLanguages(saved)) applySettings(prev)
    }
    sessionMgr.reloadKnowledge()
    return saved
  })
  handle('km:profiles:remove', (id: string) => {
    if (db.listProfiles().length <= 1) throw new Error(t('Нельзя удалить последний профиль'))
    db.deleteProfile(id)
    if (s().activeProfileId === id) settings.patch({ activeProfileId: db.listProfiles()[0].id })
    sessionMgr.reloadKnowledge()
  })
  handle('km:profiles:pickProjectDir', async () => {
    const r = await dialog.showOpenDialog(dashboard!, {
      title: t('Выберите папку проекта'),
      properties: ['openDirectory']
    })
    return r.canceled || !r.filePaths[0] ? null : r.filePaths[0]
  })
  handle('km:profiles:reindexCode', (profileId: string, dirPath: string) => {
    if (typeof profileId !== 'string' || !profileId.trim()) throw new Error('Invalid profileId')
    if (typeof dirPath !== 'string' || !dirPath.trim()) throw new Error('Invalid dirPath')
    const cleanDir = dirPath.trim()
    const res = scanProjectDir(cleanDir)
    const docs = res.docs.map((d) => ({
      id: randomUUID(),
      name: d.name,
      chunks: d.chunks.map((c) => ({
        id: randomUUID(),
        section: c.section,
        text: c.text,
        filePath: c.filePath,
        lineStart: c.lineStart,
        lineEnd: c.lineEnd
      }))
    }))
    db.replaceDocsByKind(profileId, 'code', docs)
    const prof = db.listProfiles().find((p) => p.id === profileId)
    if (prof && prof.projectDir !== cleanDir) db.upsertProfile({ ...prof, projectDir: cleanDir })
    if (res.vocab.length) {
      const merged = [...new Set([...res.vocab, ...s().asr.vocabulary])].slice(0, 100)
      settings.patch({ asr: { vocabulary: merged } })
      asr.setConfig(asrConfig())
      broadcast('km:settings', s())
    }
    sessionMgr.reloadKnowledge()
    const totalChunks = docs.reduce((sum, d) => sum + d.chunks.length, 0)
    log('code_reindexed', { profileId, files: docs.length, chunks: totalChunks, vocabCount: res.vocab.length })
    return { files: docs.length, chunks: totalChunks, vocabCount: res.vocab.length }
  })
  handle('km:knowledge:list', (profileId: string) => db.listDocs(profileId))
  handle('km:knowledge:import', async (profileId: string, kind: KnowledgeDoc['kind']) => {
    const r = await dialog.showOpenDialog(dashboard!, {
      title: t('Выберите документ'),
      properties: ['openFile'],
      filters: [{ name: t('Документы'), extensions: ['pdf', 'docx', 'txt', 'md', 'html', 'htm'] }]
    })
    if (r.canceled || !r.filePaths[0]) return null
    const path = r.filePaths[0]
    const { text, warning } = await readDocument(path, extractInProcess)
    const pieces = chunkText(text)
    const docId = randomUUID()
    const name = path.split(/[\\/]/).pop()!
    db.addDocument(
      { id: docId, profileId, name, kind },
      pieces.map((p) => ({ id: randomUUID(), section: p.section, text: p.text }))
    )
    sessionMgr.reloadKnowledge()
    return { name, chunks: pieces.length, chars: text.length, warning }
  })
  handle('km:knowledge:addText', (profileId: string, kind: KnowledgeDoc['kind'], name: string, text: string) => {
    const pieces = chunkText(text)
    db.addDocument(
      { id: randomUUID(), profileId, name, kind },
      pieces.map((p) => ({ id: randomUUID(), section: p.section, text: p.text }))
    )
    sessionMgr.reloadKnowledge()
    return { name, chunks: pieces.length, chars: text.length }
  })
  handle('km:knowledge:remove', (docId: string) => {
    db.deleteDoc(docId)
    sessionMgr.reloadKnowledge()
  })

  handle('km:telegram:status', () => ({
    hasToken: !!(secrets.get(TELEGRAM_TOKEN_SECRET)?.trim()),
    chatId: s().telegram.chatId,
    enabled: s().telegram.enabled
  }))
  handle('km:telegram:saveToken', (token: string) => {
    if (typeof token !== 'string') throw new Error('Invalid token')
    const clean = token.trim()
    const prev = secrets.get(TELEGRAM_TOKEN_SECRET)
    if (prev) unregisterSecret(prev)
    if (clean) {
      secrets.set(TELEGRAM_TOKEN_SECRET, clean)
      registerSecret(clean)
    } else {
      secrets.delete(TELEGRAM_TOKEN_SECRET)
    }
    telegramBridge?.refresh()
    log('telegram_token_updated', { hasToken: !!clean })
    return { hasToken: !!clean }
  })
  handle('km:telegram:autodetect', async (candidateToken?: string) => {
    const token = candidateToken?.trim() || secrets.get(TELEGRAM_TOKEN_SECRET)?.trim() || ''
    const res = await autodetectChatId(token, guard.fetch, 20)
    if (res.ok) {
      const prev = structuredClone(s())
      settings.patch({ telegram: { chatId: res.chatId } })
      applySettings(prev)
    }
    return res
  })
  handle('km:telegram:test', async (candidateToken?: string, candidateChatId?: string) => {
    const token = candidateToken?.trim() || secrets.get(TELEGRAM_TOKEN_SECRET)?.trim() || ''
    const chatId = candidateChatId?.trim() || s().telegram.chatId.trim()
    return sendTestMessage(token, chatId, guard.fetch)
  })

  handle('km:history:list', (q?: string) => db.listSessions(q))
  handle('km:history:get', (id: string) => db.sessionDetail(id))
  handle('km:history:remove', (id: string) => db.deleteSession(id))
  handle('km:history:removeAll', () => db.deleteAllHistory())
  handle('km:history:export', async (id: string, fmt: 'md' | 'json') => {
    const content = exportSession(db.sessionDetail(id), fmt)
    const r = await dialog.showSaveDialog(dashboard!, {
      defaultPath: `pragma-session-${id.slice(0, 8)}.${fmt}`,
      filters: [{ name: fmt.toUpperCase(), extensions: [fmt] }]
    })
    if (r.canceled || !r.filePath) return null
    writeFileSync(r.filePath, content, 'utf8')
    return r.filePath
  })

  handle('km:asr:status', () => asr.status)
  handle('km:asr:install', async (backend: AsrBackend, model: string, force?: boolean): Promise<AsrInstallResult> => {
    const progress = (p: { name: string; received: number; total: number }) => {
      asr.setDownload(p)
    }
    try {
      // I check what usually breaks whisper-server (VC++ runtime, AVX, loopback port) before the large downloads,
      // instead of explaining an exit code after 160–600 MB have already been fetched.
      const deps = systemPreflightDeps(loopbackExe)
      const env = await checkEnvironment(deps)
      lastEnv = env.facts
      log('asr_preflight', { backend, model, facts: env.facts, issues: env.issues.map((i) => i.id) })
      const block = (issues: typeof env.issues): AsrInstallResult | null => {
        const fatal = issues.filter((i) => i.fatal)
        if (!fatal.length || force) return null
        asr.setDownload(null, fatal.map((i) => i.message).join(' '))
        return { ok: false, blocked: fatal }
      }
      const early = block(env.issues)
      if (early) return early
      if (backend === 'cuda' && !force) {
        const gpu = await getGpuInfo().catch(() => null)
        if (gpu?.isBlackwell) {
          const msg = t('CUDA 12.4 не поддерживает видеокарты RTX 50xx (Blackwell). Выберите Vulkan GPU или CPU-версию.')
          asr.setDownload(null, msg)
          return { ok: false, blocked: [{ id: 'server', fatal: true, message: msg }] }
        }
      }
      if (!assets.serverPath(backend)) await assets.downloadBinary(backend, progress)
      const server = assets.serverPath(backend)
      if (server && backend !== 'cpu') await ensureHighPerformanceGpu(server)
      const rawFailure: { current: { code: number | null; output: string[] } | null } = { current: null }
      const serverIssues =
        server && process.platform === 'win32'
          ? await checkServer(deps, server, (r) => {
              rawFailure.current = r
            })
          : []
      if (serverIssues.length) {
        log('asr_preflight_server', {
          backend,
          code: rawFailure.current?.code ?? null,
          tail: rawFailure.current?.output.slice(-6) ?? [],
          issues: serverIssues.map((i) => i.message)
        })
      }
      const late = block(serverIssues)
      if (late) return late
      if (!assets.hasModel(model)) await assets.downloadModel(model, progress)
      if (backend === 'vulkan') assets.removeBackend('cuda')
      asr.setDownload(null)
      const prev = structuredClone(s())
      settings.patch({ asr: { backend, model } })
      applySettings(prev)
      const running = await asr.ensure()
      // Non-fatal findings only matter when the server then fails to start.
      return { ok: true, running, warnings: running ? [] : env.issues.filter((i) => !i.fatal) }
    } catch (e) {
      asr.setDownload(null, e instanceof Error ? e.message : String(e))
      throw e
    }
  })
  handle('km:ocr:install', () => ocr.install().then(updateLlmStatus))
  handle('km:gpu', () => hasNvidia())
  handle('km:gpuInfo', () => getGpuInfo())

  handle('km:diagnostics', () =>
    runDiagnostics({
      settings: s(),
      registry,
      asr,
      ocr,
      secretsOk: secrets.available(),
      shortcutConflicts: [...shortcutConflicts],
      protectionSupported: displayProtectionSupported(),
      db,
      guard
    })
  )
  handle('km:diagnostics:log', () => db.recentDiag(100))
  handle('km:updater:status', () => updaterMgr.status())
  handle('km:updater:check', () => updaterMgr.check(true))
  handle('km:updater:download', () => updaterMgr.download())
  handle('km:updater:install', () => updaterMgr.installAndRestart())
  handle('km:diagnostics:report', async () => {
    if (!lastEnv) lastEnv = (await checkEnvironment(systemPreflightDeps(loopbackExe)).catch(() => null))?.facts ?? null
    const st = s()
    const gpu = await getGpuInfo().catch(() => null)
    return buildReport({
      version: `${app.getVersion()} (${BUILD_TAG})`,
      electron: process.versions.electron,
      platform: process.platform,
      osRelease: release(),
      arch: process.arch,
      cpu: cpus()[0]?.model?.trim() ?? '?',
      cores: cpus().length,
      ramGb: Math.round(totalmem() / 2 ** 30),
      homeDir: homedir(),
      nvidia: gpu?.hasNvidia ?? null,
      gpuName: gpu?.gpuName ?? null,
      asr: asr.status,
      asrBackend: st.asr.backend,
      asrThreads: st.asr.threads,
      env: lastEnv,
      log: db.recentDiag(200)
    })
  })
  handle('km:media:access', () => mediaAccess())
  handle('km:media:openPrivacy', (kind: PrivacyPane) => openPrivacyPane(kind))
  handle('km:open', (url: string) => {
    if (/^https:\/\/|^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(url)) void shell.openExternal(url)
  })
}

app.whenReady().then(() => {
  ensureDefaultProfile()
  secrets = new SecretStore(join(dataDir, 'secrets.bin'), {
    available: () => safeStorage.isEncryptionAvailable(),
    encrypt: (v) => safeStorage.encryptString(v),
    decrypt: (b) => safeStorage.decryptString(b)
  })
  registry = new ProviderRegistry(settings, secrets, guard)
  omnirouteMgr = new OmniRouteManager(join(dataDir, 'omniroute'), log, (st) => broadcast('km:omniroute', st))
  updaterMgr = new UpdaterManager(s, __COPILOT_QA__, log, (st) => broadcast('km:updater', st))
  assets = new AsrAssets(join(dataDir, 'asr'), guard.fetch)
  ocr = new Ocr(join(dataDir, 'ocr'), guard.fetch)
  const dayStart = new Date()
  dayStart.setHours(0, 0, 0, 0)
  budget = new BudgetManager(s().budget, s().pricing, { now: Date.now, spentTodayBefore: () => db.spentSince(dayStart.getTime()) })
  sessionMgr = new SessionManager({
    settings: s,
    db,
    profile,
    resolve: (role) => registry.resolve(role, s()),
    fallback: (role, exclude, excludeModels, preferSameProvider) => registry.fallback(role, exclude, s(), excludeModels, preferSameProvider),
    budget,
    newId: () => randomUUID(),
    now: Date.now,
    emit,
    log,
    logQa: (entry) => {
      if (!s().history) return
      try {
        const qaPath = join(dataDir, 'qa-history.jsonl')
        if (existsSync(qaPath) && statSync(qaPath).size > 5 * 1024 * 1024) {
          renameSync(qaPath, join(dataDir, 'qa-history.prev.jsonl'))
        }
        appendFileSync(qaPath, redact(JSON.stringify(entry)) + '\n', 'utf8')
      } catch {
        // Ignore disk logging failures during live defense
      }
    },
    settleSpeech: (sources) => settler.settle(sources),
    captureAutoScreen: () => captureAutoScreenContext(screenCtx()),
    showOverlay: () => {
      if (overlay && !overlay.isDestroyed()) {
        if (!overlay.isVisible()) overlay.showInactive()
        scheduleOverlayAutoHide()
      }
    },
    outcome: (providerId, model, ok) => {
      const key = `${providerId}/${model}`
      if (registry.textOk.get(key) === ok) return
      registry.textOk.set(key, ok)
      updateLlmStatus()
    }
  })
  const sileroModel = app.isPackaged ? join(process.resourcesPath, 'silero_vad.onnx') : join(app.getAppPath(), 'resources', 'silero_vad.onnx')
  const silero = new SileroGate(sileroModel, log)
  asr = new AsrManager(
    assets,
    guard.fetch,
    asrConfig(),
    {
      segment: (seg) => sessionMgr.onSegment(seg),
      status: (st) => {
        sessionMgr.snap.status.asr = st.download
          ? {
              state: 'busy',
              label: t('загрузка {name}: {v}%', { name: st.download.name, v: Math.round((st.download.received / Math.max(1, st.download.total)) * 100) })
            }
          : st.error
            ? { state: 'error', label: st.error }
            : !st.binary || !st.modelPresent
              ? { state: 'warn', label: t('не установлено') }
              : st.running
                ? {
                    state: 'ok',
                    label: st.lastLatencyMs
                      ? t('whisper {model} · локально · {ms} мс', { model: st.model, ms: st.lastLatencyMs })
                      : t('whisper {model} · локально', { model: st.model })
                  }
                : { state: 'ok', label: t('whisper {model} · установлен', { model: st.model }) }
        broadcast('km:asr', st)
        emit()
      },
      log,
      notice: (text) => sessionMgr.notice(text)
    },
    silero,
    // whisper-server holds ~300 MB; I keep it for a quick restart, then give the memory back. This also covers a server
    // started by diagnostics, the installer or a settings change outside a session.
    { idleStopMs: 3 * 60_000, inUse: () => sessionMgr.active, correctText: correctTranscript }
  )
  guard.onBlocked((url, reason) => log('blocked', { url, reason }))
  lockDownSessions()
  const existingTgToken = secrets.get(TELEGRAM_TOKEN_SECRET)
  if (existingTgToken) registerSecret(existingTgToken)
  telegramBridge = new TelegramBridge({
    fetch: guard.fetch,
    getToken: () => secrets.get(TELEGRAM_TOKEN_SECRET),
    getSettings: s,
    getSnapshot: () => sessionMgr.snap,
    getProfiles: () => db.listProfiles().map((p) => ({ ...p, name: profileName(p) })),
    setProfile: (id) => {
      const prev = structuredClone(s())
      settings.patch({ activeProfileId: id })
      sessionMgr.reloadKnowledge()
      applySettings(prev)
    },
    cycleAnswerModel: async () => {
      const list = registry.list()
      if (!list.length) return null
      const cur = s().roles.quick_answer
      const idx = cur ? list.findIndex((p) => p.id === cur.providerId) : -1
      const next = list[(idx + 1) % list.length]
      let fallbackModel =
        (next.id === cur?.providerId ? cur.model : undefined) ||
        (s().roles.deep_answer?.providerId === next.id ? s().roles.deep_answer!.model : undefined) ||
        (s().roles.vision?.providerId === next.id ? s().roles.vision!.model : undefined) ||
        ''
      if (!fallbackModel) {
        const cached = await registry.models(next.id).catch(() => [])
        fallbackModel = pickBestModel(next.preset, 'quick_answer', cached)
      }
      if (!fallbackModel) return null
      const prev = structuredClone(s())
      settings.patch({ roles: { quick_answer: { providerId: next.id, model: fallbackModel } } })
      applySettings(prev)
      return `${next.label} (${fallbackModel})`
    },
    onAnswerNow: () => sessionMgr.answerNow('say', 'manual'),
    onVoiceScreen: () => void voiceAndScreen(),
    onScreenCapture: () => void quickSnapScreen(),
    onTogglePause: () => toggleListen(),
    onPanicStop: () => stopSession(),
    onAskText: (text) => {
      if (s().outputMode !== 'telegram') showOverlay()
      return sessionMgr.askTyped(text, 'telegram')
    },
    onAskPhoto: async (image, caption) => {
      if (s().outputMode !== 'telegram') showOverlay()
      const isTasks = sessionMgr.mode === 'tasks'
      return await sessionMgr.screen(image, null, isTasks ? 'solve' : 'review', !isTasks, '', caption, 'telegram')
    },
    onExpand: () => sessionMgr.answerNow('deep', 'manual'),
    onCancel: () => sessionMgr.nextQuestion(),
    log
  })
  registerIpc()
  applySettings(null)
  applyProtection()
  telegramBridge.refresh()
  if (s().omniroute?.autoStart && registry.list().some((p) => p.preset === 'omniroute')) {
    void omnirouteMgr.start(s().omniroute?.port ?? 20128).catch((e) => log('omniroute_autostart_err', { message: e instanceof Error ? e.message : String(e) }))
  }
  if (interrupted) sessionMgr.snap.notice = t('Прошлая сессия завершилась аварийно — её транскрипт сохранён в «Истории».')

  const iconPath = app.isPackaged ? join(process.resourcesPath, 'icon.png') : join(app.getAppPath(), 'resources/icon.png')
  const loadedIcon = existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty()
  const icon = loadedIcon.isEmpty() ? nativeImage.createFromBuffer(appIcon(64)) : loadedIcon
  ensureTray(icon)
  dashboard = makeDashboard()
  dashboard.setIcon(icon)
  setTimeout(() => {
    void updaterMgr.check(false)
  }, 5000)
})

app.on('second-instance', showDashboard)
// macOS only: a click on the Dock icon or a relaunch while the window is hidden to the tray.
app.on('activate', () => {
  if (dashboard) showDashboard()
})
app.on('before-quit', () => {
  systemAudio.stopAll()
  omnirouteMgr?.stopSync()
  stopImports()
  quitting = true
  telegramBridge?.dispose()
  sessionMgr?.stop()
  asr?.dispose()
  void ocr?.dispose()
  globalShortcut.unregisterAll()
  db.close()
})
app.on('window-all-closed', () => {
  if (quitting) app.quit()
})
