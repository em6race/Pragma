export interface Chunk {
  id: string
  documentId: string
  docName: string
  kind: 'code' | 'lecture' | 'cv' | 'jd' | 'notes'
  section: string
  text: string
  filePath?: string
  lineStart?: number
  lineEnd?: number
}

const HEADING = /^(#{1,6}\s+.+|[A-ZА-ЯІЇЄҐ][A-ZА-ЯІЇЄҐ0-9 &/,-]{2,60}:?|.{2,60}:)$/u

/** I split on headings and blank lines into ~maxChars pieces, keeping the nearest heading as the section label. */
export function chunkText(text: string, maxChars = 700): { section: string; text: string }[] {
  const out: { section: string; text: string }[] = []
  let section = ''
  let buf: string[] = []
  const flush = () => {
    const t = buf.join('\n').trim()
    if (t) out.push({ section, text: t })
    buf = []
  }
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    const line = raw.trimEnd()
    const trimmed = line.trim()
    if (trimmed && trimmed.length <= 60 && HEADING.test(trimmed) && !/[.!?]$/.test(trimmed)) {
      flush()
      section = trimmed.replace(/^#+\s*/, '').replace(/:$/, '')
      continue
    }
    if (!trimmed) {
      if (buf.join('\n').length > maxChars / 2) flush()
      continue
    }
    if (buf.join('\n').length + line.length > maxChars) flush()
    if (line.length > maxChars) {
      // I prefer a break at whitespace; a run without any (minified text, long URLs) I cut hard so nothing is lost.
      for (const piece of line.match(new RegExp(`.{1,${maxChars}}(\\s|$)|.{${maxChars}}`, 'gs')) ?? [line]) {
        buf.push(piece)
        flush()
      }
      continue
    }
    buf.push(line)
  }
  flush()
  return out
}

const STOP = new Set(
  'the a an and or of to in on for with is are was were be been it this that you your i my me we our what how why when where which who do does did can could would should about tell me ako prečo čo kde kedy ktorý ktoré aký tento táto toto v vo na s so po pri k ku zo z pre o do že sa je sú bol bola vysvetli vysvetlite popíšte и во с по к ко из за от до для об что как это этот эта вы ваш ваши я мой мне мы наш ли не да но а или же бы то так расскажите расскажи опишите і та у із про як це цей ця ви ваш я мій мені ми наш чи так розкажіть поясніть опыт опыта опытом experience досвід досвіду работы работа роботи робота'.split(
    ' '
  )
)

const LINE_REF_RE =
  /(?:(?<!\p{L})(?:рядок|рядку|рядка|рядки|строк[аеуці]|riad(?:ok|ku|ky|kom)|lines?|rows?)\s*#?\s*(\d{1,5})(?!\p{L})|(?<![\p{L}\d])L(\d{1,5})(?!\p{L})|(?<!\p{L})(\d{1,5})\s*[-.]?\s*(?:строці|строке|строка|рядку|рядка|рядок|riadku|riadok|lines?)(?!\p{L}))/giu

export function extractLineNumbers(query: string): number[] {
  const out: number[] = []
  let m: RegExpExecArray | null
  LINE_REF_RE.lastIndex = 0
  while ((m = LINE_REF_RE.exec(query)) !== null) {
    const raw = m[1] ?? m[2] ?? m[3]
    const n = Number(raw)
    if (Number.isFinite(n) && n > 0 && !out.includes(n)) out.push(n)
  }
  return out
}

function sliceLineWindow(chunk: Chunk, targetLine: number, radius = 15): Chunk {
  const lines = chunk.text.split('\n')
  const selected = lines.filter((raw) => {
    const m = /^(\d+):/.exec(raw)
    if (!m) return true
    const ln = Number(m[1])
    return ln >= targetLine - radius && ln <= targetLine + radius
  })
  if (!selected.length) return chunk
  return { ...chunk, section: `${chunk.section} [L${targetLine}]`.trim(), text: selected.join('\n') }
}

const SOURCE_FILE_RE = /\.(?:sh|bash|py|c|cpp|h|hpp|ts|tsx|js|jsx|go|rs|java|sql|awk|sed)$/i

export interface CodeSliceResult {
  chunk: Chunk
  docId: string
  docName: string
  startLine: number
  endLine: number
  totalLines: number
}

/** Extracts an exact numbered-line slice `[startLine .. startLine + windowLines - 1]` from the active source file for chunked walkthroughs. */
export function extractCodeSlice(
  index: Bm25Index,
  allChunks: Chunk[],
  query: string,
  contextHint = '',
  startLine = 1,
  windowLines = 45,
  preferredDocId?: string
): CodeSliceResult | null {
  const codeChunks = allChunks.filter((c) => c.kind === 'code')
  if (!codeChunks.length) return null

  const qLow = `${query} ${contextHint}`.toLowerCase()
  const searchHits = index.search(contextHint ? `${query} ${contextHint}` : query, 12)
  const docId =
    (preferredDocId && codeChunks.some((c) => c.documentId === preferredDocId) ? preferredDocId : undefined) ??
    codeChunks.find((c) => {
      const base = (c.filePath ?? c.docName).split('/').pop()?.toLowerCase() ?? ''
      const stem = base.replace(/\.[^.]+$/, '')
      return (base && qLow.includes(base)) || (stem.length >= 4 && qLow.includes(stem))
    })?.documentId ??
    searchHits.find((r) => r.chunk.kind === 'code' && SOURCE_FILE_RE.test(r.chunk.filePath ?? r.chunk.docName))?.chunk.documentId ??
    searchHits.find((r) => r.chunk.kind === 'code')?.chunk.documentId ??
    codeChunks.find((c) => SOURCE_FILE_RE.test(c.filePath ?? c.docName))?.documentId ??
    codeChunks[0].documentId

  const docChunks = codeChunks.filter((c) => c.documentId === docId).sort((a, b) => (a.lineStart ?? 0) - (b.lineStart ?? 0))
  const byLine = new Map<number, string>()
  for (const ch of docChunks) {
    for (const raw of ch.text.split('\n')) {
      const m = /^(\d+):\s?(.*)$/.exec(raw)
      if (!m) continue
      const ln = Number(m[1])
      if (!byLine.has(ln)) byLine.set(ln, m[2])
    }
  }
  if (!byLine.size) return null
  const nonEmptyNums = [...byLine.keys()].filter((ln) => (byLine.get(ln) ?? '').trim() !== '').sort((a, b) => a - b)
  if (!nonEmptyNums.length) return null
  const totalLines = nonEmptyNums[nonEmptyNums.length - 1]
  const remaining = nonEmptyNums.filter((ln) => ln >= startLine)
  if (!remaining.length) return null
  const picked = remaining.slice(0, windowLines)
  const from = picked[0]
  const to = picked[picked.length - 1]
  const sliceLines = picked.map((ln) => `${ln}: ${byLine.get(ln) ?? ''}`)
  const docName = docChunks[0].filePath || docChunks[0].docName
  return {
    docId,
    docName,
    startLine: from,
    endLine: to,
    totalLines,
    chunk: {
      id: `${docId}:walk:${from}-${to}`,
      documentId: docId,
      docName,
      kind: 'code',
      section: `${docName} L${from}-${to}`,
      text: sliceLines.join('\n'),
      filePath: docChunks[0].filePath,
      lineStart: from,
      lineEnd: to
    }
  }
}

export function retrieveKnowledge(index: Bm25Index, allChunks: Chunk[], query: string, k = 6, wholeCode = false, contextHint = ''): Chunk[] {
  const lineNums = extractLineNumbers(query)
  const hits: Chunk[] = []
  const seen = new Set<string>()
  const qLow = `${query} ${contextHint}`.toLowerCase()

  if (lineNums.length) {
    const matching: { ch: Chunk; bonus: number }[] = []
    for (const ch of allChunks) {
      if (!ch.lineStart || !ch.lineEnd) continue
      const target = lineNums.find((n) => n >= ch.lineStart! && n <= ch.lineEnd!)
      if (target !== undefined && !seen.has(ch.id)) {
        seen.add(ch.id)
        const fp = (ch.filePath ?? ch.docName).toLowerCase()
        const bonus = fp && qLow.includes(fp.split('/').pop() ?? fp) ? 0 : 1
        matching.push({ ch: sliceLineWindow(ch, target), bonus })
      }
    }
    matching.sort((a, b) => a.bonus - b.bonus)
    for (const m of matching) {
      hits.push(m.ch)
      if (hits.length >= k) return hits
    }
  }

  const searchQuery = contextHint ? `${query} ${contextHint}` : query
  const searchHits = index.search(searchQuery, k * 2)
  if (wholeCode) {
    const codeChunks = allChunks.filter((c) => c.kind === 'code')
    // Prefer a code file whose name/stem appears in the query, screen OCR, or recent transcript; then BM25 code match; then real source files over .txt/.log.
    const namedMatch = codeChunks.find((c) => {
      const base = (c.filePath ?? c.docName).split('/').pop()?.toLowerCase() ?? ''
      const stem = base.replace(/\.[^.]+$/, '')
      return (base && qLow.includes(base)) || (stem.length >= 4 && qLow.includes(stem))
    })
    const matchedCodeDoc =
      namedMatch?.documentId ??
      searchHits.find((r) => r.chunk.kind === 'code' && SOURCE_FILE_RE.test(r.chunk.filePath ?? r.chunk.docName))?.chunk.documentId ??
      searchHits.find((r) => r.chunk.kind === 'code')?.chunk.documentId ??
      codeChunks.find((c) => SOURCE_FILE_RE.test(c.filePath ?? c.docName))?.documentId ??
      codeChunks[0]?.documentId
    if (matchedCodeDoc) {
      const fileChunks = codeChunks
        .filter((c) => c.documentId === matchedCodeDoc)
        .sort((a, b) => (a.lineStart ?? 0) - (b.lineStart ?? 0))
      for (const ch of fileChunks) {
        if (!seen.has(ch.id)) {
          seen.add(ch.id)
          hits.push(ch)
          if (hits.length >= k) return hits
        }
      }
    }
  }

  for (const r of searchHits) {
    if (seen.has(r.chunk.id)) continue
    seen.add(r.chunk.id)
    hits.push(r.chunk)
    if (hits.length >= k) break
  }

  // Overview fallback: when a broad project question shares no BM25 tokens, seed leading code chunks.
  if (!hits.length) {
    const sortedCode = [
      ...allChunks.filter((c) => c.kind === 'code' && SOURCE_FILE_RE.test(c.filePath ?? c.docName)),
      ...allChunks.filter((c) => c.kind === 'code' && !SOURCE_FILE_RE.test(c.filePath ?? c.docName))
    ]
    for (const ch of sortedCode) {
      hits.push(ch)
      if (hits.length >= (wholeCode ? k : Math.min(3, k))) break
    }
  }
  return hits
}

/** Cheap stemmer: I rely on prefix truncation — enough for BM25 over RU/UA morphology on a few pages of CV. */
export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}+#.]+/gu) ?? [])
    .map((w) => w.replace(/^\.+|\.+$/g, ''))
    .filter((w) => w.length > 1 && !STOP.has(w))
    .map((w) => (w.length > 6 && /\p{Script=Cyrillic}/u.test(w) ? w.slice(0, 6) : w.length > 8 ? w.slice(0, 8) : w))
}

export class Bm25Index {
  private docs: { chunk: Chunk; tf: Map<string, number>; len: number }[] = []
  private df = new Map<string, number>()
  private avgLen = 0

  constructor(chunks: Chunk[]) {
    for (const chunk of chunks) {
      const toks = tokenize(`${chunk.section} ${chunk.text}`)
      const tf = new Map<string, number>()
      for (const t of toks) tf.set(t, (tf.get(t) ?? 0) + 1)
      for (const t of tf.keys()) this.df.set(t, (this.df.get(t) ?? 0) + 1)
      this.docs.push({ chunk, tf, len: toks.length })
    }
    this.avgLen = this.docs.reduce((n, d) => n + d.len, 0) / Math.max(1, this.docs.length)
  }

  get size(): number {
    return this.docs.length
  }

  search(query: string, k: number): { chunk: Chunk; score: number }[] {
    const q = [...new Set(tokenize(query))]
    const N = this.docs.length
    const k1 = 1.2
    const b = 0.75
    return this.docs
      .map((d) => {
        let score = 0
        for (const t of q) {
          const f = d.tf.get(t)
          if (!f) continue
          const df = this.df.get(t) ?? 0
          const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5))
          score += (idf * f * (k1 + 1)) / (f + k1 * (1 - b + (b * d.len) / (this.avgLen || 1)))
        }
        return { chunk: d.chunk, score }
      })
      .filter((r) => r.score > 0)
      .sort((x, y) => y.score - x.score)
      .slice(0, k)
  }
}
