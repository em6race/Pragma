import { t, tk } from '@shared/i18n'
import { useEffect, useState } from 'react'
import type { KnowledgeDoc, Profile } from '@shared/types'
import { api } from '../lib/api'
import { useAsync } from '../lib/hooks'
import type { Ctx } from './App'
import { AsrLangOptions } from './settings/AudioTab'
import { ErrorText, Toggle } from './ui'

export const PRESET_LABEL: Record<Profile['preset'], string> = {
  defense_code: tk('Защита проекта / кода'),
  defense_theory: tk('Теория / экзамен по предмету'),
  mentorship: tk('Менторство / учёба'),
  os_lab: tk('ОС / системное программирование'),
  security_lab: tk('Безопасность ПО / уязвимости'),
  hr: tk('HR / поведенческое'),
  backend: 'Backend',
  frontend: 'Frontend',
  devops: 'DevOps / SRE',
  qa: tk('QA / тестирование'),
  system_design: 'System Design',
  coding: tk('Coding-интервью'),
  meeting: tk('Рабочая встреча')
}

export const STYLE_LABEL: Record<Profile['style'], string> = {
  short: tk('Максимально коротко'),
  natural: tk('Естественно'),
  academic: tk('Академично'),
  english_b2: tk('На английском B2')
}

const KIND_LABEL: Record<KnowledgeDoc['kind'], string> = {
  code: tk('Код проекта'),
  lecture: tk('Лекции / HTML'),
  cv: tk('Отчёт / доп. материал'),
  jd: tk('Задание / условие'),
  notes: tk('Заметки')
}

export function ProfilePage({ ctx }: { ctx: Ctx }) {
  const [profiles, reload] = useAsync(() => api.profiles.list(), [ctx.settings.activeProfileId])
  const active = profiles?.find((p) => p.id === ctx.settings.activeProfileId) ?? profiles?.[0]
  const [draft, setDraft] = useState<Profile | null>(null)
  const [docs, reloadDocs] = useAsync(() => (active ? api.knowledge.list(active.id) : Promise.resolve([])), [active?.id])
  const [err, setErr] = useState<string | null>(null)
  const [warn, setWarn] = useState<string | null>(null)
  const [importing, setImporting] = useState(false)
  const [indexing, setIndexing] = useState(false)
  const [indexInfo, setIndexInfo] = useState<string | null>(null)
  const [paste, setPaste] = useState<{ kind: KnowledgeDoc['kind']; text: string } | null>(null)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    if (!active) return
    setDraft((prev) =>
      prev && prev.id === active.id
        ? prev
        : {
            ...active,
            answerLang: active.answerLang ?? ctx.settings.answerLang,
            speechLang: active.speechLang ?? ctx.settings.asr.language
          }
    )
  }, [active, ctx.settings.answerLang, ctx.settings.asr.language])

  useEffect(() => {
    setDraft((prev) =>
      prev && prev.id === ctx.settings.activeProfileId
        ? { ...prev, answerLang: ctx.settings.answerLang, speechLang: ctx.settings.asr.language }
        : prev
    )
  }, [ctx.settings.activeProfileId, ctx.settings.answerLang, ctx.settings.asr.language])

  if (!profiles || !draft) return null

  const save = async () => {
    await api.profiles.upsert({
      ...draft,
      answerLang: draft.answerLang ?? ctx.settings.answerLang,
      speechLang: draft.speechLang ?? ctx.settings.asr.language
    })
    setSaved(true)
    setTimeout(() => setSaved(false), 1500)
    reload()
  }

  const reindexDir = async (dir: string) => {
    if (!dir.trim()) return
    setErr(null)
    setIndexInfo(null)
    setIndexing(true)
    try {
      await api.profiles.upsert({
        ...draft,
        answerLang: draft.answerLang ?? ctx.settings.answerLang,
        speechLang: draft.speechLang ?? ctx.settings.asr.language,
        projectDir: dir.trim()
      })
      const res = await api.profiles.reindexCode(draft.id, dir.trim())
      setIndexInfo(t('Проиндексировано: {files} файлов · {chunks} фрагм. · {vocab} терминов в словарь ASR', {
        files: res.files,
        chunks: res.chunks,
        vocab: res.vocabCount
      }))
      reload()
      reloadDocs()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setIndexing(false)
    }
  }

  const importDoc = async (kind: KnowledgeDoc['kind']) => {
    setErr(null)
    setWarn(null)
    setImporting(true)
    try {
      const r = await api.knowledge.import(draft.id, kind)
      setWarn(r?.warning ?? null)
      reloadDocs()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setImporting(false)
    }
  }

  const folderParts = (draft.projectDir ?? '')
    .split(/[;\r\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)

  return (
    <div className="page col" style={{ gap: 16 }}>
      <div className="row between">
        <h1>{t('Профиль и документы')}</h1>
        <div className="row">
          <select
            className="input"
            aria-label={t('Профиль')}
            style={{ width: 220 }}
            value={ctx.settings.activeProfileId}
            onChange={(e) => void ctx.patch({ activeProfileId: e.target.value })}
          >
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <button
            className="btn"
            onClick={async () => {
              const p = await api.profiles.upsert({
                id: '',
                name: t('Новый профиль'),
                preset: 'defense_code',
                style: 'natural',
                notes: '',
                bilingualUa: true,
                answerLang: ctx.settings.answerLang,
                speechLang: ctx.settings.asr.language
              })
              await ctx.patch({ activeProfileId: p.id })
              reload()
            }}
          >
            {t('+ Профиль')}
          </button>
        </div>
      </div>

      <section className="card col">
        <div className="grid2">
          <label className="field">
            <span>{t('Название (например, «ОС Защита #2»)')}</span>
            <input className="input" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          </label>
          <label className="field">
            <span>{t('Режим / предмет')}</span>
            <select className="input" value={draft.preset} onChange={(e) => setDraft({ ...draft, preset: e.target.value as Profile['preset'] })}>
              {Object.entries(PRESET_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {t(v)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{t('Стиль подачи')}</span>
            <select className="input" value={draft.style} onChange={(e) => setDraft({ ...draft, style: e.target.value as Profile['style'] })}>
              {Object.entries(STYLE_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {t(v)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{t('Язык ментора (распознавание речи)')}</span>
            <select
              className="input"
              value={draft.speechLang ?? ctx.settings.asr.language}
              onChange={async (e) => {
                const next = { ...draft, speechLang: e.target.value as Profile['speechLang'] }
                setDraft(next)
                await api.profiles.upsert(next)
                reload()
              }}
            >
              <AsrLangOptions />
            </select>
          </label>
          <label className="field">
            <span>{t('Язык ответов')}</span>
            <select
              className="input"
              value={draft.answerLang ?? ctx.settings.answerLang}
              onChange={async (e) => {
                const next = { ...draft, answerLang: e.target.value as Profile['answerLang'] }
                setDraft(next)
                await api.profiles.upsert(next)
                reload()
              }}
            >
              <option value="auto">{t('Как в вопросе')}</option>
              <option value="ru">{t('Русский')}</option>
              <option value="uk">{t('Українська')}</option>
              <option value="sk">Slovenčina</option>
              <option value="en">English</option>
            </select>
          </label>
        </div>
        <div className="col" style={{ gap: 6 }}>
          <label className="small" htmlFor="pragma-project-dir">{t('Папки с кодом и заданиями (все файлы индексируются автоматически)')}</label>
          <div className="row wrap">
            <input
              id="pragma-project-dir"
              className="input grow"
              value={draft.projectDir ?? ''}
              onChange={(e) => setDraft({ ...draft, projectDir: e.target.value })}
              placeholder={t('Например: C:\\Users\\...\\OS (или несколько путей через ;)')}
            />
            <button
              className="btn sm"
              disabled={indexing}
              title={t('Заменить список на одну точную папку задания')}
              onClick={async () => {
                const picked = await api.profiles.pickProjectDir()
                if (!picked) return
                setDraft({ ...draft, projectDir: picked })
                await reindexDir(picked)
              }}
            >
              {t('Выбрать 1 папку')}
            </button>
            <button
              className="btn sm"
              disabled={indexing}
              onClick={async () => {
                const picked = await api.profiles.pickProjectDir()
                if (!picked) return
                const parts = [...folderParts]
                if (!parts.includes(picked)) parts.push(picked)
                const merged = parts.join('; ')
                setDraft({ ...draft, projectDir: merged })
                await reindexDir(merged)
              }}
            >
              {t('+ Добавить папку')}
            </button>
            <button className="btn sm primary" disabled={indexing || !(draft.projectDir ?? '').trim()} onClick={() => void reindexDir(draft.projectDir ?? '')}>
              {indexing ? t('Индексирую…') : t('Проиндексировать код')}
            </button>
          </div>
          {folderParts.length > 0 && (
            <div className="row wrap" style={{ gap: 6 }}>
              {folderParts.map((dir) => {
                const segs = dir.replace(/\\/g, '/').split('/').filter(Boolean)
                const shortLabel = segs.slice(-2).join('/') || dir
                return (
                  <span key={dir} className="chip row" style={{ gap: 6 }} title={dir}>
                    <span>{shortLabel}</span>
                    <button
                      type="button"
                      className="btn ghost sm"
                      style={{ padding: '0 4px', minHeight: 0, lineHeight: 1 }}
                      disabled={indexing}
                      aria-label={t('Удалить папку {dir}', { dir: shortLabel })}
                      onClick={async () => {
                        const next = folderParts.filter((p) => p !== dir).join('; ')
                        setDraft({ ...draft, projectDir: next })
                        if (next) await reindexDir(next)
                        else await api.profiles.upsert({ ...draft, projectDir: '' })
                      }}
                    >
                      ×
                    </button>
                  </span>
                )
              })}
            </div>
          )}
          {indexInfo && <div className="small muted" role="status" aria-live="polite">{indexInfo}</div>}
          <div className="banner warn small">
            {t('Совет для защиты: держите в профиле только 1 папку нужного задания (или имя файла открытым на экране), чтобы модель не путала похожие скрипты.')}
          </div>
        </div>
        <Toggle
          on={draft.bilingualUa ?? ctx.settings.bilingualUaHint}
          onChange={(v) => setDraft({ ...draft, bilingualUa: v })}
          label={t('Добавлять подсказку-перевод для себя на украинском (🇺🇦)')}
          hint={t('В конце ответа появится 1–2 строки сути на украинском (полезно на защите на словацком или английском).')}
        />
        <label className="field">
          <span>{t('Заметки о себе и проектах (попадают в контекст как факты, которые вы подтверждаете)')}</span>
          <textarea
            className="input"
            value={draft.notes}
            onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
            placeholder={t('Например: архитектура проекта, главные алгоритмы, какие задачи сдал…')}
          />
        </label>
        <label className="field">
          <span>{t('Свой системный промпт для предмета (необязательно)')}</span>
          <textarea
            className="input"
            value={draft.customPrompt ?? ''}
            onChange={(e) => setDraft({ ...draft, customPrompt: e.target.value })}
            placeholder={t('Например: Отвечай строго как студент TUKE на защите лабораторной по ОС, упоминай системные вызовы fork/exec/pipe…')}
          />
        </label>
        <div className="row">
          <button className="btn primary" onClick={() => void save()}>
            {t('Сохранить')}
          </button>
          {saved && <span className="small muted">{t('Сохранено')}</span>}
          <span className="grow" />
          {profiles.length > 1 && (
            <button
              className="btn danger sm"
              onClick={async () => {
                await api.profiles.remove(draft.id)
                reload()
              }}
            >
              {t('Удалить профиль')}
            </button>
          )}
        </div>
      </section>

      <section className="card col">
        <div className="col" style={{ gap: 10 }}>
          <h2>{t('Материалы профиля (код, лекции, заметки)')}</h2>
          <div className="row wrap">
            {(['lecture', 'jd', 'notes', 'cv'] as const).map((k) => (
              <button key={k} className="btn sm" disabled={importing} onClick={() => void importDoc(k)}>
                {t('+ {v} (файл)', { v: t(KIND_LABEL[k]) })}
              </button>
            ))}
            <button className="btn sm" onClick={() => setPaste({ kind: 'notes', text: '' })}>
              {t('Вставить текст')}
            </button>
          </div>
        </div>
        <div className="small muted">
          {t('PDF, DOCX, HTML (Moodle), TXT, MD. Текст извлекается и индексируется на этом компьютере. В ответ попадают только подходящие к вопросу фрагменты и строки кода.')}
        </div>
        <ErrorText text={err} />
        {warn && <div className="banner warn small" role="status" aria-live="polite">{warn}</div>}
        {paste && (
          <div className="col">
            <div className="row">
              <select
                className="input"
                style={{ width: 200 }}
                aria-label={t('Вставить текст')}
                value={paste.kind}
                onChange={(e) => setPaste({ ...paste, kind: e.target.value as KnowledgeDoc['kind'] })}
              >
                {(['lecture', 'jd', 'notes', 'cv'] as const).map((k) => (
                  <option key={k} value={k}>
                    {t(KIND_LABEL[k])}
                  </option>
                ))}
              </select>
            </div>
            <textarea
              className="input"
              style={{ minHeight: 160 }}
              value={paste.text}
              onChange={(e) => setPaste({ ...paste, text: e.target.value })}
              placeholder={t('Вставьте текст кода, задания или конспекта')}
            />
            <div className="row">
              <button
                className="btn primary sm"
                disabled={!paste.text.trim()}
                onClick={async () => {
                  await api.knowledge.addText(draft.id, paste.kind, t('{v} (вставка)', { v: t(KIND_LABEL[paste.kind]) }), paste.text)
                  setPaste(null)
                  reloadDocs()
                }}
              >
                {t('Добавить')}
              </button>
              <button className="btn sm ghost" onClick={() => setPaste(null)}>
                {t('Отмена')}
              </button>
            </div>
          </div>
        )}
        {docs?.length ? (
          <div className="col" style={{ gap: 4 }}>
            {docs.map((d) => (
              <div key={d.id} className="row small doc-row">
                <span className="chip">{t(KIND_LABEL[d.kind])}</span>
                <span className="grow">{d.name}</span>
                <span className="faint">{t('{chunks} фрагм.', { chunks: d.chunks })}</span>
                <button
                  className="btn ghost sm danger"
                  onClick={async () => {
                    await api.knowledge.remove(d.id)
                    reloadDocs()
                  }}
                >
                  {t('Удалить')}
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="banner small">{t('Материалы ещё не добавлены. Выберите папку с кодом выше или загрузите файлы задания/лекций.')}</div>
        )}
      </section>
    </div>
  )
}
