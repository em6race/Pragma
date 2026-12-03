import { t, tk } from '@shared/i18n'
import { pickBestModel } from '@shared/models'
import { useEffect, useState } from 'react'
import type { BenchmarkProgress, BenchmarkReport, ModelInfo, ModelRole, OmniRouteStatus, ProviderConfig, ProviderPreset } from '@shared/types'
import { api, isMac, km, type PresetInfo, type ProviderTestReport } from '../../lib/api'
import { useAsync } from '../../lib/hooks'
import type { Ctx } from '../App'
import { ErrorText, Toggle } from '../ui'

const ROLE_LABEL: Record<ModelRole, string> = {
  quick_answer: tk('Быстрый ответ (Say it, тезисы)'),
  deep_answer: tk('Подробный ответ'),
  vision: tk('Снимки экрана (vision)'),
  classification: tk('Классификация'),
  post_session_summary: tk('Итог встречи')
}

export function ProviderForm({
  presets,
  initial,
  onSaved,
  onCancel
}: {
  presets: Record<ProviderPreset, PresetInfo>
  initial?: ProviderConfig
  onSaved: (p: ProviderConfig) => void
  onCancel?: () => void
}) {
  const [preset, setPreset] = useState<ProviderPreset>(initial?.preset ?? 'ollama')
  const [label, setLabel] = useState(initial?.label ?? t(presets.ollama.label))
  const [baseUrl, setBaseUrl] = useState(initial?.baseUrl ?? presets.ollama.baseUrl)
  const [key, setKey] = useState('')
  const [allowFallback, setAllowFallback] = useState(initial?.allowFallback ?? true)
  const [timeoutMs, setTimeoutMs] = useState(initial?.timeoutMs ?? 12000)
  const [err, setErr] = useState<string | null>(null)
  const [warn, setWarn] = useState<string | null>(null)
  const info = presets[preset]

  const pick = (p: ProviderPreset) => {
    setPreset(p)
    setLabel(t(presets[p].label))
    setBaseUrl(presets[p].baseUrl)
    setTimeoutMs(p === 'ollama' || p === 'lmstudio' || p === 'custom' || p === 'omniroute' || p === 'openrouter' ? 25000 : 15000)
  }

  const save = async () => {
    setErr(null)
    try {
      const r = await api.providers.upsert(
        { id: initial?.id ?? '', label, preset, protocol: (info?.protocol as ProviderConfig['protocol']) ?? 'openai', baseUrl: baseUrl.trim(), hasKey: false, allowFallback, timeoutMs },
        key || null
      )
      setWarn(r.warning)
      setKey('')
      onSaved(r.provider)
    } catch (e) {
      setErr((e as Error).message)
    }
  }

  return (
    <div className="col">
      <div className="preset-grid">
        {(Object.keys(presets) as ProviderPreset[]).map((p) => (
          <button key={p} className={`preset ${preset === p ? 'on' : ''}`} onClick={() => pick(p)} disabled={!!initial}>
            <b>{t(presets[p].label)}</b>
            <span className="small muted">{presets[p].needsKey ? t('нужен ключ') : t('без ключа')}</span>
          </button>
        ))}
      </div>
      <div className="small muted">{t(info.note)}</div>
      <div className="grid2">
        <label className="field">
          <span>{t('Название')}</span>
          <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} />
        </label>
        <label className="field">
          <span>{t('Адрес API')}</span>
          <input className="input mono" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} />
        </label>
        <label className="field">
          <span>
            {t('API-ключ')} {initial?.hasKey ? t('(сохранён — введите новый, чтобы заменить)') : info.needsKey ? '' : t('(не обязателен)')}{' '}
            {info.keyUrl && (
              <a href="#" onClick={() => void api.open(info.keyUrl!)}>
                {t('где взять')}
              </a>
            )}
          </span>
          <input
            className="input mono"
            type="password"
            autoComplete="off"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder={initial?.hasKey ? '••••••••' : ''}
          />
        </label>
        <label className="field">
          <span>{t('Ждать первый токен, мс')}</span>
          <input className="input" type="number" min={2000} step={1000} value={timeoutMs} onChange={(e) => setTimeoutMs(Number(e.target.value))} />
        </label>
      </div>
      <Toggle
        on={allowFallback}
        onChange={setAllowFallback}
        label={t('Разрешить как запасной')}
        hint={t('Если основной провайдер недоступен (429/5xx/таймаут), запрос можно отправить сюда. Без этой галочки данные сюда не попадут.')}
      />
      <div className="small muted">
        {isMac
          ? t('Ключ шифруется macOS (Связка ключей) и не попадает в настройки, логи и экспорт.')
          : t('Ключ шифруется Windows (DPAPI) и не попадает в настройки, логи и экспорт.')}
      </div>
      <ErrorText text={err} />
      {warn && <div className="banner warn small">{warn}</div>}
      <div className="row">
        <button className="btn primary" onClick={() => void save()} disabled={!baseUrl.trim() || (info.needsKey && !key && !initial?.hasKey)}>
          {t('Сохранить')}
        </button>
        {onCancel && (
          <button className="btn ghost" onClick={onCancel}>
            {t('Отмена')}
          </button>
        )}
      </div>
    </div>
  )
}

export function ModelSelect({ providerId, value, onChange }: { providerId: string; value: string; onChange: (m: string) => void }) {
  const [models, setModels] = useState<ModelInfo[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [manual, setManual] = useState(false)
  const load = async (refresh: boolean) => {
    setErr(null)
    try {
      setModels(await api.providers.models(providerId, refresh))
    } catch (e) {
      setErr((e as Error).message)
      setModels([])
    }
  }
  useEffect(() => {
    void load(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [providerId])

  const known = models?.some((m) => m.id === value)
  return (
    <div className="col" style={{ gap: 4 }}>
      <div className="row">
        {manual || (models && !models.length) ? (
          <input
            className="input mono grow"
            aria-label={t('ID модели')}
            placeholder={t('ID модели')}
            value={value}
            onChange={(e) => onChange(e.target.value)}
          />
        ) : (
          <select className="input grow" aria-label={t('ID модели')} value={known ? value : ''} onChange={(e) => onChange(e.target.value)}>
            <option value="">{models ? t('— выберите модель —') : t('загрузка…')}</option>
            {models?.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label && m.label !== m.id ? `${m.label} (${m.id})` : m.id}
                {m.vision === true ? ' · vision' : ''}
              </option>
            ))}
          </select>
        )}
        <button className="btn sm" aria-label={t('Обновить список из API')} title={t('Обновить список из API')} onClick={() => void load(true)}>
          ↻
        </button>
        <button className="btn sm" onClick={() => setManual((v) => !v)}>
          {manual ? t('список') : t('вручную')}
        </button>
      </div>
      {err && (
        <div className="small" style={{ color: 'var(--err)' }}>
          {err}
        </div>
      )}
    </div>
  )
}

export function TestResult({ r }: { r: ProviderTestReport | null }) {
  if (!r) return null
  return (
    <div className="col small" style={{ gap: 3 }}>
      <div>
        <span className={`dot ${r.models.ok ? 'ok' : 'error'}`} style={{ display: 'inline-block', marginRight: 6 }} />
        {t('Соединение:')}{' '}
        {r.models.ok
          ? t('ок, {models} моделей, {latencyMs} мс', { models: r.models.models, latencyMs: r.models.latencyMs })
          : `${r.models.error.message}${r.models.error.detail ? ` — ${r.models.error.detail}` : ''}`}
      </div>
      {r.text && (
        <div>
          <span className={`dot ${r.text.ok ? 'ok' : 'error'}`} style={{ display: 'inline-block', marginRight: 6 }} />
          {t('Текст:')} {r.text.ok ? t('ок, первый токен {ms} мс («{sample}»)', { ms: r.text.ms, sample: r.text.sample }) : r.text.error}
        </div>
      )}
      {r.vision && (
        <div>
          <span className={`dot ${r.vision.ok ? 'ok' : 'warn'}`} style={{ display: 'inline-block', marginRight: 6 }} />
          {t('Изображение:')} {r.vision.ok ? t('ок, модель видит картинки') : t('нет — {error}. Для снимков будет локальный OCR.', { error: r.vision.error })}
        </div>
      )}
    </div>
  )
}

export function RoleRow({ ctx, role, providers }: { ctx: Ctx; role: ModelRole; providers: ProviderConfig[] }) {
  const cur = ctx.settings.roles[role]
  const [test, setTest] = useState<ProviderTestReport | null>(null)
  const [busy, setBusy] = useState(false)
  const set = (providerId: string, model: string) => void ctx.patch({ roles: { [role]: providerId ? { providerId, model } : null } })
  return (
    <div className="role-row col" style={{ gap: 6 }}>
      <div className="row">
        <b className="grow">{t(ROLE_LABEL[role])}</b>
        {cur?.model && (
          <button
            className="btn sm"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              setTest(null)
              try {
                setTest(await api.providers.test(cur.providerId, cur.model))
              } finally {
                setBusy(false)
              }
            }}
          >
            {busy ? t('Проверяю…') : t('Проверить соединение')}
          </button>
        )}
      </div>
      <div className="row wrap">
        <select className="input" style={{ flex: '0 1 240px', minWidth: 180 }} value={cur?.providerId ?? ''} onChange={(e) => set(e.target.value, '')}>
          <option value="">{t('— не использовать —')}</option>
          {providers.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
        {cur?.providerId && (
          <div className="grow" style={{ minWidth: 220 }}>
            <ModelSelect providerId={cur.providerId} value={cur.model} onChange={(m) => set(cur.providerId, m)} />
          </div>
        )}
      </div>
      <TestResult r={test} />
    </div>
  )
}

function OmniRouteCard({ ctx, onProvidersChanged }: { ctx: Ctx; onProvidersChanged: () => void }) {
  const [st, setSt] = useState<OmniRouteStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [info, setInfo] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    void api.omniroute.status().then(setSt).catch(() => {})
    return km.onOmniRoute((next) => setSt(next))
  }, [])

  const connect = async () => {
    setBusy(true)
    setErr(null)
    setInfo(null)
    try {
      const r = await api.omniroute.connect()
      setSt(r.status)
      onProvidersChanged()
      setInfo(t('OmniRoute запущен и подключён как запасной провайдер ({url}). Добавьте в его панели бесплатные/платные аккаунты.', { url: r.status.baseUrl }))
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const stop = async () => {
    setBusy(true)
    setErr(null)
    try {
      setSt(await api.omniroute.stop())
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const autoStart = !!ctx.settings.omniroute?.autoStart
  const badgeText = st?.installing
    ? t('Установка OmniRoute…')
    : st?.starting
      ? t('Запуск OmniRoute…')
      : st?.running
        ? t('Запущен · 127.0.0.1:{port}', { port: st.port })
        : st?.installed
          ? t('Установлен · остановлен')
          : t('Не установлен')

  return (
    <section className="card col" style={{ gap: 10 }}>
      <div className="row between wrap" style={{ gap: 8 }}>
        <b>{t('OmniRoute — локальный роутер моделей')}</b>
        <span className={`chip ${st?.running ? 'accent' : ''}`}>{badgeText}</span>
      </div>
      <div className="small muted">
        {t('Авто-ротация бесплатных и платных провайдеров. Устанавливается в папку данных Pragma и автоматически выключается при закрытии приложения.')}
      </div>
      <div className="row wrap" style={{ gap: 8 }}>
        {!st?.running ? (
          <button className="btn primary sm" disabled={busy || !!st?.installing || !!st?.starting} onClick={() => void connect()}>
            {st?.installing ? t('Установка OmniRoute…') : st?.starting || busy ? t('Запуск OmniRoute…') : t('Подключить и запустить OmniRoute')}
          </button>
        ) : (
          <>
            <button className="btn primary sm" disabled={busy} onClick={() => void api.omniroute.openDashboard()}>
              {t('Открыть панель (ключи / OAuth)')}
            </button>
            <button className="btn danger sm" disabled={busy} onClick={() => void stop()}>
              {t('Остановить')}
            </button>
          </>
        )}
      </div>
      <Toggle
        on={autoStart}
        onChange={(v) => void ctx.patch({ omniroute: { autoStart: v, port: ctx.settings.omniroute?.port ?? 20128 } })}
        label={t('Запускать OmniRoute вместе с Pragma и выключать при выходе')}
      />
      {(st?.installing || st?.starting) && (
        <div className="banner small mono" role="status" aria-live="polite">
          {st.installing
            ? st.installProgress ?? t('Установка OmniRoute…')
            : t('Запуск OmniRoute…')}
        </div>
      )}
      {(err || st?.error) && <div className="banner error small">{err ?? st?.error}</div>}
      {info && <div className="banner ok small">{info}</div>}
    </section>
  )
}

export function ProvidersTab({ ctx }: { ctx: Ctx }) {
  const [providers, reload] = useAsync(() => api.providers.list(), [])
  const [editing, setEditing] = useState<ProviderConfig | 'new' | null>(null)
  const [picking, setPicking] = useState(false)
  const [benchBusy, setBenchBusy] = useState(false)
  const [benchProg, setBenchProg] = useState<BenchmarkProgress | null>(null)
  const [benchReport, setBenchReport] = useState<BenchmarkReport | null>(null)
  const [benchErr, setBenchErr] = useState<string | null>(null)

  useEffect(() => km.onBenchmark((p) => setBenchProg(p)), [])

  const primaryProviderId = ctx.settings.roles.quick_answer?.providerId ?? ''

  const setPrimaryProvider = async (p: ProviderConfig) => {
    setPicking(true)
    try {
      let models: ModelInfo[] = []
      try {
        models = await api.providers.models(p.id, false)
      } catch {
        // fall back cleanly to preset best models
      }
      const quick = pickBestModel(p.preset, 'quick_answer', models)
      const deep = pickBestModel(p.preset, 'deep_answer', models) || quick
      const vision = pickBestModel(p.preset, 'vision', models) || quick
      if (quick || deep || vision) {
        await ctx.patch({
          roles: {
            ...(quick ? { quick_answer: { providerId: p.id, model: quick } } : {}),
            ...(deep ? { deep_answer: { providerId: p.id, model: deep } } : {}),
            ...(vision ? { vision: { providerId: p.id, model: vision } } : {})
          }
        })
      }
    } finally {
      setPicking(false)
    }
  }

  const runFullBenchmark = async () => {
    setBenchBusy(true)
    setBenchErr(null)
    setBenchProg(null)
    try {
      setBenchReport(await api.providers.benchmark(true))
    } catch (e) {
      setBenchErr((e as Error).message)
    } finally {
      setBenchBusy(false)
      setBenchProg(null)
    }
  }

  const autoPickRoles = async (targetList?: ProviderConfig[]) => {
    setPicking(true)
    try {
      const list = targetList ?? (await api.providers.list())
      if (!list.length) return
      const fetched = await Promise.all(
        list.map(async (p) => {
          try {
            return [p, await api.providers.models(p.id, false)] as const
          } catch {
            return [p, [] as ModelInfo[]] as const
          }
        })
      )
      const pickFor = (role: ModelRole) => {
        for (const [p, models] of fetched) {
          const m = pickBestModel(p.preset, role, models)
          if (m) return { providerId: p.id, model: m }
        }
        return null
      }
      const quick = pickFor('quick_answer')
      const deep = pickFor('deep_answer') ?? quick
      const vision = pickFor('vision') ?? quick
      if (quick || deep || vision) {
        await ctx.patch({
          roles: {
            ...(quick ? { quick_answer: quick } : {}),
            ...(deep ? { deep_answer: deep } : {}),
            ...(vision ? { vision } : {})
          }
        })
      }
    } finally {
      setPicking(false)
    }
  }

  const handleSaved = async () => {
    const prevIds = new Set((providers ?? []).map((p) => p.id))
    setEditing(null)
    reload()
    const list = await api.providers.list()
    const created = list.find((p) => !prevIds.has(p.id)) ?? list[0]
    if (!created) return
    let models: ModelInfo[] = []
    try {
      models = await api.providers.models(created.id, true)
    } catch {
      // ignore fetch failures here; pickBestModel falls back cleanly to preset fast/deep models
    }
    const r = ctx.settings.roles
    const quick = !r.quick_answer ? pickBestModel(created.preset, 'quick_answer', models) : ''
    const deep = !r.deep_answer ? pickBestModel(created.preset, 'deep_answer', models) || quick : ''
    const vision = !r.vision ? pickBestModel(created.preset, 'vision', models) || quick : ''
    if (quick || deep || vision) {
      await ctx.patch({
        roles: {
          ...(quick ? { quick_answer: { providerId: created.id, model: quick } } : {}),
          ...(deep ? { deep_answer: { providerId: created.id, model: deep } } : {}),
          ...(vision ? { vision: { providerId: created.id, model: vision } } : {})
        }
      })
    }
  }

  return (
    <div className="col" style={{ gap: 16 }}>
      <OmniRouteCard ctx={ctx} onProvidersChanged={reload} />
      <section className="card col">
        <div className="row between">
          <h2>{t('Подключённые провайдеры')}</h2>
          <button className="btn" onClick={() => setEditing('new')}>
            {t('+ Добавить')}
          </button>
        </div>
        {editing && (
          <div className="card col" style={{ gap: 8, background: 'var(--surface-2)' }}>
            {editing !== 'new' && <b>{t('Редактирование: {name}', { name: editing.label })}</b>}
            <ProviderForm
              key={editing === 'new' ? 'new' : editing.id}
              presets={ctx.init.presets}
              initial={editing === 'new' ? undefined : editing}
              onSaved={() => void handleSaved()}
              onCancel={() => setEditing(null)}
            />
          </div>
        )}
        {providers?.map((p) => (
          <div key={p.id} className="row wrap prov-row">
            <span className={`chip ${/127\.0\.0\.1|localhost/.test(p.baseUrl) ? '' : 'accent'}`}>
              {/127\.0\.0\.1|localhost/.test(p.baseUrl) ? t('локально') : t('облако')}
            </span>
            <b>{p.label}</b>
            {p.id === primaryProviderId && <span className="chip accent">{t('основной')}</span>}
            <span className="faint mono small grow ellipsis" title={p.baseUrl}>
              {p.baseUrl}
            </span>
            {p.hasKey && <span className="chip">{isMac ? t('ключ зашифрован') : t('ключ в DPAPI')}</span>}
            {p.allowFallback && <span className="chip">{t('запасной')}</span>}
            {p.id !== primaryProviderId && (
              <button className="btn sm primary" disabled={picking || benchBusy} onClick={() => void setPrimaryProvider(p)}>
                {t('Сделать основным')}
              </button>
            )}
            <button className="btn sm" onClick={() => setEditing(p)}>
              {t('Изменить')}
            </button>
            <button
              className="btn sm danger"
              onClick={async () => {
                await api.providers.remove(p.id)
                reload()
              }}
            >
              {t('Удалить')}
            </button>
          </div>
        ))}
        {providers && !providers.length && !editing && <div className="muted small">{t('Пока нет. Для работы без интернета выберите Ollama.')}</div>}
      </section>

      {!!providers?.length && (
        <section className="card col" style={{ gap: 16 }}>
          <div className="row between wrap" style={{ gap: 8 }}>
            <h2>{t('Какая модель за что отвечает')}</h2>
            <div className="row wrap" style={{ gap: 8 }}>
              <button className="btn sm primary" disabled={benchBusy || picking} onClick={() => void runFullBenchmark()}>
                {benchBusy ? t('Идёт большой тест…') : t('Большой авто-тест моделей')}
              </button>
              <button className="btn sm" disabled={picking || benchBusy} onClick={() => void autoPickRoles(providers)}>
                {t('Автоподбор моделей')}
              </button>
            </div>
          </div>
          {providers.length > 1 && (
            <div className="row wrap" style={{ gap: 6, alignItems: 'center' }}>
              <span className="small muted">{t('Основной провайдер:')}</span>
              {providers.map((p) => (
                <button
                  key={p.id}
                  className={`btn sm ${p.id === primaryProviderId ? 'primary' : ''}`}
                  disabled={picking || benchBusy || p.id === primaryProviderId}
                  onClick={() => void setPrimaryProvider(p)}
                >
                  {p.label}
                </button>
              ))}
            </div>
          )}
          {benchBusy && benchProg && (
            <div className="col" style={{ gap: 4 }}>
              <div className="small mono">
                {t('Тестирую модели: {done} / {total}', { done: benchProg.done, total: benchProg.total })}
                {benchProg.current ? ` · ${benchProg.current}` : ''}
              </div>
              <div className="meter">
                <i style={{ width: `${benchProg.total ? (benchProg.done / benchProg.total) * 100 : 10}%`, background: 'var(--info)' }} />
              </div>
            </div>
          )}
          <ErrorText text={benchErr} />
          {benchReport && (
            <div className="card col" style={{ gap: 8, background: 'var(--surface-2)' }}>
              <div className="row between wrap" style={{ gap: 8 }}>
                <b>
                  {t('Результаты теста ({passed} / {total} работают)', {
                    passed: benchReport.passedCount,
                    total: benchReport.testedCount
                  })}
                </b>
                {benchReport.bestRouter && (
                  <span className="chip accent">
                    {t('Лучший роутер: {name} ({ms} мс)', {
                      name: benchReport.bestRouter.providerLabel,
                      ms: benchReport.bestRouter.avgMs
                    })}
                  </span>
                )}
              </div>
              <div className="small muted">
                {[
                  benchReport.bestQuick && `${t('Быстрый:')} ${benchReport.bestQuick.providerLabel} / ${benchReport.bestQuick.model} (${t('{ms} мс', { ms: benchReport.bestQuick.ms ?? '?' })})`,
                  benchReport.bestDeep && `${t('Подробный:')} ${benchReport.bestDeep.providerLabel} / ${benchReport.bestDeep.model}`,
                  benchReport.bestVision && `${t('Картинки:')} ${benchReport.bestVision.providerLabel} / ${benchReport.bestVision.model}`
                ]
                  .filter(Boolean)
                  .join(' · ') || t('Ни одна из проверенных моделей сейчас не ответила')}
              </div>
              <div className="col" style={{ gap: 4, maxHeight: 240, overflow: 'auto' }}>
                {benchReport.items.map((item, idx) => (
                  <div key={`${item.providerId}:${item.model}:${idx}`} className="row between wrap small" style={{ gap: 6, padding: '3px 0', borderBottom: '1px solid var(--border)' }}>
                    <div className="row wrap grow" style={{ gap: 6, alignItems: 'center' }}>
                      <span className={`dot ${item.textOk ? 'ok' : 'error'}`} />
                      <b>{item.providerLabel}</b>
                      <span className="mono">{item.model}</span>
                      {item.textOk && item.firstTokenMs != null && <span className="faint">{t('{ms} мс', { ms: item.firstTokenMs })}</span>}
                      {item.visionOk && <span className="chip">vision</span>}
                      {!item.textOk && item.error && <span className="faint ellipsis">{item.error}</span>}
                    </div>
                    {item.textOk && (
                      <div className="row" style={{ gap: 4 }}>
                        <button
                          className="btn sm"
                          onClick={() => void ctx.patch({ roles: { quick_answer: { providerId: item.providerId, model: item.model } } })}
                        >
                          {t('Быстрый')}
                        </button>
                        <button
                          className="btn sm"
                          onClick={() => void ctx.patch({ roles: { deep_answer: { providerId: item.providerId, model: item.model } } })}
                        >
                          {t('Подробный')}
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
          <div className="small muted">{t('Список моделей берётся из API провайдера. Новую модель можно вписать вручную.')}</div>
          {(['quick_answer', 'deep_answer', 'vision'] as ModelRole[]).map((r) => (
            <RoleRow key={r} ctx={ctx} role={r} providers={providers} />
          ))}
        </section>
      )}
    </div>
  )
}
