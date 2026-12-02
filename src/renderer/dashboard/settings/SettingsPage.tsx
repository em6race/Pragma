import { t, tk } from '@shared/i18n'
import { useEffect, useState } from 'react'
import { SHORTCUT_LABEL } from '@shared/shortcuts'
import type { AppSnapshot, AsrStatus, DiagReport, Settings, ShortcutAction, ShortcutResult, UpdateStatus } from '@shared/types'
import { api, isMac, km } from '../../lib/api'
import { useAsync } from '../../lib/hooks'
import { pretty, toAccelerator } from '../../lib/keys'
import type { Ctx } from '../App'
import { ErrorText, fmtDate, ReportActions, Section, Toggle, UiLangSelect } from '../ui'
import { AudioTab } from './AudioTab'
import { ProvidersTab } from './Providers'

const TABS = [
  ['providers', tk('Провайдеры')],
  ['audio', tk('Речь и звук')],
  ['overlay', tk('Подсказки')],
  ['telegram', 'Telegram'],
  ['shortcuts', tk('Горячие клавиши')],
  ['privacy', tk('Приватность')],
  ['usage', tk('Расходы')],
  ['diagnostics', tk('Диагностика')]
] as const

export function SettingsPage({ ctx, snap, asr, tab }: { ctx: Ctx; snap: AppSnapshot; asr: AsrStatus | null; tab?: string }) {
  const [cur, setCur] = useState<string>(tab ?? 'providers')
  return (
    <div className="page col" style={{ gap: 16 }}>
      <h1>{t('Настройки')}</h1>
      <nav className="tabs" aria-label={t('Настройки')}>
        {TABS.map(([id, label]) => (
          <button
            key={id}
            className={cur === id ? 'on' : ''}
            aria-current={cur === id ? 'page' : undefined}
            onClick={() => setCur(id)}
          >
            {t(label)}
          </button>
        ))}
      </nav>
      {cur === 'providers' && <ProvidersTab ctx={ctx} />}
      {cur === 'audio' && <AudioTab ctx={ctx} asr={asr} />}
      {cur === 'overlay' && <OverlayTab ctx={ctx} snap={snap} />}
      {cur === 'telegram' && <TelegramTab ctx={ctx} />}
      {cur === 'shortcuts' && <ShortcutsTab ctx={ctx} />}
      {cur === 'privacy' && <PrivacyTab ctx={ctx} />}
      {cur === 'usage' && <UsageTab ctx={ctx} snap={snap} />}
      {cur === 'diagnostics' && <DiagnosticsTab ctx={ctx} />}
    </div>
  )
}

function TelegramTab({ ctx }: { ctx: Ctx }) {
  const [st, reload] = useAsync(() => api.telegram.status(), [])
  const [token, setToken] = useState('')
  const [chatId, setChatId] = useState(ctx.settings.telegram.chatId)
  const [busy, setBusy] = useState<'save' | 'detect' | 'test' | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    setChatId(ctx.settings.telegram.chatId)
  }, [ctx.settings.telegram.chatId])

  const saveToken = async () => {
    setBusy('save')
    setMsg(null)
    try {
      const r = await api.telegram.saveToken(token)
      setToken('')
      reload()
      setMsg({ ok: true, text: r.hasToken ? t('Токен бота сохранён и зашифрован.') : t('Токен бота удалён.') })
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message })
    } finally {
      setBusy(null)
    }
  }

  const detect = async () => {
    setBusy('detect')
    setMsg({ ok: true, text: t('Отправьте /start вашему боту в Telegram — жду до 20 секунд…') })
    try {
      const r = await api.telegram.autodetect(token.trim() || undefined)
      if (r.ok) {
        setChatId(r.chatId)
        reload()
        setMsg({ ok: true, text: t('Определён Chat ID: {chatId} ({from})', { chatId: r.chatId, from: r.from }) })
      } else {
        setMsg({ ok: false, text: r.error })
      }
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message })
    } finally {
      setBusy(null)
    }
  }

  const sendTest = async () => {
    setBusy('test')
    setMsg(null)
    try {
      const r = await api.telegram.test(token.trim() || undefined, chatId.trim() || undefined)
      setMsg({ ok: r.ok, text: r.ok ? t('Тестовое сообщение и пульт управления отправлены в Telegram.') : (r.error ?? t('Ошибка отправки')) })
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message })
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="col" style={{ gap: 16 }}>
      <Section title={t('Telegram-пульт и ответы на телефон')}>
        <Toggle
          on={ctx.settings.telegram.enabled}
          onChange={(v) => void ctx.patch({ telegram: { enabled: v } })}
          label={t('Включить Telegram-бота')}
          hint={t('Присылает ответы в реальном времени и позволяет задавать вопросы текстом или фото прямо с телефона (работает даже при скрытом оверлее).')}
        />
        <label className="field" style={{ maxWidth: 360 }}>
          <span>{t('Куда выводить ответы')}</span>
          <select
            className="input"
            value={ctx.settings.outputMode}
            onChange={(e) => void ctx.patch({ outputMode: e.target.value as Settings['outputMode'] })}
          >
            <option value="both">{t('Оверлей на экране + Telegram')}</option>
            <option value="overlay">{t('Только оверлей (чат в Telegram всё равно отвечает)')}</option>
            <option value="telegram">{t('Только Telegram')}</option>
          </select>
        </label>
        <div className="col" style={{ gap: 8 }}>
          <div className="row">
            <label className="small" htmlFor="tg-token-input">{t('Токен бота (@BotFather)')}</label>
            {st?.hasToken && <span className="chip">{isMac ? t('ключ зашифрован') : t('ключ в DPAPI')}</span>}
          </div>
          <div className="row">
            <input
              id="tg-token-input"
              type="password"
              className="input grow"
              placeholder={st?.hasToken ? t('•••••••• (оставьте пустым, чтобы не менять)') : '123456:ABC-DEF…'}
              value={token}
              onChange={(e) => setToken(e.target.value)}
            />
            <button className="btn" disabled={busy !== null} onClick={() => void saveToken()}>
              {busy === 'save' ? t('Сохраняю…') : t('Сохранить токен')}
            </button>
          </div>
        </div>
        <div className="col" style={{ gap: 8 }}>
          <label className="small" htmlFor="tg-chat-id">{t('Ваш Chat ID (принимаются сообщения только из этого чата)')}</label>
          <div className="row wrap">
            <input
              id="tg-chat-id"
              className="input"
              style={{ width: 220 }}
              placeholder="123456789"
              value={chatId}
              onChange={(e) => setChatId(e.target.value)}
              onBlur={() => {
                if (chatId.trim() !== ctx.settings.telegram.chatId) void ctx.patch({ telegram: { chatId: chatId.trim() } })
              }}
            />
            <button className="btn" disabled={busy !== null} onClick={() => void detect()}>
              {busy === 'detect' ? t('Жду /start…') : t('Автоопределить Chat ID')}
            </button>
            <button className="btn primary" disabled={busy !== null || !chatId.trim()} onClick={() => void sendTest()}>
              {busy === 'test' ? t('Отправляю…') : t('Отправить тест')}
            </button>
          </div>
        </div>
        {msg && (
          <div className={`banner small ${msg.ok ? 'ok' : 'error'}`} role={msg.ok ? 'status' : 'alert'} aria-live="polite">
            {msg.text}
          </div>
        )}
      </Section>
    </div>
  )
}

function OverlayTab({ ctx, snap }: { ctx: Ctx; snap: AppSnapshot }) {
  const o = ctx.settings.overlay
  const [confirmScreenOff, setConfirmScreenOff] = useState(false)
  useEffect(() => {
    if (!confirmScreenOff) return
    const id = setTimeout(() => setConfirmScreenOff(false), 5000)
    return () => clearTimeout(id)
  }, [confirmScreenOff])
  return (
    <div className="col" style={{ gap: 16 }}>
      <Section
        title={t('Окно подсказок')}
        aside={
          <button className="btn sm" onClick={() => void api.overlay.toggle()}>
            {t('Показать / скрыть')}
          </button>
        }
      >
        <div className="grid2">
          <label className="field">
            <span>{t('Непрозрачность фона: {v}%', { v: Math.round(o.opacity * 100) })}</span>
            <input
              type="range"
              min={0.15}
              max={1}
              step={0.02}
              value={o.opacity}
              onChange={(e) => void ctx.patch({ overlay: { opacity: Number(e.target.value) } })}
            />
            <span className="small faint">{t('Фон окна подсказок просвечивает, текст остаётся чётким. 100% — непрозрачный.')}</span>
          </label>
          <label className="field">
            <span>{t('Размер шрифта: {v}%', { v: Math.round(o.fontScale * 100) })}</span>
            <input
              type="range"
              min={0.8}
              max={1.8}
              step={0.05}
              value={o.fontScale}
              onChange={(e) => void ctx.patch({ overlay: { fontScale: Number(e.target.value) } })}
            />
          </label>
          <label className="field">
            <span>{t('Ширина окна подсказок: {v} px', { v: o.width ?? o.bounds?.width ?? 460 })}</span>
            <input
              type="range"
              min={340}
              max={760}
              step={10}
              value={o.width ?? o.bounds?.width ?? 460}
              onChange={(e) => void ctx.patch({ overlay: { width: Number(e.target.value) } })}
            />
          </label>
          <label className="field">
            <span>{t('Тема')}</span>
            <select className="input" value={o.theme} onChange={(e) => void ctx.patch({ overlay: { theme: e.target.value as 'dark' | 'light' } })}>
              <option value="dark">{t('Тёмная')}</option>
              <option value="light">{t('Светлая')}</option>
            </select>
          </label>
          <label className="field">
            <span>{t('Язык интерфейса')}</span>
            <UiLangSelect value={ctx.settings.uiLang} onChange={(l) => void ctx.patch({ uiLang: l })} />
          </label>
        </div>
        <Toggle on={o.pinned} onChange={(v) => void ctx.patch({ overlay: { pinned: v } })} label={t('Поверх всех окон')} />
        <div className="col" style={{ gap: 8 }}>
          <Toggle
            on={(o.autoHideMin ?? 0) > 0}
            onChange={(v) => void ctx.patch({ overlay: { autoHideMin: v ? 3 : 0 } })}
            label={t('Автоматически скрывать окно подсказок')}
            hint={t('Если выключено, окно остаётся открытым, пока вы не скроете его вручную.')}
          />
          {(o.autoHideMin ?? 0) > 0 && (
            <label className="field" style={{ maxWidth: 260 }}>
              <span>{t('Скрывать через (без новых ответов)')}</span>
              <select
                className="input"
                value={o.autoHideMin ?? 3}
                onChange={(e) => void ctx.patch({ overlay: { autoHideMin: Number(e.target.value) } })}
              >
                {[1, 2, 3, 5, 10, 15].map((m) => (
                  <option key={m} value={m}>
                    {t('Через {m} мин', { m })}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <Toggle
          on={ctx.settings.autoAnswer}
          onChange={(v) => void ctx.patch({ autoAnswer: v })}
          label={t('Отвечать автоматически на распознанный вопрос')}
          hint={t(
            'Выключено — ответ по кнопке/горячей клавише: дешевле и предсказуемее. Сомнительные реплики всегда показываются как «Возможный вопрос» без генерации.'
          )}
        />
        <div className="small muted">
          {t('Окно перетаскивается за верхнюю полосу и меняет размер за края. Положение и монитор запоминаются. Окно никогда не забирает фокус клавиатуры.')}
        </div>
      </Section>

      <Section title={t('Защита от демонстрации экрана')}>
        <Toggle
          on={o.protect}
          onChange={(v) => void ctx.patch({ overlay: { protect: v } })}
          label={t('Скрывать окно подсказок из захвата экрана')}
          hint={t('Статус: {label}', { label: snap.status.protection.label })}
        />
        <div className="banner small">
          {isMac
            ? t('Это системный флаг macOS (NSWindowSharingNone), и программы на ScreenCaptureKit могут его не учитывать. Он')
            : t('Это системный флаг Windows (SetWindowDisplayAffinity, WDA_EXCLUDEFROMCAPTURE). Он')}{' '}
          <b>{t('не гарантирует')}</b>{' '}
          {t('невидимость: разные программы захватывают экран по-разному, и мы не обходим средства контроля. Режим тренировки работает полноценно без него.')}
        </div>
        <div className="col small">
          <b>{t('Как проверить у себя (2 минуты):')}</b>
          <ol style={{ margin: 0, paddingLeft: 18 }}>
            <li>{t('Откройте подсказки (оверлей) поверх окна.')}</li>
            <li>{t('Начните демонстрацию экрана в Zoom/Meet/Teams или OBS.')}</li>
            <li>{t('Посмотрите на результат со второго устройства/второго аккаунта или в окне предпросмотра OBS.')}</li>
            <li>{t('Оверлей не виден — защита работает для этого способа захвата. Виден — не полагайтесь на неё.')}</li>
          </ol>
          <div className="faint">
            {isMac
              ? t('На macOS ни один способ захвата нами не проверен — проверьте сами по шагам выше.')
              : t(
                  'Проверено автоматически: захват экрана Chromium (Electron desktopCapturer) — окно исключается. Не проверено: Zoom, Teams, Meet, OBS Game/Window Capture, RDP — проверьте сами по шагам выше.'
                )}
          </div>
        </div>
        <Toggle
          on={ctx.settings.window.protectFromCapture}
          onChange={(v) => void ctx.patch({ window: { protectFromCapture: v } })}
          label={t('Скрывать из захвата и главное окно, и выбор области')}
          hint={
            isMac
              ? t(
                  'Тот же системный флаг. Если на звонке попросят показать экран, окна Pragma могут не попасть в поток — но вы их видите. Не гарантия: зависит от программы захвата.'
                )
              : t(
                  'Тот же флаг Windows. Если на звонке попросят показать экран, окна Pragma не попадут в поток — но вы их видите. Не гарантия: зависит от программы захвата.'
                )
          }
        />
      </Section>

      <Section title={t('Двуязычные подсказки и защита')}>
        <Toggle
          on={ctx.settings.bilingualUaHint}
          onChange={(v) => {
            void ctx.patch({ bilingualUaHint: v })
            void api.profiles.list().then((list) => {
              const curProfile = list.find((p) => p.id === ctx.settings.activeProfileId)
              if (curProfile && curProfile.bilingualUa !== v) {
                void api.profiles.upsert({ ...curProfile, bilingualUa: v })
              }
            })
          }}
          label={t('Показывать краткий перевод / подсказку для себя (🇺🇦)')}
          hint={t('В конце короткого ответа модель добавит строку 🇺🇦 с сутью на украинском, даже если отвечать нужно на словацком или английском.')}
        />
        <div className="col" style={{ gap: 8 }}>
          <Toggle
            on={ctx.settings.screenAwareDefense}
            onChange={(v) => {
              if (v) {
                setConfirmScreenOff(false)
                void ctx.patch({ screenAwareDefense: true, consent: { screen: true } })
              } else {
                setConfirmScreenOff(true)
              }
            }}
            label={t('Прикреплять снимок экрана к голосовым вопросам автоматически')}
            hint={t('Включено по умолчанию: модель видит экран и сверяет код с документами. Для отключения нужно подтверждение.')}
          />
          {confirmScreenOff && ctx.settings.screenAwareDefense && (
            <div className="banner warn small row wrap" role="alert" style={{ gap: 8 }}>
              <span className="grow">{t('Без автоскриншота вопросы о коде без номера строки не увидят экран. Отключить?')}</span>
              <button
                className="btn danger sm"
                onClick={() => {
                  setConfirmScreenOff(false)
                  void ctx.patch({ screenAwareDefense: false })
                }}
              >
                {t('Да, отключить')}
              </button>
              <button className="btn sm ghost" onClick={() => setConfirmScreenOff(false)}>
                {t('Отмена')}
              </button>
            </div>
          )}
        </div>
      </Section>

      <Section title={t('Окно и трей')}>
        <Toggle
          on={ctx.settings.window.minimizeToTray}
          onChange={(v) => void ctx.patch({ window: { minimizeToTray: v } })}
          label={t('Сворачивать в трей при закрытии и сворачивании')}
          hint={t('Окно прячется в значок рядом с часами, приложение и сессия продолжают работать. Полный выход — через меню значка в трее.')}
        />
        <Toggle
          on={ctx.settings.window.hideTrayIcon}
          onChange={(v) => void ctx.patch({ window: { hideTrayIcon: v } })}
          label={t('Скрывать значок в трее')}
          hint={t('Убирает иконку Pragma возле часов. Окно можно вернуть или закрыть через горячие клавиши и Диспетчер задач.')}
        />
        <Toggle
          on={ctx.settings.window.panicQuits}
          onChange={(v) => void ctx.patch({ window: { panicQuits: v } })}
          label={t('Аварийная остановка полностью закрывает приложение')}
          hint={t(
            'По умолчанию аварийная остановка только глушит захват и прячет подсказки, а приложение остаётся в трее. С этой опцией — приложение полностью завершается (процесса не остаётся).'
          )}
        />
      </Section>
    </div>
  )
}

function shortcutProblem(accel: string, r: Exclude<ShortcutResult, { ok: true }>): string {
  const keys = pretty(accel)
  if (r.reason === 'duplicate' && r.other) return t('Сочетание {keys} уже назначено на «{action}». Выберите другое.', { keys, action: t(SHORTCUT_LABEL[r.other]) })
  if (r.reason === 'busy') return t('Сочетание {keys} занято системой или другой программой, прежняя клавиша осталась. Выберите другое.', { keys })
  return t('Сочетание {keys} нельзя использовать как глобальное, прежняя клавиша осталась. Выберите другое.', { keys })
}

function ShortcutsTab({ ctx }: { ctx: Ctx }) {
  const [rec, setRec] = useState<ShortcutAction | null>(null)
  const [recError, setRecError] = useState<string | null>(null)
  const [diag] = useAsync(() => api.diagnostics(), [ctx.settings.shortcuts])
  const conflicts = diag?.checks.find((c) => c.id === 'shortcuts')
  return (
    <Section title={t('Глобальные горячие клавиши')}>
      <div className="small muted">
        {isMac
          ? t('Работают из любой программы (IDE, Zoom, OBS) и не перехватывают остальной ввод. Нажмите «Изменить», затем сочетание с ⌃, ⌥, ⇧ или ⌘.')
          : t('Работают из любой программы (IDE, Zoom, OBS) и не перехватывают остальной ввод. Нажмите «Изменить», затем сочетание с Ctrl/Alt/Shift.')}
      </div>
      {recError && <div className="banner warn small">{recError}</div>}
      {conflicts && <div className={`banner small ${conflicts.ok ? 'ok' : 'warn'}`}>{conflicts.detail}</div>}
      {!isMac && (
        <div className="row wrap small" style={{ gap: 8 }}>
          <span className="muted">{t('Клавиши прокрутки подсказок:')}</span>
          <button
            className={`chip ${ctx.settings.shortcuts.scrollUp === 'Control+Alt+Up' ? 'accent' : ''}`}
            onClick={async () => {
              setRecError(null)
              const r1 = await api.setShortcut('scrollUp', 'Control+Alt+Up')
              if (!r1.ok) return setRecError(shortcutProblem('Control+Alt+Up', r1))
              const r2 = await api.setShortcut('scrollDown', 'Control+Alt+Down')
              if (!r2.ok) setRecError(shortcutProblem('Control+Alt+Down', r2))
            }}
          >
            Ctrl+Alt+↑ / ↓
          </button>
          <button
            className={`chip ${ctx.settings.shortcuts.scrollUp === 'Control+Alt+PageUp' ? 'accent' : ''}`}
            onClick={async () => {
              setRecError(null)
              const r1 = await api.setShortcut('scrollUp', 'Control+Alt+PageUp')
              if (!r1.ok) return setRecError(shortcutProblem('Control+Alt+PageUp', r1))
              const r2 = await api.setShortcut('scrollDown', 'Control+Alt+PageDown')
              if (!r2.ok) setRecError(shortcutProblem('Control+Alt+PageDown', r2))
            }}
          >
            Ctrl+Alt+PgUp / PgDn
          </button>
        </div>
      )}
      <div className="col" style={{ gap: 6 }}>
        {(Object.keys(SHORTCUT_LABEL) as ShortcutAction[]).map((a) => (
          <div key={a} className="row">
            <span className="grow">{t(SHORTCUT_LABEL[a])}</span>
            {rec === a ? (
              <input
                className="input"
                style={{ width: 220 }}
                autoFocus
                readOnly
                placeholder={t('Нажмите сочетание…')}
                onBlur={() => {
                  setRec(null)
                  setRecError(null)
                }}
                onKeyDown={(e) => {
                  e.preventDefault()
                  if (e.key === 'Escape') {
                    setRec(null)
                    setRecError(null)
                    return
                  }
                  const acc = toAccelerator(e.nativeEvent)
                  if (!acc) return
                  void api.setShortcut(a, acc).then((r) => {
                    if (r.ok) {
                      setRec(null)
                      setRecError(null)
                    } else setRecError(shortcutProblem(acc, r))
                  })
                }}
              />
            ) : (
              <kbd style={{ minWidth: 160, textAlign: 'center' }}>{pretty(ctx.settings.shortcuts[a])}</kbd>
            )}
            <button className="btn sm" onClick={() => setRec(a)}>
              {t('Изменить')}
            </button>
          </div>
        ))}
      </div>
    </Section>
  )
}

function PrivacyTab({ ctx }: { ctx: Ctx }) {
  const c = ctx.settings.consent
  const set = (k: keyof typeof c, v: boolean) => void ctx.patch({ consent: { [k]: v, acceptedAt: Date.now() } })
  const [msg, setMsg] = useState<string | null>(null)
  return (
    <div className="col" style={{ gap: 16 }}>
      <Section title={t('Разрешения')}>
        <Toggle on={c.mic} onChange={(v) => set('mic', v)} label={t('Захват микрофона')} />
        <Toggle on={c.system} onChange={(v) => set('system', v)} label={t('Захват системного звука (голос собеседника)')} />
        <Toggle
          on={c.screen}
          onChange={(v) => set('screen', v)}
          label={t('Снимки экрана по моей команде')}
          hint={t('Никогда не делаются автоматически и не отправляются без подтверждения.')}
        />
        <Toggle
          on={c.cloud}
          onChange={(v) => set('cloud', v)}
          label={t('Отправка текста облачным провайдерам')}
          hint={t('Нужно для OpenAI / Anthropic / Gemini / AnyModel. Для Ollama не требуется.')}
        />
        <Toggle on={c.history} onChange={(v) => set('history', v)} label={t('Сохранять историю сессий на этом компьютере')} />
        <div className="small muted">{t('Телеметрии нет: приложение ничего не отправляет своим разработчикам.')}</div>
      </Section>
      <Section title={t('Офлайн-режим')}>
        <Toggle
          on={ctx.settings.offline}
          onChange={(v) => void ctx.patch({ offline: v })}
          label={t('Работать без интернета')}
          hint={t('Блокирует все внешние адреса на уровне приложения. Работают только локальные модели (Ollama, LM Studio) и локальное распознавание.')}
        />
      </Section>
      <Section title={t('Данные')}>
        <div className="small">
          {t('История, транскрипты и индексы документов лежат в SQLite в')}{' '}
          <span className="mono">{isMac ? '~/Library/Application Support/Pragma-Copilot' : '%APPDATA%\\Pragma-Copilot'}</span>
          {isMac
            ? t('. Ключи — в отдельном файле, зашифрованном macOS (Связка ключей). Сырое аудио не сохраняется.')
            : t('. Ключи — в отдельном файле, зашифрованном Windows (DPAPI). Сырое аудио не сохраняется.')}
        </div>
        <div className="small muted">
          {t(
            'Важно: то, что приложение не шлёт данные своим серверам, не значит, что данные не уходят провайдеру модели. Облачный провайдер получает текст вопроса и выбранный контекст по своей политике данных.'
          )}
        </div>
        <div className="row">
          <button
            className="btn danger"
            onClick={async () => {
              await api.history.removeAll()
              setMsg(t('История и журнал диагностики удалены.'))
            }}
          >
            {t('Удалить всю историю')}
          </button>
          {msg && <span className="small">{msg}</span>}
        </div>
        <div className="small muted">
          {t('Ответственность за допустимость записи и AI-подсказок в конкретном интервью/встрече — на пользователе. Сообщайте участникам о записи.')}
        </div>
      </Section>
    </div>
  )
}

function UsageTab({ ctx, snap }: { ctx: Ctx; snap: AppSnapshot }) {
  const b = ctx.settings.budget
  const roles = Object.values(ctx.settings.roles).filter(Boolean) as { providerId: string; model: string }[]
  const uniq = [...new Map(roles.map((r) => [`${r.providerId}/${r.model}`, r])).values()]
  const num = (v: string) => (v.trim() === '' ? null : Number(v))
  return (
    <div className="col" style={{ gap: 16 }}>
      <Section title={t('Лимиты')}>
        <div className="grid2">
          <label className="field">
            <span>{t('Максимум $ за сессию (пусто — без лимита)')}</span>
            <input
              className="input"
              type="number"
              min={0}
              step={0.1}
              value={b.perSessionUsd ?? ''}
              onChange={(e) => void ctx.patch({ budget: { perSessionUsd: num(e.target.value) } })}
            />
          </label>
          <label className="field">
            <span>{t('Максимум $ в день')}</span>
            <input
              className="input"
              type="number"
              min={0}
              step={0.5}
              value={b.perDayUsd ?? ''}
              onChange={(e) => void ctx.patch({ budget: { perDayUsd: num(e.target.value) } })}
            />
          </label>
          <label className="field">
            <span>{t('Запросов в минуту')}</span>
            <input
              className="input"
              type="number"
              min={1}
              value={b.requestsPerMinute}
              onChange={(e) => void ctx.patch({ budget: { requestsPerMinute: Number(e.target.value) } })}
            />
          </label>
          <label className="field">
            <span>{t('Одновременных запросов')}</span>
            <input
              className="input"
              type="number"
              min={1}
              max={6}
              value={b.maxConcurrent}
              onChange={(e) => void ctx.patch({ budget: { maxConcurrent: Number(e.target.value) } })}
            />
          </label>
        </div>
        <div className="small muted">
          {t(
            'При достижении лимита платные запросы останавливаются до вашего подтверждения. Провайдер сам не переключается. Локальные модели лимитом $ не ограничиваются.'
          )}
        </div>
      </Section>
      <Section title={t('Цены моделей')}>
        <div className="small muted">
          {t('Цены меняются — впишите актуальные с сайта провайдера ($ за 1 млн токенов). Без цены расход показывается как «Цена неизвестна», а не $0.')}
        </div>
        {uniq.map((r) => {
          const key = `${r.providerId}/${r.model}`
          const p = ctx.settings.pricing[key]
          return (
            <div key={key} className="row">
              <span className="grow mono small">{r.model}</span>
              <input
                className="input"
                style={{ width: 120 }}
                type="number"
                min={0}
                step={0.01}
                placeholder={t('вход')}
                value={p?.inputPerMTok ?? ''}
                onChange={(e) => void ctx.patch({ pricing: { [key]: { inputPerMTok: Number(e.target.value), outputPerMTok: p?.outputPerMTok ?? 0 } } })}
              />
              <input
                className="input"
                style={{ width: 120 }}
                type="number"
                min={0}
                step={0.01}
                placeholder={t('выход')}
                value={p?.outputPerMTok ?? ''}
                onChange={(e) => void ctx.patch({ pricing: { [key]: { inputPerMTok: p?.inputPerMTok ?? 0, outputPerMTok: Number(e.target.value) } } })}
              />
            </div>
          )
        })}
        {!uniq.length && <div className="muted small">{t('Сначала выберите модели на вкладке «Провайдеры».')}</div>}
      </Section>
      <Section title={t('Текущая сессия')}>
        <div className="small">
          {t('Запросов: {requests} · расход: {usd}', { requests: snap.cost.requests, usd: snap.cost.usd == null ? '—' : `$${snap.cost.usd.toFixed(4)}` })}
          {snap.cost.unknownPriced > 0 && t(' · без цены: {unknownPriced}', { unknownPriced: snap.cost.unknownPriced })}
        </div>
      </Section>
    </div>
  )
}

function DiagnosticsTab({ ctx }: { ctx: Ctx }) {
  const [rep, setRep] = useState<DiagReport | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [log, reloadLog] = useAsync(() => api.diagLog(), [])
  const [upd, setUpd] = useState<UpdateStatus | null>(null)
  const [updBusy, setUpdBusy] = useState(false)
  useEffect(() => {
    void api.updater.status().then(setUpd).catch(() => {})
    return km.onUpdater(setUpd)
  }, [])
  const checkUpdate = async () => {
    setUpdBusy(true)
    try {
      setUpd(await api.updater.check())
    } finally {
      setUpdBusy(false)
    }
  }
  const run = async () => {
    setBusy(true)
    setErr(null)
    try {
      setRep(await api.diagnostics())
      reloadLog()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="col" style={{ gap: 16 }}>
      <Section
        title={t('Версия и обновления')}
        aside={
          upd?.state === 'downloaded' ? (
            <button className="btn primary sm" onClick={() => void api.updater.install()}>
              {t('Перезапустить и обновить')}
            </button>
          ) : upd?.state === 'available' ? (
            <button className="btn primary sm" onClick={() => void api.updater.download()}>
              {t('Скачать обновление')}
            </button>
          ) : (
            <button className="btn sm" disabled={updBusy || upd?.state === 'checking' || upd?.state === 'downloading'} onClick={() => void checkUpdate()}>
              {updBusy || upd?.state === 'checking' ? t('Проверяю обновления…') : t('Проверить обновления')}
            </button>
          )
        }
      >
        <div className="row between wrap small">
          <span>{t('Версия {v}', { v: `${ctx.init.version}${ctx.init.build ? ` (${ctx.init.build})` : ''}` })}</span>
          <span className="muted">
            {upd?.state === 'downloaded'
              ? t('Обновление v{v} готово к установке', { v: upd.version ?? '' })
              : upd?.state === 'available'
                ? t('Доступно обновление v{v}', { v: upd.version ?? '' })
                : upd?.state === 'downloading'
                  ? t('Обновление скачивается: {p}%', { p: upd.percent ?? 0 })
                  : upd?.state === 'up_to_date'
                    ? t('Установлена последняя версия')
                    : upd?.state === 'error'
                      ? (upd.error ?? '')
                      : ''}
          </span>
        </div>
      </Section>
      <Section
        title={t('Проверка системы')}
        aside={
          <button className="btn primary" onClick={() => void run()} disabled={busy}>
            {busy ? t('Проверяю…') : t('Запустить проверку')}
          </button>
        }
      >
        <ErrorText text={err} />
        {rep?.checks.map((c) => (
          <div key={c.id} className="row" style={{ alignItems: 'flex-start' }}>
            <span className={`dot ${c.ok === true ? 'ok' : c.ok === false ? 'error' : 'warn'}`} style={{ marginTop: 6 }} />
            <div className="grow">
              <b>{c.label}</b>
              <div className="small muted">{c.detail}</div>
            </div>
            {c.id === 'ocr' && !c.ok && (
              <button
                className="btn sm"
                onClick={async () => {
                  try {
                    await api.installOcr()
                    await run()
                  } catch (e) {
                    setErr((e as Error).message)
                  }
                }}
              >
                {t('Установить OCR (≈10 МБ)')}
              </button>
            )}
          </div>
        ))}
        {!rep && (
          <div className="muted small">{t('Проверит ключи, распознавание, соединение с моделями, горячие клавиши, защиту окна, офлайн-режим и базу.')}</div>
        )}
        <ReportActions title={t('Проблема в Pragma')} />
      </Section>
      <Section title={t('Журнал (без ключей и текстов разговоров)')}>
        <div className="col mono small scroll" style={{ maxHeight: 280, gap: 2 }}>
          {log?.map((l, i) => (
            <div key={i}>
              <span className="faint">{fmtDate(l.at)}</span> {l.kind} {l.data.slice(0, 200)}
            </div>
          ))}
          {log && !log.length && <div className="muted">{t('Пусто')}</div>}
        </div>
      </Section>
    </div>
  )
}
