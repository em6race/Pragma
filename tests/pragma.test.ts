import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { BudgetManager } from '../src/main/budget/budget'
import { htmlToText, scanProjectDir } from '../src/main/context/importers'
import { buildPrompt, detectLang } from '../src/main/context/prompt'
import { Bm25Index, extractCodeSlice, extractFunctionBlock, extractLineNumbers, extractProjectSymbols, retrieveKnowledge, type Chunk } from '../src/main/context/retrieval'
import type { ProviderAdapter } from '../src/main/providers/adapter'
import { fromHttp } from '../src/main/providers/errors'
import { OmniRouteManager } from '../src/main/providers/omniroute'
import { PRESETS } from '../src/main/providers/presets'
import { classify, isFunctionWalkRequest } from '../src/main/session/detector'
import { SessionManager, type ResolvedTarget } from '../src/main/session/manager'
import { Db } from '../src/main/storage/db'
import { DEFAULT_SETTINGS, deepMerge } from '../src/main/storage/settings'
import { chunkTelegramMessage, TelegramBridge, toTelegramHtml, type FetchLike } from '../src/main/telegram/bridge'
import { pickBestModel } from '../src/shared/models'
import type { ChatRequest, Profile, ProviderConfig, QuestionEvent, StreamChunk } from '../src/shared/types'

describe('Pragma defense & mentorship features', () => {
  let root: string

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'pragma-test-'))
    const src = join(root, 'src')
    mkdirSync(src, { recursive: true })
    const lines: string[] = []
    for (let i = 1; i <= 150; i++) {
      if (i === 120) lines.push('int spawn_worker(void) {')
      else if (i === 123) lines.push('  pid_t child_pid = fork();')
      else if (i === 124) lines.push('  if (child_pid == 0) execvp(argv[0], argv);')
      else lines.push(`// line ${i} placeholder`)
    }
    writeFileSync(join(src, 'worker.c'), lines.join('\n'), 'utf8')
    writeFileSync(join(root, 'README.md'), '# Project Worker\nImplements pipe and fork lifecycle.', 'utf8')
  })

  afterAll(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('indexes project directory with line numbers, ranges, and ASR vocabulary', () => {
    const res = scanProjectDir(root)
    expect(res.docs.length).toBeGreaterThanOrEqual(2)
    const worker = res.docs.find((d) => d.name.includes('worker.c'))!
    expect(worker).toBeDefined()
    const line123Chunk = worker.chunks.find((c) => (c.lineStart ?? 0) <= 123 && (c.lineEnd ?? 0) >= 123)!
    expect(line123Chunk).toBeDefined()
    expect(line123Chunk.text).toContain('123:   pid_t child_pid = fork();')
    expect(res.vocab).toContain('spawn_worker')
  })

  it('retrieves exact line-number window for "123 строці" and "riadok 123", with overview fallback', () => {
    expect(extractLineNumbers('поясни що робить код на 123 строці')).toEqual([123])
    expect(extractLineNumbers('čomu slúži riadok 45 a L12?')).toEqual([45, 12])

    const res = scanProjectDir(root)
    const allChunks: Chunk[] = res.docs.flatMap((d, di) =>
      d.chunks.map((c, ci) => ({
        id: `${di}-${ci}`,
        documentId: `doc-${di}`,
        docName: d.name,
        kind: 'code' as const,
        section: c.section,
        text: c.text,
        filePath: c.filePath,
        lineStart: c.lineStart,
        lineEnd: c.lineEnd
      }))
    )
    const index = new Bm25Index(allChunks)
    const picked = retrieveKnowledge(index, allChunks, 'що відбувається на 123 строці?', 4)
    expect(picked.length).toBeGreaterThan(0)
    expect(picked[0].text).toContain('123:   pid_t child_pid = fork();')

    const fallback = retrieveKnowledge(index, allChunks, 'xyzunmatchedphrase', 3)
    expect(fallback.length).toBeGreaterThan(0)
  })

  it('parses Moodle HTML pages cleanly without script/style noise', () => {
    const html = `
      <html>
        <head><style>.hidden{display:none}</style><script>alert(1)</script></head>
        <body>
          <nav>Menu &gt; Home</nav>
          <main><h1>Operačné systémy</h1><p>Procesy &amp; vlákna: <code>fork()</code></p></main>
        </body>
      </html>
    `
    const txt = htmlToText(html)
    expect(txt).toContain('Operačné systémy')
    expect(txt).toContain('Procesy & vlákna: fork()')
    expect(txt).not.toContain('alert(1)')
    expect(txt).not.toContain('.hidden')
  })

  it('detects Slovak, Ukrainian, Russian, English and classifies Slovak / line questions', () => {
    expect(detectLang('Vysvetlite prečo sa tu používa fork a pipe?')).toBe('sk')
    expect(detectLang('Поясніть будь ласка чому тут м’ютекс?')).toBe('uk')
    expect(detectLang('Объясните зачем здесь семафор?')).toBe('ru')
    expect(detectLang('Explain why a deadlock happens here')).toBe('en')

    expect(classify('Prečo sa tu používa pipe?').kind).toBe('question')
    expect(classify('Поясни код на 123 строці').kind).toBe('screen_reference')
  })

  it('builds defense prompt with <project_code>, <lectures>, bilingualUaHint, and customPrompt', () => {
    const profile: Profile = {
      id: 'os',
      name: 'OS Lab',
      preset: 'defense_code',
      style: 'natural',
      notes: 'Uses POSIX pipes',
      customPrompt: 'STRICT_DEFENSE_RULE'
    }
    const built = buildPrompt({
      question: 'Vysvetli riadok 123',
      kind: 'say',
      profile,
      answerLang: 'sk',
      bilingualUaHint: true,
      transcript: [],
      earlierQuestions: [],
      knowledge: [
        { id: 'c1', documentId: 'd1', docName: 'src/worker.c', kind: 'code', section: 'L100-140', text: '123: pid_t child_pid = fork();' },
        { id: 'l1', documentId: 'd2', docName: 'prednaska1.html', kind: 'lecture', section: 'Procesy', text: 'fork() creates a child process.' }
      ]
    })
    const sys = built.messages[0].content
    const usr = built.messages[1].content
    expect(sys).toContain('STRICT_DEFENSE_RULE')
    expect(sys).toContain('Slovak')
    expect(sys).toContain('🇺🇦')
    expect(usr).toContain('<project_code>')
    expect(usr).toContain('<lectures>')
  })
})

describe('TelegramBridge remote & messaging', () => {
  it('chunks long Telegram messages cleanly without exceeding limit', () => {
    const body = Array.from({ length: 120 }, (_, i) => `Line ${i}: explanation of process synchronization and scheduling.`).join('\n')
    const chunks = chunkTelegramMessage(body, 1000)
    expect(chunks.length).toBeGreaterThan(2)
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(1000)
  })

  it('ignores unauthorized chats, answers text with reply context even in overlay mode, and downloads photos', async () => {
    const sentPayloads: { method: string; body: Record<string, unknown> }[] = []
    const fetchMock: FetchLike = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.includes('/file/bot')) {
        return new Response(Uint8Array.from([137, 80, 78, 71]), { status: 200 })
      }
      const method = url.split('/').pop() ?? ''
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {}
      sentPayloads.push({ method, body })
      if (method === 'getFile') return new Response(JSON.stringify({ ok: true, result: { file_path: 'photos/snap.png' } }))
      return new Response(JSON.stringify({ ok: true, result: { message_id: sentPayloads.length + 10 } }))
    }

    const askTexts: string[] = []
    const askPhotos: { caption: string; mime: string }[] = []
    const settings = {
      ...DEFAULT_SETTINGS,
      uiLang: 'uk' as const,
      outputMode: 'overlay' as const,
      telegram: { enabled: true, chatId: '42' }
    }

    const bridge = new TelegramBridge({
      fetch: fetchMock,
      getToken: () => '123456:FAKE_TOKEN',
      getSettings: () => settings,
      getSnapshot: () => ({
        sessionId: 's1',
        mode: 'practice',
        state: 'listening',
        listening: true,
        pausedAt: null,
        activeQuestion: null,
        candidates: [],
        waiting: [],
        recentQuestions: [],
        segments: [],
        partial: {},
        answers: {},
        levels: { user: 0, remote: 0 },
        answerPending: false,
        budgetBlocked: null,
        cost: { usd: 0, requests: 0, unknownPriced: 0 },
        status: {
          mic: { state: 'off', label: '' },
          system: { state: 'ok', label: '' },
          asr: { state: 'ok', label: '' },
          llm: { state: 'ok', label: '' },
          vision: { state: 'ok', label: '' },
          overlay: { state: 'ok', label: '' },
          protection: { state: 'ok', label: '' },
          network: { state: 'ok', label: '' }
        },
        notice: null
      }),
      getProfiles: () => [{ id: 'p1', name: 'OS', preset: 'defense_code', style: 'natural', notes: '' }],
      setProfile: vi.fn(),
      onAnswerNow: vi.fn(),
      onVoiceScreen: vi.fn(),
      onScreenCapture: vi.fn(),
      onTogglePause: vi.fn(),
      onPanicStop: vi.fn(),
      onAskText: (text) => {
        askTexts.push(text)
        return {
          sessionId: 's1',
          questionId: 'q-tg-1',
          revision: 1,
          source: 'user',
          text,
          startMs: 0,
          endMs: 0,
          kind: 'question',
          status: 'confirmed',
          supersedes: null,
          trigger: 'telegram'
        } satisfies QuestionEvent
      },
      onAskPhoto: async (image, caption) => {
        askPhotos.push({ caption, mime: image.mime })
        return {
          sessionId: 's1',
          questionId: 'q-tg-2',
          revision: 1,
          source: 'user',
          text: caption,
          startMs: 0,
          endMs: 0,
          kind: 'screen_reference',
          status: 'confirmed',
          supersedes: null,
          trigger: 'telegram'
        }
      },
      onExpand: vi.fn(),
      onCancel: vi.fn(),
      log: vi.fn()
    })

    // Unauthorized chat must be ignored
    await bridge.handleUpdate({ update_id: 1, message: { message_id: 1, chat: { id: 999 }, text: 'hack' } }, '123456:FAKE_TOKEN', '42')
    expect(askTexts).toHaveLength(0)

    // Authorized reply text triggers onAskText with quote context & replies even in 'overlay' mode
    await bridge.handleUpdate(
      {
        update_id: 2,
        message: {
          message_id: 77,
          chat: { id: 42 },
          text: 'А детальніше?',
          reply_to_message: { message_id: 50, text: 'Попередня відповідь про fork()' }
        }
      },
      '123456:FAKE_TOKEN',
      '42'
    )
    expect(askTexts[0]).toContain('А детальніше?')
    expect(askTexts[0]).toContain('Попередня відповідь про fork()')

    bridge.onAnswerEvent(
      {
        sessionId: 's1',
        questionId: 'q-tg-1',
        revision: 1,
        answerId: 'a1',
        kind: 'say',
        text: 'Ось коротке пояснення fork().',
        status: 'done',
        provider: 'p1',
        model: 'm1',
        promptPreset: 'defense_code',
        firstTokenMs: 120,
        latencyMs: 300,
        usage: null,
        usageCostUsd: null,
        error: null
      },
      { text: askTexts[0], trigger: 'telegram' }
    )
    bridge.onAnswerEvent(
      {
        sessionId: 's1',
        questionId: 'q-tg-1',
        revision: 1,
        answerId: 'a2',
        kind: 'points',
        text: '- Копіює PID',
        status: 'done',
        provider: 'p1',
        model: 'm1',
        promptPreset: 'defense_code',
        firstTokenMs: 130,
        latencyMs: 320,
        usage: null,
        usageCostUsd: null,
        error: null
      },
      { text: askTexts[0], trigger: 'telegram' }
    )

    // Wait for serialized slot chain to flush
    await new Promise((r) => setTimeout(r, 30))
    const sendCalls = sentPayloads.filter((x) => x.method === 'sendMessage')
    const editCalls = sentPayloads.filter((x) => x.method === 'editMessageText')
    expect(sendCalls.length).toBe(1)
    expect(sendCalls[0].body.reply_to_message_id).toBe(77)
    expect(editCalls.length).toBe(1)
    expect(String(editCalls[0].body.text)).toContain('Копіює PID')

    // Photo message triggers download + onAskPhoto
    await bridge.handleUpdate(
      {
        update_id: 3,
        message: {
          message_id: 88,
          chat: { id: 42 },
          caption: 'Що не так на 123 строці?',
          photo: [{ file_id: 'f-large', width: 800, height: 600 }]
        }
      },
      '123456:FAKE_TOKEN',
      '42'
    )
    expect(askPhotos).toEqual([{ caption: 'Що не так на 123 строці?', mime: 'image/png' }])
  })

  it('coalesces Telegram edits, caches unchanged chunks, retries 429, keeps replyTo on sync events, and shows partial errors', async () => {
    const sentPayloads: { method: string; body: Record<string, unknown> }[] = []
    let failOnce429 = true
    const fetchMock: FetchLike = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const method = url.split('/').pop() ?? ''
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {}
      sentPayloads.push({ method, body })
      if (method === 'sendMessage' && failOnce429) {
        failOnce429 = false
        return new Response(JSON.stringify({ ok: false, error_code: 429, description: 'Too Many Requests', parameters: { retry_after: 1 } }))
      }
      return new Response(JSON.stringify({ ok: true, result: { message_id: 200 + sentPayloads.length } }))
    }

    const settings = { ...DEFAULT_SETTINGS, uiLang: 'uk' as const, outputMode: 'telegram' as const, telegram: { enabled: true, chatId: '42' } }
    let bridge!: TelegramBridge
    bridge = new TelegramBridge({
      fetch: fetchMock,
      getToken: () => '123456:FAKE_TOKEN',
      getSettings: () => settings,
      getSnapshot: () => ({} as never),
      getProfiles: () => [],
      setProfile: vi.fn(),
      onAnswerNow: vi.fn(),
      onVoiceScreen: vi.fn(),
      onScreenCapture: vi.fn(),
      onTogglePause: vi.fn(),
      onPanicStop: vi.fn(),
      onAskText: (text) => {
        const q: QuestionEvent = {
          sessionId: 's1',
          questionId: 'q-sync-race',
          revision: 1,
          source: 'user',
          text,
          startMs: 0,
          endMs: 0,
          kind: 'question',
          status: 'confirmed',
          supersedes: null,
          trigger: 'telegram'
        }
        // Trigger synchronous emission BEFORE onAskText returns to rememberReply()
        bridge.onAnswerEvent(
          {
            sessionId: 's1',
            questionId: 'q-sync-race',
            revision: 1,
            answerId: 'a-sync',
            kind: 'say',
            text: `${'Частина 1 '.repeat(360)}\n\n${'Частина 2 '.repeat(80)}`,
            status: 'done',
            provider: 'p1',
            model: 'm1',
            promptPreset: 'defense_code',
            firstTokenMs: 100,
            latencyMs: 250,
            usage: null,
            usageCostUsd: null,
            error: null
          },
          { text: q.text, trigger: 'telegram' }
        )
        return q
      },
      onAskPhoto: vi.fn(),
      onExpand: vi.fn(),
      onCancel: vi.fn(),
      log: vi.fn()
    })

    await bridge.handleUpdate({ update_id: 1, message: { message_id: 555, chat: { id: 42 }, text: 'Поясни код' } }, '123456:FAKE_TOKEN', '42')
    await new Promise((r) => setTimeout(r, 1250))

    const sendCalls = sentPayloads.filter((x) => x.method === 'sendMessage')
    // First sendMessage got 429 + retried, second chunk sent once
    expect(sendCalls.length).toBeGreaterThanOrEqual(3)
    expect(sendCalls[0].body.reply_to_message_id).toBe(555)

    const editsBeforePartialErr = sentPayloads.filter((x) => x.method === 'editMessageText').length
    // Error with partial text must keep partial text, show error, omit "Deep" button, and skip re-editing unchanged chunk 0
    bridge.onAnswerEvent(
      {
        sessionId: 's1',
        questionId: 'q-sync-race',
        revision: 1,
        answerId: 'a-sync',
        kind: 'say',
        text: `${'Частина 1 '.repeat(360)}\n\n${'Частина 2 '.repeat(80)} обірвалося`,
        status: 'error',
        provider: 'p1',
        model: 'm1',
        promptPreset: 'defense_code',
        firstTokenMs: 100,
        latencyMs: 300,
        usage: null,
        usageCostUsd: null,
        error: { code: 'server', message: 'high demand' }
      },
      { text: 'Поясни код', trigger: 'telegram' }
    )
    await new Promise((r) => setTimeout(r, 80))

    const newEdits = sentPayloads.filter((x) => x.method === 'editMessageText').slice(editsBeforePartialErr)
    expect(newEdits).toHaveLength(1)
    expect(String(newEdits[0].body.text)).toContain('⚠ high demand')
    expect(newEdits[0].body.reply_markup).toBeUndefined()

    const html = toTelegramHtml('#### 1/2 — test\n- [12] `a < b && c > d` -> **ok**')
    expect(html).toContain('<b>1/2 — test</b>')
    expect(html).toContain('<code>a &lt; b &amp;&amp; c &gt; d</code>')
    expect(html).toContain('<b>ok</b>')
  })

  it('rejects path-traversal or oversized Telegram files and redacts tokens in logs', async () => {
    const token = '999999:SUPER_SECRET_BOT_TOKEN'
    const logs: string[] = []
    let mode: 'traversal' | 'oversized' | 'leak' = 'traversal'
    const fetchMock: FetchLike = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const method = url.split('/').pop() ?? ''
      if (mode === 'leak' && method === 'sendMessage') {
        throw new Error(`network failure at https://api.telegram.org/bot${token}/sendMessage`)
      }
      if (method === 'getFile') {
        if (mode === 'traversal') return new Response(JSON.stringify({ ok: true, result: { file_path: '../etc/passwd' } }))
        return new Response(JSON.stringify({ ok: true, result: { file_path: 'photos/big.png', file_size: 9 * 1024 * 1024 } }))
      }
      return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }))
    }
    const onAskPhoto = vi.fn()
    const settings = { ...DEFAULT_SETTINGS, outputMode: 'both' as const, telegram: { enabled: true, chatId: '42' } }
    const bridge = new TelegramBridge({
      fetch: fetchMock,
      getToken: () => token,
      getSettings: () => settings,
      getSnapshot: () => ({
        sessionId: 's1',
        mode: 'live',
        state: 'listening',
        listening: true,
        pausedAt: null,
        activeQuestion: null,
        candidates: [],
        waiting: [],
        recentQuestions: [],
        segments: [],
        partial: {},
        answers: {},
        levels: { user: 0, remote: 0 },
        answerPending: false,
        budgetBlocked: null,
        cost: { usd: 0, requests: 0, unknownPriced: 0 },
        status: {
          mic: { state: 'off', label: '' },
          system: { state: 'ok', label: '' },
          asr: { state: 'ok', label: '' },
          llm: { state: 'ok', label: '' },
          vision: { state: 'ok', label: '' },
          overlay: { state: 'ok', label: '' },
          protection: { state: 'ok', label: '' },
          network: { state: 'ok', label: '' }
        },
        notice: null
      }),
      getProfiles: () => [],
      setProfile: vi.fn(),
      onAnswerNow: vi.fn(),
      onVoiceScreen: vi.fn(),
      onScreenCapture: vi.fn(),
      onTogglePause: vi.fn(),
      onPanicStop: vi.fn(),
      onAskText: vi.fn(() => null),
      onAskPhoto: onAskPhoto as unknown as (image: { mime: string; base64: string }, caption: string) => Promise<QuestionEvent | null>,
      onExpand: vi.fn(),
      onCancel: vi.fn(),
      log: (event, data) => logs.push(JSON.stringify({ event, data }))
    })

    await bridge.handleUpdate(
      { update_id: 1, message: { message_id: 10, chat: { id: 42 }, photo: [{ file_id: 'f1', width: 10, height: 10 }] } },
      token,
      '42'
    )
    mode = 'oversized'
    await bridge.handleUpdate(
      { update_id: 2, message: { message_id: 11, chat: { id: 42 }, photo: [{ file_id: 'f2', width: 10, height: 10 }] } },
      token,
      '42'
    )
    expect(onAskPhoto).not.toHaveBeenCalled()

    mode = 'leak'
    bridge.onAnswerEvent(
      {
        sessionId: 's1',
        questionId: 'q-leak',
        revision: 1,
        answerId: 'a-leak',
        kind: 'say',
        text: 'hello',
        status: 'done',
        provider: 'p1',
        model: 'm1',
        promptPreset: 'general',
        firstTokenMs: 10,
        latencyMs: 20,
        usage: null,
        usageCostUsd: null,
        error: null
      },
      { text: 'q', trigger: 'telegram' }
    )
    await new Promise((r) => setTimeout(r, 30))
    expect(logs.join('\n')).not.toContain(token)
  })

  it('sends typing action on empty initial stream and delivers first text + completed say immediately without waiting for points', async () => {
    const calls: { method: string; text?: string }[] = []
    const bridge = new TelegramBridge({
      fetch: (async (input, init) => {
        const method = String(input).split('/').pop() ?? ''
        const body = init?.body ? (JSON.parse(String(init.body)) as { text?: string }) : {}
        calls.push({ method, text: body.text })
        return new Response(JSON.stringify({ ok: true, result: { message_id: 777 } }))
      }) as FetchLike,
      getToken: () => '123456:FAKE_TOKEN',
      getSettings: () => ({ ...DEFAULT_SETTINGS, outputMode: 'both', telegram: { enabled: true, chatId: '42' } }),
      getSnapshot: () => ({ state: 'listening', listening: true }) as never,
      getProfiles: () => [],
      setProfile: vi.fn(),
      onAnswerNow: vi.fn(),
      onVoiceScreen: vi.fn(),
      onScreenCapture: vi.fn(),
      onTogglePause: vi.fn(),
      onPanicStop: vi.fn(),
      onAskText: vi.fn(),
      onAskPhoto: vi.fn(),
      onExpand: vi.fn(),
      onCancel: vi.fn(),
      log: vi.fn()
    })
    const q = { text: 'Що робить je_lookalike?', trigger: 'auto' as const }
    const baseEv = {
      sessionId: 's1',
      questionId: 'q-fast',
      revision: 1,
      provider: 'p1',
      model: 'm1',
      promptPreset: 'security_lab',
      firstTokenMs: 50,
      latencyMs: 50,
      usage: null,
      usageCostUsd: null,
      error: null
    }
    // 1. Empty initial streaming publish -> only sendChatAction(typing), never burns sendMessage
    bridge.onAnswerEvent({ ...baseEv, answerId: 'a1', kind: 'say', text: '', status: 'streaming' }, q)
    bridge.onAnswerEvent({ ...baseEv, answerId: 'a2', kind: 'points', text: '', status: 'streaming' }, q)
    await new Promise((r) => setTimeout(r, 25))
    expect(calls.map((c) => c.method)).toEqual(['sendChatAction'])

    // 2. First streaming text arrives -> immediate sendMessage
    bridge.onAnswerEvent({ ...baseEv, answerId: 'a1', kind: 'say', text: 'Перевіряє відстань', status: 'streaming' }, q)
    await new Promise((r) => setTimeout(r, 25))
    expect(calls.map((c) => c.method)).toEqual(['sendChatAction', 'sendMessage'])

    // 3. say completes while points is still streaming -> urgent immediate editMessageText without 900ms wait
    bridge.onAnswerEvent({ ...baseEv, answerId: 'a1', kind: 'say', text: 'Перевіряє відстань Левенштейна 1.', status: 'done' }, q)
    await new Promise((r) => setTimeout(r, 25))
    const edits = calls.filter((c) => c.method === 'editMessageText')
    expect(edits.length).toBe(1)
    expect(edits[0].text).toContain('Левенштейна 1.')
    bridge.dispose()
  })
})

describe('Security & ScreenAwareDefense hardening', () => {
  it('strips svg/template noise, validates project directory, and skips symlinks', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pragma-sec-'))
    try {
      const targetFile = join(dir, 'main.c')
      writeFileSync(targetFile, 'int main(void) { return 0; }\n', 'utf8')
      expect(() => scanProjectDir(targetFile)).toThrow()

      const cleaned = htmlToText('<svg><script>bad()</script></svg><template>secret</template><p>Value &#65; &amp; &#x42;</p>')
      expect(cleaned).toContain('Value A & B')
      expect(cleaned).not.toContain('bad()')
      expect(cleaned).not.toContain('secret')

      try {
        symlinkSync(targetFile, join(dir, 'link.c'))
        const res = scanProjectDir(dir)
        expect(res.docs.some((d) => d.name.includes('link.c'))).toBe(false)
      } catch (e) {
        // Non-admin Windows hosts disallow creating symlinks (EPERM)
        if ((e as NodeJS.ErrnoException).code !== 'EPERM') throw e
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('attaches auto screen OCR when screenAwareDefense is enabled and skips it when disabled', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pragma-screen-'))
    const calls: ChatRequest[] = []
    const adapter: ProviderAdapter = {
      async listModels() {
        return []
      },
      async *stream(req): AsyncIterable<StreamChunk> {
        calls.push(req)
        yield { type: 'text', text: 'ready' }
        yield { type: 'usage', inputTokens: 5, outputTokens: 2 }
      }
    }
    const cfg: ProviderConfig = {
      id: 'p',
      label: 'Fake',
      preset: 'custom',
      protocol: 'openai',
      baseUrl: 'http://127.0.0.1:1',
      hasKey: false,
      allowFallback: false,
      timeoutMs: 5000
    }
    const target: ResolvedTarget = { cfg, model: 'm', adapter, isLocal: true }
    const profile: Profile = { id: 'default', name: 'OS', preset: 'defense_code', style: 'natural', notes: '' }
    const settings = deepMerge(DEFAULT_SETTINGS, { screenAwareDefense: true, autoAnswer: false })
    const db = new Db(join(dir, 'k.db'))
    let n = 0
    const captureAutoScreen = vi.fn(async () => ({ image: null, ocrText: 'worker.c line 123 fork()' }))
    const mgr = new SessionManager({
      settings: () => settings,
      db,
      profile: () => profile,
      resolve: () => target,
      fallback: () => null,
      budget: new BudgetManager(settings.budget, {}, { now: Date.now, spentTodayBefore: () => 0 }),
      newId: () => `id${++n}`,
      now: Date.now,
      emit: () => {},
      log: () => {},
      captureAutoScreen
    })

    try {
      mgr.start({ mode: 'live' })
      mgr.onSegment({
        sessionId: mgr.snap.sessionId!,
        segmentId: 'seg-1',
        source: 'remote',
        startMs: 0,
        endMs: 1200,
        text: 'Що робить цей код?',
        isFinal: true,
        lang: 'uk'
      })
      mgr.answerNow('say', 'hotkey')
      const t0 = Date.now()
      while (mgr.snap.answers.say?.status !== 'done') {
        if (Date.now() - t0 > 2000) throw new Error('timeout waiting for say answer')
        await new Promise((r) => setTimeout(r, 10))
      }
      expect(captureAutoScreen).toHaveBeenCalledTimes(1)
      expect(String(calls[0].messages[calls[0].messages.length - 1].content)).toContain('worker.c line 123 fork()')

      settings.screenAwareDefense = false
      mgr.onSegment({
        sessionId: mgr.snap.sessionId!,
        segmentId: 'seg-2',
        source: 'remote',
        startMs: 5000,
        endMs: 6200,
        text: 'І наступне питання?',
        isFinal: true,
        lang: 'uk'
      })
      mgr.answerNow('say', 'hotkey')
      const t1 = Date.now()
      while (calls.length < 4) {
        if (Date.now() - t1 > 2000) throw new Error('timeout waiting for second say+points answer')
        await new Promise((r) => setTimeout(r, 10))
      }
      expect(captureAutoScreen).toHaveBeenCalledTimes(1)

      // Line-number question automatically triggers screen capture even when screenAwareDefense is false
      mgr.onSegment({
        sessionId: mgr.snap.sessionId!,
        segmentId: 'seg-3',
        source: 'remote',
        startMs: 9000,
        endMs: 10500,
        text: 'Čo je na riadku 27?',
        isFinal: true,
        lang: 'sk'
      })
      mgr.answerNow('say', 'hotkey')
      const t2 = Date.now()
      while (calls.length < 6) {
        if (Date.now() - t2 > 2000) throw new Error('timeout waiting for line-number screen answer')
        await new Promise((r) => setTimeout(r, 10))
      }
      expect(captureAutoScreen).toHaveBeenCalledTimes(2)
      expect(String(calls[4].messages[calls[4].messages.length - 1].content)).toContain('worker.c line 123 fork()')
    } finally {
      try {
        rmSync(dir, { recursive: true, force: true })
      } catch {
        // Ignore Windows SQLite lock during temp cleanup
      }
    }
  })

  it('picks optimal fast, deep, and vision models automatically and falls back on quota errors', async () => {
    const pickedQuick = pickBestModel('openrouter', 'quick_answer', [
      { id: 'anthropic/claude-sonnet-4', vision: true },
      { id: 'google/gemini-2.5-flash', vision: true }
    ])
    const pickedDeep = pickBestModel('openrouter', 'deep_answer', [
      { id: 'google/gemini-2.5-flash', vision: true },
      { id: 'anthropic/claude-sonnet-4', vision: true }
    ])
    expect(pickedQuick).toBe('google/gemini-2.5-flash')
    expect(pickedDeep).toBe('anthropic/claude-sonnet-4')

    const dir = mkdtempSync(join(tmpdir(), 'pragma-quota-'))
    const primaryCalls: string[] = []
    const fallbackCalls: string[] = []
    const failingAdapter: ProviderAdapter = {
      async listModels() {
        return []
      },
      async *stream(req): AsyncIterable<StreamChunk> {
        primaryCalls.push(req.model)
        yield* []
        throw fromHttp(402, JSON.stringify({ error: { message: 'insufficient credit balance' } }))
      }
    }
    const fastAdapter: ProviderAdapter = {
      async listModels() {
        return []
      },
      async *stream(req): AsyncIterable<StreamChunk> {
        fallbackCalls.push(req.model)
        yield { type: 'text', text: 'fast fallback answer' }
        yield { type: 'usage', inputTokens: 5, outputTokens: 3 }
      }
    }
    const primaryCfg: ProviderConfig = {
      id: 'p1',
      label: 'Primary',
      preset: 'openrouter',
      protocol: 'openai',
      baseUrl: 'http://127.0.0.1:1',
      hasKey: false,
      allowFallback: true,
      timeoutMs: 5000
    }
    const fastCfg: ProviderConfig = {
      id: 'p2',
      label: 'Fast Local',
      preset: 'ollama',
      protocol: 'openai',
      baseUrl: 'http://127.0.0.1:11434/v1',
      hasKey: false,
      allowFallback: true,
      timeoutMs: 5000
    }
    const primaryTarget: ResolvedTarget = { cfg: primaryCfg, model: 'paid-model', adapter: failingAdapter, isLocal: true }
    const fastTarget: ResolvedTarget = { cfg: fastCfg, model: 'qwen2.5:7b', adapter: fastAdapter, isLocal: true }
    const profile: Profile = { id: 'default', name: 'OS', preset: 'os_lab', style: 'natural', notes: '' }
    const settings = deepMerge(DEFAULT_SETTINGS, { screenAwareDefense: false, autoAnswer: false })
    const db = new Db(join(dir, 'k.db'))
    let n = 0
    const mgr = new SessionManager({
      settings: () => settings,
      db,
      profile: () => profile,
      resolve: () => primaryTarget,
      fallback: (_role, _exclude, excludeModels) => (excludeModels?.has('p2/qwen2.5:7b') ? null : fastTarget),
      budget: new BudgetManager(settings.budget, {}, { now: Date.now, spentTodayBefore: () => 0 }),
      newId: () => `id${++n}`,
      now: Date.now,
      emit: () => {},
      log: () => {}
    })

    try {
      mgr.start({ mode: 'live' })
      mgr.askTyped('Що робить fork()?')
      const t0 = Date.now()
      while (mgr.snap.answers.say?.status !== 'done' || mgr.snap.answers.points?.status !== 'done') {
        if (Date.now() - t0 > 2000) throw new Error('timeout waiting for quota fallback answer')
        await new Promise((r) => setTimeout(r, 10))
      }
      expect(primaryCalls).toEqual(['paid-model'])
      expect(fallbackCalls).toEqual(['qwen2.5:7b', 'qwen2.5:7b'])
      expect(mgr.snap.answers.say?.text).toContain('fast fallback answer')

      // Next request immediately skips cooled-down paid-model without retrying 402
      mgr.askTyped('Наступне питання')
      const t1 = Date.now()
      while (fallbackCalls.length < 4) {
        if (Date.now() - t1 > 2000) throw new Error('timeout waiting for cooldown skip')
        await new Promise((r) => setTimeout(r, 10))
      }
      expect(primaryCalls).toEqual(['paid-model'])

      const rpmErr = fromHttp(
        429,
        'You exceeded your current quota, please check your plan and billing details. Quota exceeded for metric: generate_content_free_tier_requests, limit: 15. Please retry in 24.2s'
      )
      expect(rpmErr.appError.code).toBe('rate_limit')
      expect(rpmErr.appError.retryAfterMs).toBe(24200)
      expect(pickBestModel('gemini', 'quick_answer', [])).toBe('gemini-flash-lite-latest')
      expect(pickBestModel('gemini', 'deep_answer', [])).toBe('gemini-flash-latest')
    } finally {
      try {
        rmSync(dir, { recursive: true, force: true })
      } catch {
        // Ignore Windows SQLite lock during temp cleanup
      }
    }
  })

  it('uses Ukrainian or transcript language for screen captures instead of falling back to English', () => {
    const profile: Profile = { id: 'p1', name: 'OS', preset: 'os_lab', style: 'natural', notes: '' }
    const ukScreen = buildPrompt({
      question: '[Screen] Review code',
      kind: 'screen',
      profile,
      answerLang: 'auto',
      uiLang: 'uk',
      transcript: [],
      earlierQuestions: [],
      knowledge: [],
      screen: { task: 'review', withCode: true, codeLang: 'Bash' }
    })
    expect(ukScreen.messages[0].content).toContain('Answer in Ukrainian.')

    const skScreen = buildPrompt({
      question: '[Экран] Разбери код',
      kind: 'screen',
      profile,
      answerLang: 'auto',
      uiLang: 'uk',
      transcript: [{ sessionId: 's1', segmentId: 'seg1', source: 'remote', startMs: 0, endMs: 1000, text: 'Prečo tu používate pipe?', isFinal: true, lang: 'sk' }],
      earlierQuestions: [],
      knowledge: [],
      screen: { task: 'review', withCode: true, codeLang: 'C' }
    })
    expect(skScreen.messages[0].content).toContain('Answer in Slovak.')

    const legacyUkSk = buildPrompt({
      question: 'Co sa stane ked pipe sa zavrie?',
      kind: 'screen',
      profile,
      answerLang: 'uk_sk' as unknown as 'auto',
      speechLang: 'sk',
      uiLang: 'uk',
      bilingualUaHint: true,
      transcript: [],
      earlierQuestions: [],
      knowledge: [],
      screen: { task: 'review', withCode: true, codeLang: 'Bash' }
    })
    expect(legacyUkSk.messages[0].content).toContain('Answer in Slovak.')
    expect(legacyUkSk.messages[0].content).toContain('🇺🇦')
    expect(legacyUkSk.messages[0].content).toContain('Never use LaTeX')
  })

  it('treats Czech/Slovak ASR line variants like řadku 138 as screen_reference and forbids line invention', () => {
    expect(classify('Ďakujem za pozornosť. Povieď mi, čo je v řadku 138.')).toEqual({ kind: 'screen_reference', confidence: 'high' })
    expect(classify('Díky, řádek 42')).toEqual({ kind: 'screen_reference', confidence: 'high' })
    expect(classify('Rečitaj mi svoy kod po blokach.')).toEqual({ kind: 'screen_reference', confidence: 'high' })
    expect(classify('Prečítaj mi svoj kod plokon.')).toEqual({ kind: 'screen_reference', confidence: 'high' })
    expect(classify('Prichitaj miý svý kód pod blokou.')).toEqual({ kind: 'screen_reference', confidence: 'high' })
    const p = buildPrompt({
      question: 'Povieď mi, čo je v řadku 138.',
      kind: 'say',
      profile: { id: 'p1', name: 'OS', preset: 'os_lab', style: 'natural', notes: '' },
      answerLang: 'sk',
      uiLang: 'uk',
      transcript: [],
      earlierQuestions: [],
      knowledge: []
    })
    expect(p.messages[0].content).toContain('NEVER guess or invent what is written at a specific line number')

    const ukWalk = buildPrompt({
      question: 'Поясни код по рядках',
      kind: 'say',
      profile: { id: 'p1', name: 'OS', preset: 'os_lab', style: 'natural', notes: '' },
      answerLang: 'uk',
      uiLang: 'uk',
      transcript: [],
      earlierQuestions: [],
      knowledge: [],
      codeWalk: { docName: 'strazca.sh', startLine: 1, endLine: 10, totalLines: 20, startsBlock: true }
    })
    expect(ukWalk.messages[0].content).not.toContain('(коротке пояснення українською)')
    expect(ukWalk.messages[0].content).not.toContain('🇸🇰 Як сказати')

    const profDb = new Db(join(mkdtempSync(join(tmpdir(), 'pragma-prof-')), 'k.db'))
    profDb.upsertProfile({ id: 'os', name: 'OS', preset: 'os_lab', style: 'natural', notes: '', answerLang: 'sk', speechLang: 'sk' })
    profDb.upsertProfile({ id: 'sb', name: 'SB', preset: 'security_lab', style: 'natural', notes: '', answerLang: 'uk', speechLang: 'uk' })
    profDb.upsertProfile({ id: 'os', name: 'OS updated', preset: 'os_lab', style: 'academic', notes: 'n', answerLang: 'sk', speechLang: 'sk' })
    const allProfs = profDb.listProfiles()
    expect(allProfs.find((x) => x.id === 'os')).toMatchObject({ answerLang: 'sk', speechLang: 'sk', style: 'academic' })
    expect(allProfs.find((x) => x.id === 'sb')).toMatchObject({ answerLang: 'uk', speechLang: 'uk' })
    profDb.close()

    const codeChunks: Chunk[] = [
      {
        id: 'c1',
        documentId: 'doc-sh',
        docName: 'strazca.sh',
        kind: 'code',
        section: 'strazca.sh L1-10',
        filePath: 'Zadanie2/strazca.sh',
        lineStart: 1,
        lineEnd: 10,
        text: '1: #!/bin/bash\n2: set -uo pipefail\n3: export LC_ALL=C\n4: faza="${1:-}"\n5: case "$faza" in\n6:   normalizuj)\n7:     log="${2:-}"\n8:     awk \'{ print $0 }\'\n9:     ;;\n10:   metriky)\n11:     echo "ok"\n12:     ;;\n13: esac'
      }
    ]
    const b1 = extractCodeSlice(new Bm25Index(codeChunks), codeChunks, 'Prečitaj mi svoj kod', '', 1, 2)
    expect(b1?.blockTitle).toBe('Start / Header')
    expect(b1?.startsBlock).toBe(true)
    expect(b1?.endsBlock).toBe(false)
    expect(b1?.endLine).toBe(2)
    const b1Cont = extractCodeSlice(new Bm25Index(codeChunks), codeChunks, 'далі', '', 3, 40, b1?.docId)
    expect(b1Cont?.blockTitle).toBe('Start / Header')
    expect(b1Cont?.startsBlock).toBe(false)
    expect(b1Cont?.endsBlock).toBe(true)
    expect(b1Cont?.endLine).toBe(5)
    const b2 = extractCodeSlice(new Bm25Index(codeChunks), codeChunks, 'далі', '', 6, 40, b1?.docId)
    expect(b2?.blockTitle).toBe('normalizuj')
    expect(b2?.startsBlock).toBe(true)
    expect(b2?.startLine).toBe(6)
    expect(b2?.endLine).toBe(9)
    const b3 = extractCodeSlice(new Bm25Index(codeChunks), codeChunks, 'далі', '', 10, 40, b1?.docId)
    expect(b3?.blockTitle).toBe('metriky')
    expect(b3?.startsBlock).toBe(true)
    expect(b3?.startLine).toBe(10)
    expect(b3?.endLine).toBe(13)

    expect(isFunctionWalkRequest('Pozri sa tuto na tú funkciu metriky')).toBe(true)
    expect(isFunctionWalkRequest('vysvetľame funkciu metriky v stráce.sh.')).toBe(true)
    expect(classify('Pozri sa tuto na tú funkciu').kind).toBe('screen_reference')
    const fnOnly = extractFunctionBlock(codeChunks, 'Vysvetli funkciu metriky', '', 1, 40)
    expect(fnOnly?.blockTitle).toBe('metriky')
    expect(fnOnly?.startLine).toBe(10)
    expect(fnOnly?.stopLine).toBe(13)
    expect(fnOnly?.endLine).toBe(13)

    const multiDocChunks: Chunk[] = [
      {
        id: 'c0',
        documentId: 'doc-z1',
        docName: 'loganalyza.sh',
        kind: 'code',
        section: 'loganalyza.sh L1-4',
        filePath: 'Zadanie1/loganalyza.sh',
        lineStart: 1,
        lineEnd: 4,
        text: '1: #!/bin/bash\n2: prikaz="${1:-}"\n3: case "$prikaz" in\n4:   pocet) echo ok ;;'
      },
      ...codeChunks
    ]
    const fuzzyPick = extractCodeSlice(new Bm25Index(multiDocChunks), multiDocChunks, 'kod strasa.sh po blokoch.', '', 1, 40)
    expect(fuzzyPick?.docId).toBe('doc-sh')
    expect(fuzzyPick?.docName).toBe('Zadanie2/strazca.sh')

    const solverPrompt = buildPrompt({
      question: '[Screen] Solve test / problem',
      kind: 'screen',
      sessionMode: 'tasks',
      profile: { id: 'p1', name: 'OS', preset: 'os_lab', style: 'short', notes: '' },
      answerLang: 'sk',
      uiLang: 'uk',
      bilingualUaHint: true,
      transcript: [],
      earlierQuestions: [],
      knowledge: [],
      screen: { task: 'solve', withCode: false, codeLang: '' }
    })
    expect(solverPrompt.messages[0].content).toContain('Problem & Test Solver mode')
    expect(solverPrompt.messages[0].content).toContain('Direct test/quiz/problem solver')
    expect(solverPrompt.messages[0].content).toContain('without fenced code blocks')
    expect(solverPrompt.messages[0].content).toContain('automatically detect the primary language of the test/question')
    expect(solverPrompt.messages[0].content).not.toContain('Answer in Slovak.')
    expect(solverPrompt.messages[0].content).not.toContain('Answer in Ukrainian.')
    expect(solverPrompt.messages[0].content).toContain('ONLY if the detected language of the test/question is NOT Ukrainian')

    const solverNoUaHint = buildPrompt({
      question: '[Screen] Solve test / problem',
      kind: 'screen',
      sessionMode: 'tasks',
      profile: { id: 'p1', name: 'OS', preset: 'os_lab', style: 'short', notes: '', bilingualUa: true },
      answerLang: 'sk',
      uiLang: 'uk',
      bilingualUaHint: false,
      transcript: [],
      earlierQuestions: [],
      knowledge: [],
      screen: { task: 'solve', withCode: false, codeLang: '' }
    })
    expect(solverNoUaHint.messages[0].content).not.toContain('🇺🇦')

    const omniDir = mkdtempSync(join(tmpdir(), 'pragma-omni-'))
    try {
      const epDir = join(omniDir, 'node_modules', 'omniroute', 'bin')
      mkdirSync(epDir, { recursive: true })
      writeFileSync(join(epDir, 'omniroute.mjs'), '// stub', 'utf8')
      const om = new OmniRouteManager(omniDir, () => {})
      expect(om.baseUrl(20128)).toBe('http://127.0.0.1:20128/v1')
      expect(om.dashboardUrl(20128)).toBe('http://127.0.0.1:20128')
      expect(om.findEntrypoint()).toBe(join(epDir, 'omniroute.mjs'))
      expect(PRESETS.omniroute.baseUrl).toBe('http://127.0.0.1:20128/v1')
      expect(DEFAULT_SETTINGS.omniroute?.port).toBe(20128)
      om.stopSync()
    } finally {
      rmSync(omniDir, { recursive: true, force: true })
    }

    const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8'))
    expect(pkg.build.publish?.[0]).toMatchObject({ provider: 'github', owner: 'em6race', repo: 'Pragma' })
    expect(pkg.build.nsis.artifactName).toBe('Pragma-Setup-${version}.${ext}')
  })

  it('retrieves full active file, matches STT-garbled terms phonetically, and enforces zero-guessing + strict Ukrainian prompt rules', () => {
    const pyChunks: Chunk[] = [
      {
        id: 'a1',
        documentId: 'analyza',
        docName: 'analyza.py',
        kind: 'code',
        section: 'analyza.py L1-70',
        filePath: 'analyza.py',
        lineStart: 1,
        lineEnd: 70,
        text: [
          '11: import ipaddress',
          '58: def _je_platna_ip(ip: str) -> bool:',
          '59:     """Overi platnu IPv4 alebo IPv6 adresu."""',
          '60:     return True'
        ].join('\n')
      },
      {
        id: 'a2',
        documentId: 'analyza',
        docName: 'analyza.py',
        kind: 'code',
        section: 'analyza.py L71-130',
        filePath: 'analyza.py',
        lineStart: 71,
        lineEnd: 130,
        text: [
          '72: def je_lookalike(a: str, b: str) -> bool:',
          '73:     """Kontroluje editačnú vzdialenosť najviac 1."""',
          '118:     f = open(path, encoding="utf-8", errors="replace")'
        ].join('\n')
      },
      {
        id: 'a3',
        documentId: 'analyza',
        docName: 'analyza.py',
        kind: 'code',
        section: 'analyza.py L131-210',
        filePath: 'analyza.py',
        lineStart: 131,
        lineEnd: 210,
        text: [
          '145: def parse_web_log(path: str):',
          '146:     open(path, errors="replace")',
          '154:     ok = _je_platna_ip(ip)',
          '165: def zostav_incidenty(data):',
          '170:     # prienik: zlyhania > 0 and uspechy > 0',
          '185: def je_zmeneny(path: str) -> bool:',
          '190:     # 64 KiB, "rb", return True if missing'
        ].join('\n')
      }
    ]
    const idx = new Bm25Index(pyChunks)
    // STT-garbled "editáčnú vzetelnosť" still matches chunk a2 via diacritic folding + fuzzy edit distance, and pulls ALL chunks of analyza.py
    const sttHits = idx.search('editáčnú vzetelnosť', 4)
    expect(sttHits.length).toBeGreaterThan(0)
    expect(sttHits[0].chunk.id).toBe('a2')

    const fullFile = retrieveKnowledge(idx, pyChunks, 'Ako funguje je_zmeneny a prečo je tam rb?', 10, false, '176: najdi_sqlinjection')
    expect(fullFile.map((c) => c.id)).toEqual(['a1', 'a2', 'a3'])

    const syms = extractProjectSymbols(pyChunks)
    expect(syms).toContain('def _je_platna_ip(ip: str) [analyza.py:58]')
    expect(syms).toContain('def je_lookalike(a: str, b: str) [analyza.py:72]')

    const built = buildPrompt({
      question: 'Prečo pri je_zmeneny používaš režim rb a čo vráti ak súbor chýba?',
      kind: 'say',
      profile: { id: 'sb', name: 'SB', preset: 'security_lab', style: 'natural', notes: '', bilingualUa: true },
      answerLang: 'sk',
      bilingualUaHint: true,
      transcript: [],
      earlierQuestions: [],
      knowledge: fullFile,
      projectSymbols: syms,
      screen: { task: 'review', withCode: true, codeLang: 'python', ocrText: '176: def najdi_sqlinjection():' }
    })
    const sys = built.messages[0].content
    const body = String(built.messages[1].content)
    // Knowledge budget enlarged for code so all 3 chunks fit without dropping
    expect(built.stats.droppedChunks).toBe(0)
    expect(body).toContain('<project_symbols>')
    expect(body).toContain('def je_zmeneny(path: str) [analyza.py:185]')
    expect(sys).toContain('Verification & zero-guessing rule')
    expect(sys).toContain('Multi-part question checklist')
    expect(sys).toContain('Regex & boolean trace rule')
    expect(sys).toContain('Strict script guard')
    expect(sys).toMatch(/strict(?:ly)? in (?:pure|standard) Ukrainian/i)
    expect(sys).toContain('Code authority vs. screen')

    // Sample ukazka/* logs are automatically retained beside active code files
    const withSamples: Chunk[] = [
      ...pyChunks,
      { id: 'log1', documentId: 'authlog', docName: 'ukazka/auth.log', kind: 'code', section: 'ukazka/auth.log L1-5', filePath: 'ukazka/auth.log', lineStart: 1, lineEnd: 5, text: '1: Nov  9 10:01:02 host sshd[1]: Failed password' }
    ]
    const sampleHits = retrieveKnowledge(new Bm25Index(withSamples), withSamples, 'Kolko medzier je v datume?', 10)
    expect(sampleHits.some((c) => c.docName === 'ukazka/auth.log')).toBe(true)
  })

  it('splits scanned code at function boundaries without cutting functions in half and deduplicates identical files across DB and folders', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pragma-chunk-'))
    try {
      const linesA = [
        '# utils',
        'def helper_top():',
        '    return 1',
        '',
        ...Array.from({ length: 48 }, (_, i) => `def pad_${i}(): return ${i}`),
        'def zostav_incidenty(events):',
        ...Array.from({ length: 18 }, (_, i) => `    x_${i} = ${i}`),
        '    return sorted(events)',
        'def je_zmeneny(path):',
        '    return True',
        'def vypocitaj_hmac(secret):',
        '    return b"abc"'
      ].join('\n')
      mkdirSync(join(dir, 'nested'), { recursive: true })
      writeFileSync(join(dir, 'analyza.py'), linesA, 'utf8')
      // Exact duplicate file in nested/ directory should be deduplicated by SHA-256
      writeFileSync(join(dir, 'nested', 'analyza.py'), linesA, 'utf8')

      const scan = scanProjectDir(dir)
      expect(scan.docs).toHaveLength(1)
      expect(scan.docs[0].name).toBe('analyza.py')
      // zostav_incidenty stays intact inside a single chunk, and trailing small functions are named in section
      const zostavChunk = scan.docs[0].chunks.find((c) => c.text.includes('def zostav_incidenty'))
      expect(zostavChunk?.text).toContain('return sorted(events)')
      const hmacChunk = scan.docs[0].chunks.find((c) => c.text.includes('def je_zmeneny'))
      expect(hmacChunk?.section).toContain('je_zmeneny')
      expect(hmacChunk?.section).toContain('vypocitaj_hmac')

      const db = new Db(join(dir, 't.db'))
      db.addDocument(
        { id: 'd1', profileId: 'default', name: 'analyza.py', kind: 'code' },
        scan.docs[0].chunks.map((c, i) => ({ id: `c1-${i}`, ...c }))
      )
      db.addDocument(
        { id: 'd2', profileId: 'default', name: 'zadanie2/analyza.py', kind: 'code' },
        scan.docs[0].chunks.map((c, i) => ({ id: `c2-${i}`, ...c }))
      )
      expect(db.listDocs('default')).toHaveLength(1)
    } finally {
      try {
        rmSync(dir, { recursive: true, force: true })
      } catch {
        // Ignore Windows SQLite lock during cleanup
      }
    }
  })
})
