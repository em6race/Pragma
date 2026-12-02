import { tk } from '@shared/i18n'
import type { ProviderPreset, ProviderProtocol } from '@shared/types'

export interface PresetInfo {
  label: string
  protocol: ProviderProtocol
  baseUrl: string
  needsKey: boolean
  keyUrl?: string
  note: string
}

export const PRESETS: Record<ProviderPreset, PresetInfo> = {
  openai: {
    label: 'OpenAI',
    protocol: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    needsKey: true,
    keyUrl: 'https://platform.openai.com/api-keys',
    note: tk('Текст и изображения. Данные уходят в OpenAI.')
  },
  anthropic: {
    label: 'Anthropic (Claude)',
    protocol: 'anthropic',
    baseUrl: 'https://api.anthropic.com',
    needsKey: true,
    keyUrl: 'https://platform.claude.com/settings/keys',
    note: tk('Текст и изображения. Аудио не отправляется — только распознанный текст.')
  },
  gemini: {
    label: 'Google Gemini',
    protocol: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    needsKey: true,
    keyUrl: 'https://aistudio.google.com/apikey',
    note: tk('Текст и изображения. Данные уходят в Google.')
  },
  anymodel: {
    label: 'AnyModel.org',
    protocol: 'openai',
    baseUrl: 'https://anymodel.org/v1',
    needsKey: true,
    keyUrl: 'https://anymodel.org',
    note: tk('Шлюз — отдельный получатель данных: он пересылает запрос выбранной модели.')
  },
  ollama: {
    label: tk('Ollama (локально)'),
    protocol: 'openai',
    baseUrl: 'http://127.0.0.1:11434/v1',
    needsKey: false,
    note: tk('Полностью на этом компьютере. Работает офлайн.')
  },
  lmstudio: {
    label: tk('LM Studio (локально)'),
    protocol: 'openai',
    baseUrl: 'http://127.0.0.1:1234/v1',
    needsKey: false,
    note: tk('Локальный OpenAI-совместимый сервер.')
  },
  custom: {
    label: tk('Свой endpoint (OpenAI-compatible)'),
    protocol: 'openai',
    baseUrl: 'http://127.0.0.1:8000/v1',
    needsKey: false,
    note: tk('vLLM, LiteLLM и любой совместимый сервер. Проверьте, кому уходят данные.')
  },
  openrouter: {
    label: 'OpenRouter',
    protocol: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    needsKey: true,
    keyUrl: 'https://openrouter.ai/keys',
    note: tk('Единый ключ к десяткам облачных моделей (Claude, GPT, Gemini, Llama).')
  },
  omniroute: {
    label: tk('OmniRoute (роутер)'),
    protocol: 'openai',
    baseUrl: 'http://127.0.0.1:20128/v1',
    needsKey: false,
    keyUrl: 'http://127.0.0.1:20128',
    note: tk('Локальный мульти-провайдерный шлюз (авто-ротация бесплатных и платных моделей/подписок). Запускается и выключается вместе с Pragma.')
  },
  mistral: {
    label: 'Mistral AI',
    protocol: 'openai',
    baseUrl: 'https://api.mistral.ai/v1',
    needsKey: true,
    keyUrl: 'https://console.mistral.ai/api-keys',
    note: tk('Быстрые европейские модели Mistral и Codestral для кода и текста.')
  },
  groq: {
    label: 'Groq',
    protocol: 'openai',
    baseUrl: 'https://api.groq.com/openai/v1',
    needsKey: true,
    keyUrl: 'https://console.groq.com/keys',
    note: tk('Сверхбыстрый инференс Llama/Qwen с бесплатным лимитом.')
  },
  deepseek: {
    label: 'DeepSeek',
    protocol: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    needsKey: true,
    keyUrl: 'https://platform.deepseek.com/api_keys',
    note: tk('Мощные модели DeepSeek Chat и Reasoner по низкой стоимости.')
  }
}
