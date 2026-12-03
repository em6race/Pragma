import { migrateAccelerator } from '@shared/shortcuts'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import type { DeepPartial, ProviderConfig, Settings, UiLang } from '@shared/types'

export const DEFAULT_SETTINGS: Settings = {
  onboarded: false,
  uiLang: 'uk',
  answerLang: 'auto',
  bilingualUaHint: true,
  outputMode: 'both',
  screenAwareDefense: true,
  offline: false,
  autoAnswer: false,
  asr: { backend: 'cpu', model: 'base', language: 'sk', vocabulary: ['WDA_EXCLUDEFROMCAPTURE', 'WASAPI', 'SQLite', 'getopt', 'pthread', 'mutex', 'sha256'], threads: 6, aiCorrection: false },
  audio: { micDeviceId: null, systemDeviceId: null, captureMic: false, captureSystem: true, endOfSpeech: 'reliable' },
  contextWindowMin: 3,
  overlay: {
    bounds: null,
    displayId: null,
    opacity: 0.94,
    fontScale: 1,
    expanded: false,
    theme: 'dark',
    protect: true,
    pinned: true,
    autoHideMin: 0
  },
  shortcuts: {
    toggleOverlay: 'Control+Alt+H',
    toggleListen: 'Control+Alt+L',
    answerNow: 'Control+Alt+Enter',
    voiceScreen: 'Control+Alt+G',
    snapRegion: 'Control+Alt+S',
    snapFast: 'F8',
    scrollUp: 'Control+Alt+Up',
    scrollDown: 'Control+Alt+Down',
    expand: 'Control+Alt+E',
    panic: 'Control+Alt+Backspace'
  },
  history: true,
  budget: { perSessionUsd: null, perDayUsd: null, requestsPerMinute: 60, maxConcurrent: 2 },
  pricing: {},
  roles: {},
  activeProfileId: 'default',
  consent: { mic: false, system: false, screen: true, cloud: false, history: true, participants: false, acceptedAt: null },
  window: { minimizeToTray: true, hideTrayIcon: false, protectFromCapture: true, panicQuits: false },
  telegram: { enabled: true, chatId: '' },
  omniroute: { autoStart: false, port: 20128 }
}

export function deepMerge<T>(base: T, patch: DeepPartial<T> | undefined): T {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return (patch ?? base) as T
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) }
  for (const [k, v] of Object.entries(patch)) {
    const cur = out[k]
    out[k] =
      v && typeof v === 'object' && !Array.isArray(v) && cur && typeof cur === 'object' && !Array.isArray(cur)
        ? deepMerge(cur, v as DeepPartial<typeof cur>)
        : v
  }
  return out as T
}

function readJson<T>(path: string): T | null {
  if (!existsSync(path)) return null
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T
  } catch {
    return null
  }
}

function writeJson(path: string, value: unknown): void {
  const tmp = path + '.tmp'
  writeFileSync(tmp, JSON.stringify(value, null, 2))
  renameSync(tmp, path)
}

export class SettingsStore {
  private current: Settings
  private providerList: ProviderConfig[]

  constructor(
    private settingsPath: string,
    private providersPath: string,
    systemLang: UiLang = 'en'
  ) {
    const file = readJson<DeepPartial<Settings>>(settingsPath)
    // A fresh install follows the OS language; an existing settings file without uiLang predates the choice and has always meant Russian.
    const merged = deepMerge({ ...DEFAULT_SETTINGS, uiLang: file ? 'ru' : systemLang }, file ?? undefined)
    if ((merged.answerLang as string) === 'uk_sk') {
      merged.answerLang = 'sk'
      merged.bilingualUaHint = true
    }
    this.current = merged
    this.providerList = readJson<ProviderConfig[]>(providersPath) ?? []
    const migrated = Object.fromEntries(Object.entries(this.current.shortcuts).map(([a, k]) => [a, typeof k === 'string' ? migrateAccelerator(k) : k]))
    if (JSON.stringify(migrated) !== JSON.stringify(this.current.shortcuts)) {
      this.current = { ...this.current, shortcuts: migrated as Settings['shortcuts'] }
      writeJson(settingsPath, this.current)
    }
  }

  get(): Settings {
    return this.current
  }

  patch(p: DeepPartial<Settings>): Settings {
    this.current = deepMerge(this.current, p)
    writeJson(this.settingsPath, this.current)
    return this.current
  }

  providers(): ProviderConfig[] {
    return this.providerList
  }

  saveProviders(list: ProviderConfig[]): void {
    this.providerList = list
    writeJson(this.providersPath, list)
  }
}
