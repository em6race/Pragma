import { useEffect, useState } from 'react'
import type { AppSnapshot, SessionStartOptions, UpdateStatus } from '@shared/types'
import { api, km } from '../lib/api'
import { useAsync } from '../lib/hooks'
import { t } from '@shared/i18n'
import { pretty } from '../lib/keys'
import type { Ctx } from './App'
import { fmtDate, Status, Toggle } from './ui'

export function Home({ ctx, snap }: { ctx: Ctx; snap: AppSnapshot }) {
  const [mode, setMode] = useState<SessionStartOptions['mode']>('practice')
  const [preview] = useAsync(() => api.preview(), [ctx.settings.roles])
  const [sessions] = useAsync(() => api.history.list(), [snap.sessionId])
  const s = ctx.settings
  const [profiles, reloadProfiles] = useAsync(() => api.profiles.list(), [s.activeProfileId])
  const [upd, setUpd] = useState<UpdateStatus | null>(null)
  useEffect(() => {
    void api.updater.status().then(setUpd).catch(() => {})
    return km.onUpdater(setUpd)
  }, [])
  const st = snap.status
  const activeProfile = profiles?.find((p) => p.id === s.activeProfileId)
  const uaHintOn = s.bilingualUaHint && activeProfile?.bilingualUa !== false
  const noModel = !s.roles.quick_answer
  const noAsr = st.asr.state === 'warn' || (st.asr.state === 'error' && !snap.sessionId)
  const keys = s.shortcuts

  return (
    <div className="page col" style={{ gap: 18 }}>
      {(upd?.state === 'available' || upd?.state === 'downloading' || upd?.state === 'downloaded') && (
        <div className={`banner small row between wrap ${upd.state === 'downloaded' ? 'ok' : ''}`} style={{ gap: 10 }}>
          <span>
            {upd.state === 'downloaded'
              ? t('Обновление v{v} готово к установке', { v: upd.version ?? '' })
              : t('Доступно обновление v{v} — скачивается ({p}%)…', { v: upd.version ?? '', p: upd.percent ?? 0 })}
          </span>
          {upd.state === 'downloaded' && (
            <button className="btn primary sm" onClick={() => void api.updater.install()}>
              {t('Перезапустить и обновить')}
            </button>
          )}
        </div>
      )}
      {snap.notice && !snap.sessionId && <div className="banner warn">{snap.notice}</div>}
      <section className="hero card">
        <div className="col grow" style={{ gap: 12 }}>
          <h1>{snap.sessionId ? t('Сессия идёт') : t('Готовы к разговору?')}</h1>
          <div className="row wrap" style={{ gap: 8 }}>
            {(
              [
                ['practice', t('Тренировка')],
                ['live', t('Интервью / звонок')],
                ['tasks', t('Решение задач / тестов')],
                ['meeting', t('Встреча (только транскрипт)')]
              ] as const
            ).map(([m, label]) => (
              <button key={m} className={`chip ${mode === m ? 'accent' : ''}`} onClick={() => setMode(m)} disabled={!!snap.sessionId}>
                {t(label)}
              </button>
            ))}
          </div>
          <div className="small muted">
            {mode === 'practice'
              ? t('Вопросы можно читать вслух самому или вводить текстом — подсказки на ваш голос тоже.')
              : mode === 'live'
                ? t('Подсказки только на речь собеседника (системный звук). Ваш голос — в транскрипт и контекст.')
                : mode === 'tasks'
                  ? t('Без прослушивания речи: быстрое решение тестов и задач по снимку экрана (F8, Ctrl+Alt+S) или тексту — сразу точный ответ и пояснение.')
                  : t('Без подсказок: транскрипт встречи и вопросы сохраняются локально.')}
          </div>
          {mode !== 'meeting' && (
            <Toggle
              on={uaHintOn}
              onChange={(v) => {
                void ctx.patch({ bilingualUaHint: v })
                if (activeProfile && activeProfile.bilingualUa !== v) {
                  void api.profiles.upsert({ ...activeProfile, bilingualUa: v }).then(() => reloadProfiles())
                }
              }}
              label={t('Подсказки на украинском (🇺🇦)')}
              hint={t('Короткое пояснение сути на украинском в конце ответа, если вопрос на другом языке.')}
            />
          )}
          <div className="row wrap" style={{ gap: 10, marginTop: 4 }}>
            {snap.sessionId ? (
              <>
                <button className="btn big" onClick={() => ctx.go('live')}>
                  {t('Открыть сессию')}
                </button>
                <button className="btn big" onClick={() => void api.session.stop()}>
                  {t('Завершить')}
                </button>
              </>
            ) : (
              <>
                <button className="btn primary big" disabled={mode === 'tasks' ? noModel : noAsr && noModel} onClick={() => void api.session.start(mode)}>
                  {t('Начать сессию')}
                </button>
                {ctx.init.resumable && (
                  <button
                    className="btn big"
                    title={t('{title} · {segments} реплик', { title: ctx.init.resumable.title, segments: ctx.init.resumable.segments })}
                    onClick={() => void api.session.resume().then(() => ctx.go('live'))}
                  >
                    {t('Продолжить прошлую сессию')}
                  </button>
                )}
              </>
            )}
            <select
              className="input big"
              style={{ width: 205 }}
              value={s.activeProfileId}
              onChange={(e) => void ctx.patch({ activeProfileId: e.target.value })}
              disabled={!!snap.sessionId}
              aria-label={t('Профиль')}
            >
              {(profiles ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          {(noModel || noAsr) && (
            <div className="banner warn small">
              {noAsr && (
                <div>
                  {t('Распознавание речи не установлено.')}{' '}
                  <a href="#" onClick={() => ctx.go('settings', 'audio')}>
                    {t('Установить')}
                  </a>{' '}
                  {t('— или задавайте вопросы текстом.')}
                </div>
              )}
              {noModel && (
                <div>
                  {t('Не выбрана модель для ответов.')}{' '}
                  <a href="#" onClick={() => ctx.go('settings', 'providers')}>
                    {t('Подключить провайдера')}
                  </a>
                </div>
              )}
            </div>
          )}
        </div>
        <div className="hero-status col">
          <Status name={t('Микрофон')} st={st.mic} />
          <Status name={t('Звук собеседника')} st={st.system} />
          <Status name={t('Распознавание')} st={st.asr} />
          <Status name={t('Модель ответов')} st={st.llm} />
          <Status name={t('Изображения')} st={st.vision} />
          <Status name={t('Оверлей')} st={st.overlay} />
          <Status name={t('Защита экрана')} st={st.protection} />
          <Status name={t('Сеть')} st={st.network} />
        </div>
      </section>

      <div className="grid2">
        <section className="card col">
          <h2>{t('Что уходит провайдеру')}</h2>
          {preview?.recipients.length ? (
            <div className="col" style={{ gap: 6 }}>
              {preview.recipients.map((r) => (
                <div key={r.baseUrl} className="row small">
                  <span className={`chip ${r.local ? '' : 'accent'}`}>{r.local ? t('на этом ПК') : t('облако')}</span>
                  <b>{r.label}</b>
                  <span className="faint mono">{new URL(r.baseUrl).host}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="muted small">{t('Провайдер не выбран — никуда.')}</div>
          )}
          <ul className="small muted" style={{ margin: 0, paddingLeft: 18 }}>
            {preview?.items.map((i) => (
              <li key={i}>{i}</li>
            ))}
          </ul>
        </section>

        <section className="card col">
          <h2>{t('Горячие клавиши')}</h2>
          <div className="keys small">
            <span>{t('Показать/скрыть подсказки')}</span>
            <kbd>{pretty(keys.toggleOverlay)}</kbd>
            <span>{t('Ответить сейчас')}</span>
            <kbd>{pretty(keys.answerNow)}</kbd>
            <span>{t('Пауза / продолжить')}</span>
            <kbd>{pretty(keys.toggleListen)}</kbd>
            <span>{t('Снимок области экрана')}</span>
            <kbd>{pretty(keys.snapRegion)}</kbd>
            <span>{t('Голос + экран')}</span>
            <kbd>{pretty(keys.voiceScreen)}</kbd>
            <span>{t('Быстрый снимок экрана')}</span>
            <kbd>{pretty(keys.snapFast)}</kbd>
            <span>{t('Развернуть / подробно')}</span>
            <kbd>{pretty(keys.expand)}</kbd>
            <span>{t('Аварийная остановка')}</span>
            <kbd>{pretty(keys.panic)}</kbd>
          </div>
        </section>
      </div>

      <section className="card col">
        <div className="row between">
          <h2>{t('Последние сессии')}</h2>
          <button className="btn ghost sm" onClick={() => ctx.go('history')}>
            {t('Вся история →')}
          </button>
        </div>
        {sessions?.length ? (
          <div className="col" style={{ gap: 4 }}>
            {sessions.slice(0, 5).map((x) => (
              <div key={x.id} className="row small">
                <span className="faint" style={{ width: 110 }}>
                  {fmtDate(x.startedAt)}
                </span>
                <span className="grow">{x.title}</span>
                <span className="muted">{t('{questions} вопр.', { questions: x.questions })}</span>
                {x.status === 'interrupted' && <span className="chip">{t('прервана')}</span>}
              </div>
            ))}
          </div>
        ) : (
          <div className="muted small">
            {t('Пока нет.')} {s.history && s.consent.history ? '' : t('Сохранение истории выключено.')}
          </div>
        )}
      </section>
    </div>
  )
}
