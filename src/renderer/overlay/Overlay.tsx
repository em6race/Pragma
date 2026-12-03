import { useEffect, useMemo, useRef, useState } from 'react'
import type { AnswerEvent, AppSnapshot, ConvState, Lang, Settings } from '@shared/types'
import { api, km } from '../lib/api'
import { useSettingsFeed, useSnapshot } from '../lib/hooks'
import { setLang, t, tk } from '@shared/i18n'
import { pretty } from '../lib/keys'
import { bulletLines, Markdown, MarkdownInline } from '../lib/md'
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

function codeBlocks(text: string): string[] {
  return [...text.matchAll(/```[\w+-]*\n([\s\S]*?)```/g)].map((m) => m[1].trimEnd())
}

export function Overlay() {
  const [init, setInit] = useState<{
    snap: AppSnapshot
    settings: Settings
    version: string
    build?: string
  } | null>(null)
  useEffect(() => {
    void api.state().then((s) => setInit({ snap: s.snapshot, settings: s.settings, version: s.version, build: s.build }))
  }, [])
  const snap = useSnapshot(init?.snap ?? null)
  const [settings] = useSettingsFeed(init?.settings ?? null)
  // I set the language during render, not in an effect, so the very first frame is already in the right language.
  if (settings) setLang(settings.uiLang)
  const [tab, setTab] = useState<'answer' | 'code' | 'questions'>('answer')
  const [copied, setCopied] = useState(false)
  const body = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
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

  useEffect(() => km.onScroll((dir) => body.current?.scrollBy({ top: dir * 56, behavior: 'smooth' })), [])

  const a = snap?.answers ?? {}
  const say = a.say ?? a.screen
  const deep = a.deep
  const codes = useMemo(() => [...codeBlocks(deep?.text ?? ''), ...codeBlocks(a.screen?.text ?? '')], [deep?.text, a.screen?.text])

  const q = snap?.activeQuestion
  useEffect(() => {
    if (q?.questionId) {
      setTab('answer')
      body.current?.scrollTo({ top: 0 })
    }
  }, [q?.questionId])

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
        <select
          className="ov-lang"
          title={t('Язык речи')}
          value={settings.asr.language}
          onChange={(e) => void api.patchSettings({ asr: { language: e.target.value as 'auto' | Lang } })}
        >
          <option value="sk">SK</option>
          <option value="uk">UK</option>
          <option value="auto">Auto</option>
          <option value="ru">RU</option>
          <option value="en">EN</option>
        </select>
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

      <div className="ov-body" ref={body}>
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
              {say?.text ? (
                <div className="ov-say">
                  {say.kind === 'screen' || say.text.includes('\n') ? (
                    <Markdown text={say.text} streaming={say.status === 'streaming'} />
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
                  <Markdown text={deep.text} streaming={deep.status === 'streaming'} />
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
                  <button className="ov-link" onClick={() => void api.copy(c)}>
                    {t('Копировать')}
                  </button>
                  <pre>{c}</pre>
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
