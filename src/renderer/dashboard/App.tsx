import { useEffect, useRef, useState } from 'react'
import type { Settings, UpdateStatus } from '@shared/types'
import { api, km, type InitialState } from '../lib/api'
import { CaptureController } from '../lib/audio'
import { useAsrFeed, useSettingsFeed, useSnapshot } from '../lib/hooks'
import { setLang, t } from '@shared/i18n'
import { History } from './History'
import { Home } from './Home'
import { Live } from './Live'
import { Onboarding } from './Onboarding'
import { ProfilePage } from './ProfilePage'
import { SettingsPage } from './settings/SettingsPage'

export type Page = 'home' | 'live' | 'history' | 'profile' | 'settings'

export interface Ctx {
  init: InitialState
  settings: Settings
  patch: (p: Parameters<typeof api.patchSettings>[0]) => Promise<void>
  go: (p: Page, sub?: string) => void
}

export function App() {
  const [init, setInit] = useState<InitialState | null>(null)
  const [page, setPage] = useState<Page>('home')
  const [sub, setSub] = useState<string | undefined>()
  const snap = useSnapshot(init?.snapshot ?? null)
  const [settings, setSettings] = useSettingsFeed(init?.settings ?? null)
  const [upd, setUpd] = useState<UpdateStatus | null>(null)
  const asr = useAsrFeed(init?.asr ?? null)
  const capture = useRef(new CaptureController())
  const settingsRef = useRef<Settings | null>(null)
  settingsRef.current = settings

  useEffect(() => {
    void api.state().then((s) => {
      setInit(s)
      setSettings(s.settings)
    })
    void api.updater.status().then(setUpd).catch(() => {})
    return km.onUpdater(setUpd)
  }, [setSettings])

  useEffect(() => {
    if (!settings) return
    document.documentElement.dataset.theme = settings.overlay.theme === 'light' ? 'light' : 'dark'
  }, [settings])

  useEffect(
    () =>
      km.onCapture((m) => {
        const st = settingsRef.current
        if (!st) return
        if (m.action === 'start') {
          void capture.current.start({
            sessionId: m.sessionId,
            micDeviceId: st.audio.micDeviceId,
            systemDeviceId: st.audio.systemDeviceId,
            captureMic: st.audio.captureMic && st.consent.mic,
            captureSystem: st.audio.captureSystem && st.consent.system,
            endOfSpeech: st.audio.endOfSpeech
          })
          setPage('live')
        } else if (m.action === 'stop') void capture.current.stop()
        else if (m.action === 'cut') void capture.current.cut(m.sources, m.when).then((cut) => km.sendAudioCut(m.id, cut))
        else if (m.action === 'pause') void capture.current.pause()
        else void capture.current.resume()
      }),
    []
  )

  if (!init || !settings || !snap) return <div className="boot">Pragma…</div>

  const patch = async (p: Parameters<typeof api.patchSettings>[0]) => {
    setSettings(await api.patchSettings(p))
  }
  const go = (p: Page, s?: string) => {
    setPage(p)
    setSub(s)
  }
  const ctx: Ctx = { init, settings, patch, go }
  setLang(settings.uiLang)

  if (!settings.onboarded) return <Onboarding ctx={ctx} asr={asr} />

  const nav: [Page, string][] = [
    ['home', t('Главная')],
    ['live', t('Сессия')],
    ['history', t('История')],
    ['profile', t('Профиль и документы')],
    ['settings', t('Настройки')]
  ]

  return (
    <div className="shell">
      <aside className="side">
        <div className="brand">
          <span className="brand-mark">
            P<i />
          </span>
          <span>Pragma</span>
        </div>
        <nav>
          {nav.map(([p, label]) => (
            <button key={p} className={page === p ? 'on' : ''} onClick={() => go(p)}>
              {t(label)}
              {p === 'live' && snap.sessionId && <span className={`dot ${snap.listening ? 'ok' : 'warn'}`} />}
            </button>
          ))}
        </nav>
        <div className="grow" />
        <div className="side-foot">
          {snap.sessionId && (
            <button className="btn danger sm" onClick={() => void api.session.panic()} title={settings.shortcuts.panic}>
              {t('Аварийная остановка')}
            </button>
          )}
          <div className="faint small" title={init.build ? `v${init.version} · ${init.build}` : `v${init.version}`}>
            <div>
              v{init.version} · {settings.offline ? t('офлайн') : 'BYOK'}
            </div>
            {init.build && <div className="mono">{init.build}</div>}
          </div>
        </div>
      </aside>
      <main className="main scroll">
        {(upd?.state === 'available' || upd?.state === 'downloading' || upd?.state === 'downloaded') && (
          <div
            className={`banner small row between wrap ${upd.state === 'downloaded' ? 'ok' : ''}`}
            style={{ gap: 10, marginBottom: 14 }}
          >
            <span>
              {upd.state === 'available'
                ? t('Доступно обновление v{v}', { v: upd.version ?? '' })
                : upd.state === 'downloaded'
                  ? t('Обновление v{v} готово к установке', { v: upd.version ?? '' })
                  : t('Загружается обновление v{v}: {p}%…', { v: upd.version ?? '', p: upd.percent ?? 0 })}
            </span>
            {upd.state === 'available' && (
              <button className="btn primary sm" onClick={() => void api.updater.download()}>
                {t('Скачать обновление')}
              </button>
            )}
            {upd.state === 'downloaded' && (
              <button className="btn primary sm" onClick={() => void api.updater.install()}>
                {t('Перезапустить и обновить')}
              </button>
            )}
          </div>
        )}
        {page === 'home' && <Home ctx={ctx} snap={snap} />}
        {page === 'live' && <Live ctx={ctx} snap={snap} />}
        {page === 'history' && <History />}
        {page === 'profile' && <ProfilePage ctx={ctx} />}
        {page === 'settings' && <SettingsPage ctx={ctx} snap={snap} asr={asr} tab={sub} />}
      </main>
    </div>
  )
}
