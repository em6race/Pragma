import { t } from '@shared/i18n'
import { DEEP_MODELS, FAST_MODELS, pickBestModel } from '@shared/models'
import type { BenchmarkProgress, BenchmarkReport, ModelBenchmarkItem, ModelInfo, ModelRole, ProviderConfig, ProviderPreset, Settings } from '@shared/types'
import { isLoopbackUrl, type NetGuard } from '../net/guard'
import type { SecretStore } from '../storage/secrets'
import type { SettingsStore } from '../storage/settings'
import type { ProviderAdapter, TestResult } from './adapter'
import { createAdapter } from './factory'
import { toAppError } from './errors'
import { runStream } from './runner'
import type { ResolvedTarget } from '../session/manager'
import { solidPng } from '../util/png'

// Ollama serves '…:cloud' / '…-cloud' models from loopback but runs them on ollama.com, so the URL alone does not make them local.
export function isLocalTarget(baseUrl: string, model: string): boolean {
  return isLoopbackUrl(baseUrl) && !/[:-]cloud$/i.test(model)
}

const MODEL_TTL_MS = 10 * 60_000
const RED_PNG = solidPng(32, [220, 20, 20]).toString('base64')

export interface ProviderTestReport {
  models: TestResult
  text: { ok: boolean; ms: number | null; sample?: string; error?: string } | null
  vision: { ok: boolean; error?: string } | null
}

export class ProviderRegistry {
  private adapters = new Map<string, ProviderAdapter>()
  private modelCache = new Map<string, { at: number; models: ModelInfo[] }>()
  readonly visionOk = new Map<string, boolean>()
  /** Last real outcome per provider/model (test or live answer): I show the LLM status green only after one succeeded. */
  readonly textOk = new Map<string, boolean>()

  constructor(
    private store: SettingsStore,
    private secrets: SecretStore,
    private guard: NetGuard
  ) {}

  list(): ProviderConfig[] {
    return this.store.providers().map((p) => ({ ...p, hasKey: this.secrets.has(`provider:${p.id}`) }))
  }

  get(id: string): ProviderConfig | undefined {
    return this.list().find((p) => p.id === id)
  }

  upsert(cfg: ProviderConfig, apiKey?: string | null): ProviderConfig {
    if (apiKey) this.secrets.set(`provider:${cfg.id}`, apiKey.trim())
    const list = this.store.providers().filter((p) => p.id !== cfg.id)
    const saved = { ...cfg, hasKey: this.secrets.has(`provider:${cfg.id}`) }
    this.store.saveProviders([...list, saved])
    this.adapters.delete(cfg.id)
    this.modelCache.delete(cfg.id)
    return saved
  }

  remove(id: string): void {
    this.secrets.delete(`provider:${id}`)
    this.store.saveProviders(this.store.providers().filter((p) => p.id !== id))
    this.adapters.delete(id)
    this.modelCache.delete(id)
    const roles = { ...this.store.get().roles }
    for (const k of Object.keys(roles) as ModelRole[]) if (roles[k]?.providerId === id) roles[k] = null
    this.store.patch({ roles })
  }

  adapter(id: string): ProviderAdapter | null {
    const cfg = this.get(id)
    if (!cfg) return null
    let a = this.adapters.get(id)
    if (!a) {
      a = createAdapter({ cfg, apiKey: this.secrets.get(`provider:${id}`), fetch: this.guard.fetch })
      this.adapters.set(id, a)
    }
    return a
  }

  async models(id: string, refresh = false): Promise<ModelInfo[]> {
    const c = this.modelCache.get(id)
    if (c && !refresh && Date.now() - c.at < MODEL_TTL_MS) return c.models
    const a = this.adapter(id)
    if (!a) return []
    const models = await a.listModels(AbortSignal.timeout(15_000))
    this.modelCache.set(id, { at: Date.now(), models })
    return models
  }

  resolve(role: ModelRole, settings: Settings): ResolvedTarget | null {
    const t = settings.roles[role]
    if (!t?.model) return null
    const cfg = this.get(t.providerId)
    const adapter = cfg && this.adapter(cfg.id)
    if (!cfg || !adapter) return null
    return { cfg, model: t.model, adapter, isLocal: isLocalTarget(cfg.baseUrl, t.model) }
  }

  private pickSameProviderFallback(role: ModelRole, exclude: string, skipped: (providerId: string, model: string) => boolean): ResolvedTarget | null {
    const same = this.get(exclude)
    const sameAdapter = same && this.adapter(same.id)
    if (!same || !sameAdapter) return null
    const cached = this.modelCache.get(same.id)?.models ?? []
    const cachedIds = new Set(cached.map((m) => m.id))
    const isDeep = role === 'deep_answer' || role === 'post_session_summary'
    const preferred = (isDeep ? DEEP_MODELS[same.preset] : FAST_MODELS[same.preset]) ?? FAST_MODELS[same.preset] ?? []
    const availablePreferred = cached.length ? preferred.filter((id) => cachedIds.has(id)) : preferred
    const fastCached = cached
      .filter((m) => {
        if (role === 'vision' && m.vision === false) return false
        if (/image|imagen|aihorde|tts|whisper|embedding/i.test(m.id)) return false
        if (same.preset === 'openrouter' && /:free$/i.test(m.id)) return false
        return isDeep ? /sonnet|pro|4\.1|large|3\.5|deepseek/i.test(m.id) : /flash|mini|haiku|instant|lite/i.test(m.id)
      })
      .map((m) => m.id)
    const candidates = [...availablePreferred, ...fastCached, ...(cached.length ? [] : preferred)]
    const nextModel = candidates.find((m) => m && !skipped(same.id, m))
    return nextModel ? { cfg: same, model: nextModel, adapter: sameAdapter, isLocal: isLocalTarget(same.baseUrl, nextModel) } : null
  }

  private pickOtherProviderFallback(role: ModelRole, exclude: string, settings: Settings, skipped: (providerId: string, model: string) => boolean): ResolvedTarget | null {
    for (const r of [role, 'quick_answer', 'deep_answer'] as ModelRole[]) {
      const t = settings.roles[r]
      if (!t || t.providerId === exclude || skipped(t.providerId, t.model)) continue
      const cfg = this.get(t.providerId)
      if (cfg?.allowFallback) {
        const adapter = this.adapter(cfg.id)
        if (adapter) return { cfg, model: t.model, adapter, isLocal: isLocalTarget(cfg.baseUrl, t.model) }
      }
    }
    for (const cfg of this.list()) {
      if (cfg.id === exclude || !cfg.allowFallback) continue
      const adapter = this.adapter(cfg.id)
      if (!adapter) continue
      const cached = this.modelCache.get(cfg.id)?.models ?? []
      const pool = cached.filter((m) => !skipped(cfg.id, m.id))
      const model = pickBestModel(cfg.preset, role === 'vision' ? 'vision' : 'quick_answer', pool)
      if (model && !skipped(cfg.id, model)) {
        return { cfg, model, adapter, isLocal: isLocalTarget(cfg.baseUrl, model) }
      }
    }
    return null
  }

  /**
   * Resolves a fast replacement when a provider or model hits quota/rate-limit/errors:
   * - For model-level errors (preferSameProvider = true): tries another fast/curated model on the same provider first,
   *   then falls back to other allowFallback providers.
   * - For provider-wide failures (preferSameProvider = false): skips straight to other allowFallback providers first.
   */
  fallback(role: ModelRole, exclude: string, settings: Settings, excludeModels?: Set<string>, preferSameProvider = true): ResolvedTarget | null {
    const skipped = (providerId: string, model: string) => !!excludeModels?.has(`${providerId}/${model}`)
    if (preferSameProvider) {
      return (
        this.pickSameProviderFallback(role, exclude, skipped) ??
        this.pickOtherProviderFallback(role, exclude, settings, skipped)
      )
    }
    return (
      this.pickOtherProviderFallback(role, exclude, settings, skipped) ??
      this.pickSameProviderFallback(role, exclude, skipped)
    )
  }

  async test(id: string, model: string | null): Promise<ProviderTestReport> {
    const a = this.adapter(id)
    const cfg = this.get(id)
    if (!a || !cfg) return { models: { ok: false, error: { code: 'not_found', message: t('Провайдер не найден') } }, text: null, vision: null }
    const t0 = Date.now()
    let models: TestResult
    let list: ModelInfo[]
    try {
      list = await this.models(id, true)
      models = { ok: true, latencyMs: Date.now() - t0, models: list.length }
    } catch (e) {
      return { models: { ok: false, error: toAppError(e) }, text: null, vision: null }
    }
    if (!model) return { models, text: null, vision: null }
    // Cold-loading a local model into VRAM routinely takes 20–60 s on the first request.
    const budget = isLoopbackUrl(cfg.baseUrl) ? 120_000 : 30_000
    let text: ProviderTestReport['text']
    try {
      const r = await runStream(
        a,
        { model, messages: [{ role: 'user', content: 'Reply with exactly: OK' }], maxTokens: 64, temperature: 0 },
        AbortSignal.timeout(budget),
        { onText: () => {} },
        { timeoutMs: Math.max(cfg.timeoutMs, 20_000), retries: 1 }
      )
      text = { ok: r.text.length > 0, ms: r.firstTokenMs, sample: r.text.slice(0, 60) }
    } catch (e) {
      text = { ok: false, ms: null, error: toAppError(e).message + (toAppError(e).detail ? `: ${toAppError(e).detail}` : '') }
    }
    this.textOk.set(`${id}/${model}`, text.ok)
    let vision: ProviderTestReport['vision']
    if (list.find((m) => m.id === model)?.vision === false) {
      this.visionOk.set(`${id}/${model}`, false)
      return { models, text, vision: { ok: false, error: t('Модель без поддержки изображений — для экрана будет OCR') } }
    }
    try {
      const r = await runStream(
        a,
        {
          model,
          messages: [{ role: 'user', content: 'What is the main color of this image? One word.', images: [{ mime: 'image/png', base64: RED_PNG }] }],
          maxTokens: 64,
          temperature: 0
        },
        AbortSignal.timeout(budget),
        { onText: () => {} },
        { timeoutMs: Math.max(cfg.timeoutMs, 20_000), retries: 0 }
      )
      const ok = /red|красн|червон/i.test(r.text)
      vision = ok ? { ok } : { ok, error: t('Модель не распознала тестовое изображение («{v}»)', { v: r.text.slice(0, 40) }) }
    } catch (e) {
      vision = { ok: false, error: toAppError(e).message }
    }
    this.visionOk.set(`${id}/${model}`, vision.ok)
    return { models, text, vision }
  }

  /** Benchmarks up to 8 candidate models across all configured providers and picks best quick/deep/vision models + router. */
  async benchmarkAll(settings: Settings, onProgress?: (p: BenchmarkProgress) => void): Promise<BenchmarkReport> {
    const providers = this.list()
    const nonChat = /(embed|tts|whisper|dall-e|imagen|moderation|rerank|live|audio|veo|sora|robotics|computer-use|^aihorde\/|stable-diffusion|midjourney)/i
    const interesting = /(flash|mini|pro|sonnet|opus|gpt-4|gpt-5|claude|gemini|llama|qwen|deepseek|gemma|codestral|mistral|auto|:free)/i

    const plan: { cfg: ProviderConfig; models: string[]; infos: ModelInfo[]; fetchErr?: string }[] = []
    await Promise.all(
      providers.map(async (cfg) => {
        let infos: ModelInfo[] = []
        let fetchErr: string | undefined
        try {
          infos = await this.models(cfg.id, true)
        } catch (e) {
          fetchErr = toAppError(e).message
        }
        const availSet = new Set(infos.map((m) => m.id))
        const pool: string[] = []
        const push = (id: string | undefined) => {
          if (!id || nonChat.test(id) || pool.includes(id)) return
          if (availSet.size && !availSet.has(id)) return
          pool.push(id)
        }
        for (const r of ['quick_answer', 'deep_answer', 'vision'] as ModelRole[]) {
          const cur = settings.roles[r]
          if (cur?.providerId === cfg.id) push(cur.model)
        }
        for (const id of FAST_MODELS[cfg.preset] ?? []) push(id)
        for (const id of DEEP_MODELS[cfg.preset] ?? []) push(id)
        for (const m of infos) {
          if (pool.length >= 8) break
          if (interesting.test(m.id)) push(m.id)
        }
        if (!pool.length) {
          for (const id of (FAST_MODELS[cfg.preset] ?? []).slice(0, 3)) {
            if (id && !pool.includes(id)) pool.push(id)
          }
          for (const m of infos.slice(0, 3)) if (!nonChat.test(m.id) && !pool.includes(m.id)) pool.push(m.id)
        }
        plan.push({ cfg, models: pool.slice(0, 8), infos, fetchErr })
      })
    )

    const total = plan.reduce((n, p) => n + (p.fetchErr ? 1 : p.models.length), 0)
    let done = 0
    const emit = (current: string) => onProgress?.({ done, total, current })
    emit(providers[0]?.label ?? '')

    const items: ModelBenchmarkItem[] = []
    // Run providers concurrently, one active model probe per provider to respect per-provider RPM limits.
    await Promise.all(
      plan.map(async ({ cfg, models, infos, fetchErr }) => {
        if (fetchErr || !models.length) {
          items.push({
            providerId: cfg.id,
            providerLabel: cfg.label,
            preset: cfg.preset,
            model: models[0] ?? '—',
            textOk: false,
            firstTokenMs: null,
            visionOk: false,
            error: fetchErr ?? t('Не найдено моделей для проверки'),
            score: 0
          })
          done++
          emit(cfg.label)
          return
        }
        const a = this.adapter(cfg.id)
        if (!a) return
        const budget = isLoopbackUrl(cfg.baseUrl) ? 60_000 : 14_000
        let visionProbes = 0
        for (const model of models) {
          emit(`${cfg.label}: ${model}`)
          let textOk = false
          let firstTokenMs: number | null = null
          let error: string | undefined
          try {
            const r = await runStream(
              a,
              { model, messages: [{ role: 'user', content: 'Reply with OK' }], maxTokens: 160, temperature: 0 },
              AbortSignal.timeout(budget),
              { onText: () => {} },
              { timeoutMs: isLoopbackUrl(cfg.baseUrl) ? 45_000 : 12_000, retries: 0 }
            )
            textOk = r.text.trim().length > 0
            firstTokenMs = r.firstTokenMs ?? r.latencyMs
            if (!textOk) error = t('Модель вернула пустой ответ')
          } catch (e) {
            const ae = toAppError(e)
            error = ae.detail ? `${ae.message}: ${ae.detail}` : ae.message
          }
          this.textOk.set(`${cfg.id}/${model}`, textOk)

          let visionOk = false
          const meta = infos.find((m) => m.id === model)
          if (textOk && meta?.vision !== false && visionProbes < 3) {
            visionProbes++
            try {
              const vr = await runStream(
                a,
                {
                  model,
                  messages: [{ role: 'user', content: 'What is the main color of this image? One word.', images: [{ mime: 'image/png', base64: RED_PNG }] }],
                  maxTokens: 32,
                  temperature: 0
                },
                AbortSignal.timeout(budget),
                { onText: () => {} },
                { timeoutMs: isLoopbackUrl(cfg.baseUrl) ? 45_000 : 12_000, retries: 0 }
              )
              visionOk = /red|красн|червон|červen/i.test(vr.text)
            } catch {
              visionOk = false
            }
            this.visionOk.set(`${cfg.id}/${model}`, visionOk)
          }

          const speedBase = textOk ? Math.max(10, 10_000 - Math.min(9500, firstTokenMs ?? 5000)) : 0
          const fastBonus = textOk && /(flash-lite|8b-instant|mini|haiku|lightning|flash|auto|:free)/i.test(model) ? 400 : 0
          items.push({
            providerId: cfg.id,
            providerLabel: cfg.label,
            preset: cfg.preset,
            model,
            textOk,
            firstTokenMs,
            visionOk,
            error,
            score: speedBase + fastBonus
          })
          done++
          emit(`${cfg.label}: ${model}`)
        }
      })
    )

    items.sort((a, b) => b.score - a.score)
    const okItems = items.filter((i) => i.textOk)
    const quickPick = okItems[0] ?? null
    const deepScore = (i: ModelBenchmarkItem) => {
      const cap = /(sonnet|opus|gpt-4\.1(?!-mini)|gpt-4o(?!-mini)|gpt-5|2\.5-pro|3\.\d-pro|reasoner|large|70b|32b|31b|27b|codestral)/i.test(i.model)
        ? 3000
        : /(flash(?!-lite)|pro|mistral-small|deepseek-chat|gemma-4|gpt-4\.1-mini|gpt-4o-mini|auto)/i.test(i.model)
          ? 1600
          : 700
      return cap - Math.min(2000, Math.round((i.firstTokenMs ?? 3000) / 4))
    }
    const deepPick = [...okItems].sort((a, b) => deepScore(b) - deepScore(a))[0] ?? quickPick
    const visionPick = okItems.find((i) => i.visionOk) ?? null

    const byProv = new Map<string, { providerId: string; providerLabel: string; preset: ProviderPreset; count: number; sumMs: number }>()
    for (const i of okItems) {
      const cur = byProv.get(i.providerId) ?? { providerId: i.providerId, providerLabel: i.providerLabel, preset: i.preset, count: 0, sumMs: 0 }
      cur.count++
      cur.sumMs += i.firstTokenMs ?? 3000
      byProv.set(i.providerId, cur)
    }
    const routerPick =
      [...byProv.values()]
        .map((r) => ({
          ...r,
          avgMs: Math.round(r.sumMs / r.count),
          rank: r.count * 2000 - Math.round(r.sumMs / r.count) + (r.preset === 'omniroute' || r.preset === 'openrouter' ? 300 : 0)
        }))
        .sort((a, b) => b.rank - a.rank)[0] ?? null

    return {
      testedCount: items.length,
      passedCount: okItems.length,
      items,
      bestQuick: quickPick ? { providerId: quickPick.providerId, providerLabel: quickPick.providerLabel, model: quickPick.model, ms: quickPick.firstTokenMs } : null,
      bestDeep: deepPick ? { providerId: deepPick.providerId, providerLabel: deepPick.providerLabel, model: deepPick.model, ms: deepPick.firstTokenMs } : null,
      bestVision: visionPick
        ? { providerId: visionPick.providerId, providerLabel: visionPick.providerLabel, model: visionPick.model, ms: visionPick.firstTokenMs }
        : null,
      bestRouter: routerPick ? { providerId: routerPick.providerId, providerLabel: routerPick.providerLabel, okModels: routerPick.count, avgMs: routerPick.avgMs } : null
    }
  }
}
