import { useEffect, useMemo, useRef, useState } from 'react'
import type { AnswerEvent, AppSnapshot, ConvState, Settings } from '@shared/types'
import { api, km } from '../lib/api'
import { useSettingsFeed, useSnapshot } from '../lib/hooks'
import { setLang, t, tk } from '@shared/i18n'
import { pretty } from '../lib/keys'
import { bulletLines, Markdown, MarkdownInline } from '../lib/md'
import { extractSpokenTail, matchScreenLine, matchSpokenLine, type AutoScrollMode } from '../lib/teleprompter'
import { WaitingCard } from './WaitingCard'

const COMPACT_MIN = 120
const COMPACT_MAX = 440

const STATE_LABEL: Partial<Record<ConvState, string>> = {
  listening: tk('Слушаю…'),
  partial_transcript: tk('Слушаю…'),
  question_candidate: tk('Возможный вопрос'),
  question_confirmed: tk('Вопрос'),
  generating: tk('Генерирую…'),
  paused: tk('Пауза — захват остановлен'),
  stopped: tk('Сессия не запущена'),
  idle: tk('Сессия не запущена')
}

function provenance(a: AnswerEvent | undefined): string {
  if (!a || !a.model) return ''
  const parts = [a.model]
  if (a.firstTokenMs != null) parts.push(t('{v} с', { v: (a.firstTokenMs / 1000).toFixed(1) }))
  if (a.status === 'done') parts.push(a.usageCostUsd == null ? t('Цена неизвестна') : a.usageCostUsd === 0 ? t('локально') : `$${a.usageCostUsd.toFixed(4)}`)
  return parts.join(' · ')
}

function codeBlocks(text: string): { lang: string; code: string; lines: number }[] {
  return [...text.matchAll(/```([\w+#.-]*)\n([\s\S]*?)```/g)].map((m) => {
    const code = m[2].trimEnd()
    return { lang: m[1] || 'code', code, lines: code ? code.split('\n').length : 0 }
  })
}

function extractSections(text: string): string[] {
  const out: string[] = []
  let inFence = false
  for (const raw of text.split('\n')) {
    if (/^\s*```/.test(raw)) {
      inFence = !inFence
      continue
    }
    if (inFence) continue
    const m = /^#{1,4}\s+(.+)$/.exec(raw)
    if (m) out.push(m[1].replace(/\*\*/g, '').trim())
  }
  return out
}

function compactCodeAnswer(text: string): string {
  const withoutFences = text.replace(/```[\w+#.-]*\n[\s\S]*?```/g, () => `\n*${t('Код скрыт — см. вкладку «Код»')}*\n`)
  const out: string[] = []
  for (const line of withoutFences.split('\n')) {
    const lineMatch = /^\s*-\s*\[(\d+)\]\s*`[^`]*`\s*(?:->|→|—|-)\s*(.+)$/.exec(line)
    if (lineMatch) {
      const rest = lineMatch[2].trim()
      const uaGloss = /\(([^()]{3,})\)\s*$/.exec(rest)
      out.push(`- **[${lineMatch[1]}]** ${uaGloss ? uaGloss[1].replace(/^🇺🇦\s*/, '').trim() : rest}`)
      continue
    }
    const uaInline = /\(🇺🇦\s*([^)]+)\)/.exec(line)
    if (uaInline && /^\s*[-*•]/.test(line)) {
      out.push(`- ${uaInline[1].trim()}`)
      continue
    }
    out.push(line)
  }
  return out.join('\n')
}

export function Overlay() {
  const [init, setInit] = useState<{
    snap: AppSnapshot
    settings: Settings
    version: string
    build?: string
  } | null>(null)
  useEffect(() => {
    void api.state().then((s) => {
      setInit({ snap: s.snapshot, settings: s.settings, version: s.version, build: s.build })
      if (!s.settings.consent.screen) setAutoScroll('voice')
    })
  }, [])
  const snap = useSnapshot(init?.snap ?? null)
  const [settings] = useSettingsFeed(init?.settings ?? null)
  // I set the language during render, not in an effect, so the very first frame is already in the right language.
  if (settings) setLang(settings.uiLang)
  const [tab, setTab] = useState<'answer' | 'code' | 'questions'>('answer')
  const [compactView, setCompactView] = useState(false)
  const [secMenuOpen, setSecMenuOpen] = useState(false)
  const [autoScroll, setAutoScroll] = useState<AutoScrollMode>('screen')
  const [manualPause, setManualPause] = useState(false)
  const [copied, setCopied] = useState(false)
  const body = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const activeCursor = useRef(-1)
  const lastScreenHash = useRef<string | undefined>(undefined)
  const expandedNow = settings?.overlay.expanded ?? false
  const ready = !!(snap && settings)

  // I make compact mode follow the content so the answer is never silently cut off; expanded keeps the user's size.
  useEffect(() => {
    const el = inner.current
    if (!el || expandedNow) return
    let raf = 0
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        const b = body.current
        if (!b) return
        const pad = b.offsetHeight - b.clientHeight + parseFloat(getComputedStyle(b).paddingTop) + parseFloat(getComputedStyle(b).paddingBottom)
        const want = Math.round(Math.min(COMPACT_MAX, Math.max(COMPACT_MIN, innerHeight - b.offsetHeight + el.offsetHeight + pad)))
        if (Math.abs(want - innerHeight) > 6) void api.overlay.fit(want)
      })
    })
    ro.observe(el)
    return () => {
      ro.disconnect()
      cancelAnimationFrame(raf)
    }
  }, [expandedNow, ready])

  useEffect(() => {
    if (!settings) return
    document.documentElement.dataset.theme = settings.overlay.theme
    document.documentElement.style.setProperty('--fs', String(settings.overlay.fontScale))
    document.documentElement.style.setProperty('--bg-alpha', String(settings.overlay.opacity))
  }, [settings])

  useEffect(
    () =>
      km.onScroll((dir) => {
        setManualPause(true)
        body.current?.scrollBy({ top: dir * 56, behavior: 'smooth' })
      }),
    []
  )

  const a = snap?.answers ?? {}
  const say = a.say ?? a.screen
  const deep = a.deep
  const codes = useMemo(() => {
    const seen = new Set<string>()
    return [...codeBlocks(say?.text ?? ''), ...codeBlocks(a.screen?.text ?? ''), ...codeBlocks(deep?.text ?? '')].filter((b) => {
      if (!b.code || seen.has(b.code)) return false
      seen.add(b.code)
      return true
    })
  }, [say?.text, a.screen?.text, deep?.text])
  const sections = useMemo(() => extractSections([say?.text, deep?.text].filter(Boolean).join('\n')), [say?.text, deep?.text])
  const hasRichCode = useMemo(() => {
    const combined = [say?.text, deep?.text].filter(Boolean).join('\n')
    return sections.length >= 2 || codes.length > 0 || (combined.match(/^\s*-\s*\[\d+\]/gm)?.length ?? 0) >= 4
  }, [say?.text, deep?.text, sections.length, codes.length])
  const scrollElementIntoView = (target: HTMLElement | undefined, topRatio = 0.24) => {
    const bodyEl = body.current
    if (!bodyEl || !target) return
    const bodyRect = bodyEl.getBoundingClientRect()
    const targetRect = target.getBoundingClientRect()
    const navPad = 42
    const desiredTop = Math.max(navPad, Math.round(bodyEl.clientHeight * topRatio))
    const delta = targetRect.top - bodyRect.top - desiredTop
    if (Math.abs(delta) > 8) bodyEl.scrollBy({ top: delta, behavior: 'smooth' })
  }
  const scrollToSection = (index: number) => {
    const headings = inner.current?.querySelectorAll<HTMLElement>('h4')
    scrollElementIntoView(headings?.[index], 0.08)
  }

  const q = snap?.activeQuestion
  useEffect(() => {
    if (q?.questionId) {
      setTab('answer')
      setSecMenuOpen(false)
      setManualPause(false)
      activeCursor.current = -1
      lastScreenHash.current = undefined
      inner.current?.querySelectorAll('.ov-active-line').forEach((n) => n.classList.remove('ov-active-line'))
      body.current?.scrollTo({ top: 0 })
    }
  }, [q?.questionId])

  const spokenTail = useMemo(
    () => (snap ? extractSpokenTail(snap.segments, snap.partial.user) : ''),
    [snap?.segments, snap?.partial.user]
  )

  const clearActiveLine = () => {
    inner.current?.querySelectorAll('.ov-active-line').forEach((n) => n.classList.remove('ov-active-line'))
  }

  const collectRenderItems = (): HTMLElement[] => {
    const root = inner.current
    if (!root) return []
    return Array.from(
      root.querySelectorAll<HTMLElement>(
        '.ov-say .md li, .ov-say .md h4, .ov-say .md p, .ov-points > li, .ov-deep .md li, .ov-deep .md h4, .ov-deep .md p'
      )
    )
  }

  const applyMatchedLine = (items: HTMLElement[], matched: number | null, topRatio = 0.25) => {
    if (matched == null || !items[matched]) return
    activeCursor.current = matched
    clearActiveLine()
    const target = items[matched]
    target.classList.add('ov-active-line')
    scrollElementIntoView(target, topRatio)
  }

  // Screen teleprompter sync: polls lightweight local screen OCR when screen pixels change.
  const hasAnswerContent = Boolean(say?.text || deep?.text || a.points?.text)
  useEffect(() => {
    if (autoScroll !== 'screen' || manualPause || (expandedNow && tab !== 'answer') || !hasAnswerContent) return
    let cancelled = false
    let busy = false

    const syncOnce = async () => {
      if (cancelled || busy) return
      busy = true
      try {
        const res = await api.overlay.syncScreen(lastScreenHash.current)
        if (cancelled) return
        if (!res.ok) {
          if (res.reason === 'consent' || res.reason === 'ocr') setAutoScroll('voice')
          return
        }
        lastScreenHash.current = res.hash
        if (!res.changed) return
        const items = collectRenderItems()
        if (!items.length) return
        const matched = matchScreenLine(
          res.ocrText,
          items.map((el) => el.textContent ?? ''),
          activeCursor.current
        )
        applyMatchedLine(items, matched, 0.14)
      } finally {
        busy = false
      }
    }

    const firstTimer = setTimeout(() => void syncOnce(), 700)
    const interval = setInterval(() => void syncOnce(), 2200)
    return () => {
      cancelled = true
      clearTimeout(firstTimer)
      clearInterval(interval)
    }
  }, [autoScroll, manualPause, expandedNow, tab, hasAnswerContent, say?.text, deep?.text, compactView])

  // Voice teleprompter sync: refines or follows where the user is currently speaking in real time.
  useEffect(() => {
    if ((autoScroll !== 'voice' && autoScroll !== 'screen') || manualPause || (expandedNow && tab !== 'answer')) {
      if (autoScroll === 'off' || manualPause) clearActiveLine()
      return
    }
    if (!spokenTail) return
    const items = collectRenderItems()
    if (!items.length) return
    const matched = matchSpokenLine(
      spokenTail,
      items.map((el) => el.textContent ?? ''),
      activeCursor.current
    )
    applyMatchedLine(items, matched, 0.25)
  }, [autoScroll, manualPause, expandedNow, tab, spokenTail, say?.text, deep?.text, compactView])

  // Smooth continuous teleprompter pace for silent reading without a microphone.
  useEffect(() => {
    if (autoScroll !== 'pace' || manualPause || (expandedNow && tab !== 'answer')) return
    const el = body.current
    if (!el) return
    let raf = 0
    let last = performance.now()
    let acc = 0
    const PX_PER_SEC = 22
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      if (el.scrollTop + el.clientHeight < el.scrollHeight - 2) {
        acc += dt * PX_PER_SEC
        if (acc >= 1) {
          const step = Math.floor(acc)
          acc -= step
          el.scrollTop += step
        }
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [autoScroll, manualPause, expandedNow, tab, say?.text, deep?.text])

  // While the answer is still streaming and the user hasn't scrolled away or spoken earlier lines, gently follow new lines.
  useEffect(() => {
    if (autoScroll === 'off' || manualPause || (expandedNow && tab !== 'answer')) return
    if (say?.status !== 'streaming' && deep?.status !== 'streaming') return
    if (activeCursor.current >= 0) return
    const el = body.current
    if (!el) return
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
    if (distFromBottom < 140) {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
    }
  }, [autoScroll, manualPause, expandedNow, tab, say?.text, say?.status, deep?.text, deep?.status])

  if (!snap || !settings || !init) return null
  const expanded = settings.overlay.expanded
  const live = snap.partial.remote || snap.partial.user
  const errorAns = [a.say, a.points, a.deep, a.screen].find((x) => x?.status === 'error' || x?.status === 'blocked')
  const bullets = bulletLines(a.points?.text ?? '')
  const points = bullets.slice(0, expanded ? 12 : 8)
  const fullAnswer = [say?.text, a.points?.text, deep?.text].filter(Boolean).join('\n\n')
  const prov = provenance(say ?? a.points)
  const buildLabel = init.build ? `v${init.version} · ${init.build}` : `v${init.version}`
  const copyAnswer = () => {
    const text = window.getSelection()?.toString().trim() || fullAnswer
    if (!text) return
    void api.copy(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 1400)
  }

  const candidate = <WaitingCard snap={snap} autoAnswer={settings.autoAnswer} answerKey={settings.shortcuts.answerNow} />

  const toggleExpand = async () => {
    await api.overlay.expand(!expanded)
    await api.overlay.fit(expanded ? 230 : 560)
  }

  const showNav = hasRichCode || fullAnswer.split('\n').length >= 4 || fullAnswer.length > 220
  const cycleAutoScroll = () => {
    if (manualPause) {
      setManualPause(false)
      return
    }
    setAutoScroll((m) => {
      if (m === 'screen') return 'voice'
      if (m === 'voice') return 'pace'
      if (m === 'pace') return 'off'
      return settings.consent.screen ? 'screen' : 'voice'
    })
  }
  const autoScrollLabel = manualPause
    ? `⏸ ${t('Пауза')}`
    : autoScroll === 'screen'
      ? t('👁 Экран')
      : autoScroll === 'voice'
        ? t('🎙 Авто')
        : autoScroll === 'pace'
          ? t('▶ Суфлёр')
          : t('Автоскролл: выкл')
  const autoScrollTitle = manualPause
    ? t('Автоскролл на паузе — нажмите, чтобы продолжить')
    : autoScroll === 'screen'
      ? t('Автоскролл по снимкам экрана + речи (нажмите: Экран → Голос → Суфлёр → Выкл)')
      : autoScroll === 'voice'
        ? t('Автоскролл за вашей речью в микрофон (нажмите: Голос → Суфлёр → Выкл)')
        : autoScroll === 'pace'
          ? t('Плавный автоскролл текста без микрофона (нажмите: Суфлёр → Выкл → Голос)')
          : t('Включить автоскролл за речью')

  return (
    <div className={`ov ${expanded ? 'expanded' : ''}`}>
      <header className="ov-head">
        <span className={`dot ${snap.listening ? (snap.state === 'generating' || snap.answerPending ? 'busy' : 'ok') : snap.sessionId ? 'warn' : ''}`} />
        <span className="ov-state">{snap.answerPending ? t('Дослушиваю вопрос…') : t(STATE_LABEL[snap.state] ?? (q ? tk('Вопрос') : tk('Слушаю…')))}</span>
        {snap.status.protection.state === 'ok' && (
          <span className="ov-shield" title={snap.status.protection.label}>
            ◈
          </span>
        )}
        <span className="grow" />
        {fullAnswer && (
          <button
            className="ov-btn"
            title={t('Копировать')}
            aria-label={t('Копировать')}
            onMouseDown={(e) => e.preventDefault()}
            onClick={copyAnswer}
          >
            {copied ? '✓' : '⎘'}
          </button>
        )}
        <button className="ov-btn" title={t('Ответить сейчас')} onClick={() => void api.session.answerNow()}>
          ↵
        </button>
        <button className="ov-btn" title={t('Следующий вопрос')} onClick={() => void api.session.next()}>
          ⟳
        </button>
        <button className="ov-btn" title={expanded ? t('Свернуть') : t('Развернуть')} onClick={() => void toggleExpand()}>
          {expanded ? '▭' : '⤢'}
        </button>
        <button className="ov-btn" title={t('Скрыть')} onClick={() => void api.overlay.toggle()}>
          ×
        </button>
      </header>

      {expanded && (
        <nav className="ov-tabs">
          <button className={tab === 'answer' ? 'on' : ''} onClick={() => setTab('answer')}>
            {t('Ответить')}
          </button>
          <button className={tab === 'code' ? 'on' : ''} onClick={() => setTab('code')}>
            {t('Код')} {codes.length ? `(${codes.length})` : ''}
          </button>
          <button className={tab === 'questions' ? 'on' : ''} onClick={() => setTab('questions')}>
            {t('Последние вопросы')}
          </button>
        </nav>
      )}

      <div
        className="ov-body"
        ref={body}
        onWheel={(e) => {
          if (Math.abs(e.deltaY) >= 2) setManualPause(true)
        }}
      >
        <div ref={inner}>
          {snap.budgetBlocked && (
            <div className="ov-alert">
              {snap.budgetBlocked}
              {t('. Платные запросы остановлены.')}
              <button className="ov-link" onClick={() => void api.approveBudget()}>
                {t('Продолжить сверх лимита')}
              </button>
            </div>
          )}

          {!q && candidate}

          {tab === 'answer' || !expanded ? (
            <>
              {q && (
                <div className="ov-q" title={q.text}>
                  {q.source === 'remote' ? '❝ ' : ''}
                  {q.text}
                  {q.revision > 1 && <span className="ov-rev"> {t('· уточнено')}</span>}
                </div>
              )}
              {!q && live && <div className="ov-q faint">{live}</div>}
              {showNav && (
                <div className="ov-code-nav">
                  {hasRichCode && sections.length > 0 && (
                    <div
                      className="ov-sec-strip"
                      onWheel={(e) => {
                        if (Math.abs(e.deltaY) > 0) {
                          e.stopPropagation()
                          e.currentTarget.scrollLeft += e.deltaY
                        }
                      }}
                    >
                      {sections.map((sec, idx) => (
                        <button key={idx} className="ov-pill" title={sec} onClick={() => scrollToSection(idx)}>
                          {sec.length > 22 ? `${sec.slice(0, 21)}…` : sec}
                        </button>
                      ))}
                    </div>
                  )}
                  {hasRichCode && sections.length > 6 && (
                    <div className="ov-sec-menu-wrap">
                      <button
                        className={`ov-pill ${secMenuOpen ? 'on' : ''}`}
                        onClick={() => setSecMenuOpen((v) => !v)}
                      >
                        {t('Разделы ({n})', { n: sections.length })} ▾
                      </button>
                      {secMenuOpen && (
                        <div className="ov-sec-menu">
                          {sections.map((sec, idx) => (
                            <button
                              key={idx}
                              className="ov-sec-menu-item"
                              onClick={() => {
                                scrollToSection(idx)
                                setSecMenuOpen(false)
                              }}
                            >
                              {idx + 1}. {sec}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  <span className="grow" />
                  <button
                    className={`ov-pill ${autoScroll !== 'off' && !manualPause ? 'on' : ''}`}
                    title={autoScrollTitle}
                    onClick={cycleAutoScroll}
                  >
                    {autoScrollLabel}
                  </button>
                  {hasRichCode && (
                    <button className={`ov-pill ${compactView ? 'on' : ''}`} onClick={() => setCompactView((v) => !v)}>
                      {compactView ? t('С кодом') : t('Только 🇺🇦 / кратко')}
                    </button>
                  )}
                  {expanded && codes.length > 0 && (
                    <button className="ov-pill" onClick={() => setTab('code')}>
                      {t('Код')} ({codes.length})
                    </button>
                  )}
                  <button
                    className="ov-pill"
                    title={t('Наверх')}
                    onClick={() => {
                      setManualPause(true)
                      body.current?.scrollTo({ top: 0, behavior: 'smooth' })
                    }}
                  >
                    ↑
                  </button>
                  <button
                    className="ov-pill"
                    title={t('Вниз')}
                    onClick={() => {
                      setManualPause(true)
                      body.current?.scrollTo({ top: body.current.scrollHeight, behavior: 'smooth' })
                    }}
                  >
                    ↓
                  </button>
                </div>
              )}
              {say?.text ? (
                <div className="ov-say">
                  {say.kind === 'screen' || say.text.includes('\n') ? (
                    <Markdown text={compactView ? compactCodeAnswer(say.text) : say.text} streaming={say.status === 'streaming'} />
                  ) : (
                    <MarkdownInline text={say.text} streaming={say.status === 'streaming'} />
                  )}
                  {say.status === 'streaming' && <span className="caret" />}
                </div>
              ) : q && (a.say?.status === 'streaming' || snap.state === 'generating') ? (
                <div className="ov-say faint">…</div>
              ) : null}
              {points.length > 0 && (
                <ul className="ov-points">
                  {points.map((p, i) => (
                    <li key={i}>
                      <MarkdownInline text={p} streaming={a.points?.status === 'streaming' && i === bullets.length - 1} />
                    </li>
                  ))}
                </ul>
              )}
              {expanded && deep?.text && (
                <section className="ov-deep">
                  <Markdown text={compactView ? compactCodeAnswer(deep.text) : deep.text} streaming={deep.status === 'streaming'} />
                </section>
              )}
              {expanded && q && !deep && (
                <button className="ov-link" onClick={() => void api.session.answerNow('deep')}>
                  {t('Подробнее')} →
                </button>
              )}
              {errorAns?.error && (
                <div className="ov-alert">
                  {errorAns.error.message}
                  {errorAns.error.detail ? <span className="faint"> — {errorAns.error.detail}</span> : null}
                </div>
              )}
              {snap.notice && <div className="ov-note">{snap.notice}</div>}
              {q && candidate}
              {!q && !live && !snap.candidates.length && snap.sessionId && (
                <div className="faint ov-hint">
                  {t('Жду вопрос.')} <kbd>{pretty(settings.shortcuts.answerNow)}</kbd> {t('— ответить сразу.')}
                </div>
              )}
              {!snap.sessionId && <div className="faint ov-hint">{t('Сессия не запущена')}</div>}
            </>
          ) : tab === 'code' ? (
            codes.length ? (
              codes.map((c, i) => (
                <div key={i} className="ov-code">
                  <div className="row" style={{ gap: 8, alignItems: 'center', marginBottom: 4 }}>
                    <span className="faint small mono grow">
                      #{i + 1} · {c.lang} · {c.lines} {t('строк')}
                    </span>
                    <button className="ov-link" style={{ marginRight: 0 }} onClick={() => void api.copy(c.code)}>
                      {t('Копировать')}
                    </button>
                  </div>
                  <pre>{c.code}</pre>
                </div>
              ))
            ) : (
              <div className="faint ov-hint">{t('Код появится после «Подробнее» или снимка экрана с режимом «с кодом».')}</div>
            )
          ) : (
            <ul className="ov-recent">
              {snap.recentQuestions.map((r) => (
                <li key={r.questionId}>{r.text}</li>
              ))}
              {!snap.recentQuestions.length && <li className="faint">{t('Пока пусто')}</li>}
            </ul>
          )}
        </div>
      </div>

      <footer className="ov-foot">
        <span className="faint grow">
          {say?.status === 'streaming' && snap.walkProgress
            ? `${snap.walkProgress.docName} · ${snap.walkProgress.blockTitle ? `${snap.walkProgress.blockTitle} ` : ''}(L${snap.walkProgress.startLine}–${snap.walkProgress.endLine}/${snap.walkProgress.totalLines})`
            : prov || buildLabel}
        </span>
        {fullAnswer && (
          <button
            className="ov-link"
            style={{ marginRight: 0, fontSize: '11px', padding: 0 }}
            onMouseDown={(e) => e.preventDefault()}
            onClick={copyAnswer}
          >
            {copied ? `✓ ${t('Копировать')}` : t('Копировать')}
          </button>
        )}
        {snap.cost.unknownPriced > 0 && <span className="faint">{t('Цена неизвестна')}</span>}
        {prov && <span className="faint mono">{init.build ?? `v${init.version}`}</span>}
      </footer>
    </div>
  )
}
