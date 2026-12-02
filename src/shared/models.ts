import type { ModelInfo, ModelRole } from './types'

export const FAST_MODELS: Record<string, string[]> = {
  gemini: ['gemini-flash-lite-latest', 'gemini-3.5-flash-lite', 'gemini-2.0-flash'],
  openrouter: [
    'openai/gpt-4.1-mini',
    'google/gemma-4-26b-a4b-it:free',
    'nvidia/nemotron-3.5-super-vl:free',
    'openrouter/free',
    'google/gemma-4-31b-it:free',
    'nvidia/nemotron-3.5-lightning:free',
    'google/gemini-2.5-flash'
  ],
  omniroute: ['auto', 'gemini-flash-lite-latest', 'gpt-4.1-mini'],
  openai: ['gpt-4.1-mini', 'gpt-4o-mini', 'gpt-4.1'],
  anthropic: ['claude-3-5-haiku-latest', 'claude-sonnet-4-5'],
  mistral: ['mistral-small-latest', 'codestral-latest', 'mistral-large-latest'],
  groq: ['llama-3.1-8b-instant', 'llama-3.3-70b-versatile'],
  deepseek: ['deepseek-chat'],
  anymodel: ['google/gemini-2.5-flash', 'openai/gpt-4.1-mini']
}

export const DEEP_MODELS: Record<string, string[]> = {
  gemini: ['gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-2.5-pro', 'gemini-2.0-flash'],
  openrouter: ['anthropic/claude-sonnet-4', 'google/gemini-2.5-flash', 'openai/gpt-4.1', 'google/gemma-4-31b-it:free', 'openrouter/free'],
  omniroute: ['auto', 'claude-sonnet-4', 'gpt-4.1'],
  openai: ['gpt-4.1', 'gpt-4.1-mini', 'gpt-4o'],
  anthropic: ['claude-sonnet-4-5', 'claude-3-5-haiku-latest'],
  mistral: ['mistral-large-latest', 'codestral-latest', 'mistral-small-latest'],
  groq: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'],
  deepseek: ['deepseek-reasoner', 'deepseek-chat'],
  anymodel: ['anthropic/claude-sonnet-4', 'google/gemini-2.5-flash']
}

/** Picks the best available model for a role, preferring fast/free models for quick roles and vision-capable models for vision. */
export function pickBestModel(preset: string, role: ModelRole, available: ModelInfo[] = []): string {
  const isDeep = role === 'deep_answer' || role === 'post_session_summary'
  const preferred = (isDeep ? DEEP_MODELS[preset] : FAST_MODELS[preset]) ?? FAST_MODELS[preset] ?? []
  const pool =
    role === 'vision' && available.some((m) => m.vision === true)
      ? available.filter((m) => m.vision === true)
      : role === 'vision'
        ? available.filter((m) => m.vision !== false)
        : available
  const poolIds = new Set(pool.map((m) => m.id))

  if (pool.length) {
    const matched = preferred.find((id) => poolIds.has(id))
    if (matched) return matched
    if (!isDeep) {
      const fastCandidate = pool.find((m) => /flash|mini|haiku|instant|small|7b|8b|free/i.test(m.id))
      if (fastCandidate) return fastCandidate.id
    }
    return pool[0].id
  }
  return preferred[0] ?? ''
}
