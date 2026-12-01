import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { htmlToText, scanProjectDir } from '../src/main/context/importers'
import { buildPrompt, detectLang } from '../src/main/context/prompt'
import { Bm25Index, extractLineNumbers, retrieveKnowledge, type Chunk } from '../src/main/context/retrieval'
import { classify } from '../src/main/session/detector'
import { DEFAULT_SETTINGS } from '../src/main/storage/settings'
import { chunkTelegramMessage, TelegramBridge, type FetchLike } from '../src/main/telegram/bridge'
import type { Profile, QuestionEvent } from '../src/shared/types'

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
})
