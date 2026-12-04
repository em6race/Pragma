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

function foldAscii(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
}

function editDist(a: string, b: string): number {
  if (a === b) return 0
  const m = a.length
  const n = b.length
  if (Math.abs(m - n) > 3) return 99
  const dp = Array.from({ length: n + 1 }, (_, j) => j)
  for (let i = 1; i <= m; i++) {
    let prev = dp[0]
    dp[0] = i
    for (let j = 1; j <= n; j++) {
      const tmp = dp[j]
      dp[j] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[j], dp[j - 1])
      prev = tmp
    }
  }
  return dp[n]
}

/** Matches a doc by exact or Whisper-fuzzy filename/stem (e.g. "strasa.sh" / "stráce.sh" -> "strazca.sh"). */
function matchDocByFilename(codeChunks: Chunk[], text: string): string | undefined {
  if (!text.trim()) return undefined
  const low = foldAscii(text)
  const rawTokens = low.match(/[a-z0-9_.-]{4,}/g) ?? []
  const tokens = rawTokens.map((tok) => tok.replace(/\.[a-z0-9]{1,5}$/, '')).filter((t) => t.length >= 4)

  const seenDocs = new Set<string>()
  let bestDoc: string | undefined
  let bestDist = Infinity
  for (const ch of codeChunks) {
    if (seenDocs.has(ch.documentId)) continue
    seenDocs.add(ch.documentId)
    const rawName = ch.filePath ?? ch.docName
    const base = foldAscii(rawName.split('/').pop() ?? '')
    const stem = base.replace(/\.[^.]+$/, '')
    if ((base && low.includes(base)) || (stem.length >= 4 && low.includes(stem))) return ch.documentId
    if (stem.length < 4) continue
    const maxD = stem.length >= 6 ? 2 : 1
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i]
      const hasExt = rawTokens[i] !== tok
      const d = editDist(tok, stem)
      if (d <= maxD && (d < bestDist || (d === bestDist && hasExt))) {
        bestDist = d
        bestDoc = ch.documentId
      }
    }
  }
  return bestDoc
}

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
  stopLine: number
  blockTitle: string
  blockIndex: number
  totalBlocks: number
  blockStartLine: number
  blockEndLine: number
  startsBlock: boolean
  endsBlock: boolean
}

function detectBlockLabel(raw: string): string | null {
  const bashCase = /^\s{0,4}([A-Za-z_][A-Za-z0-9_-]*)\)\s*(?:#.*)?$/.exec(raw)
  if (bashCase && bashCase[1] !== 'esac') return bashCase[1]
  const bashFn = /^\s*(?:function\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*\(\s*\)\s*\{/.exec(raw)
  if (bashFn) return `${bashFn[1]}()`
  const pyDef = /^(?:async\s+)?(?:def|class)\s+([A-Za-z_]\w*)/.exec(raw)
  if (pyDef) return pyDef[1]
  const pySection = /^#\s*===+\s*(?:\d+\.\s*)?([^=]+?)\s*===*\s*$/.exec(raw)
  if (pySection) return pySection[1].trim()
  const jsTsFn = /^(?:export\s+(?:default\s+)?)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/.exec(raw)
  if (jsTsFn) return `${jsTsFn[1]}()`
  const goRsFn = /^(?:pub\s+)?fn\s+([A-Za-z_]\w*)|^func\s+(?:\([^)]+\)\s+)?([A-Za-z_]\w*)/.exec(raw)
  if (goRsFn) return `${goRsFn[1] ?? goRsFn[2]}()`
  const cFn = /^(?:static\s+|inline\s+|extern\s+)*(?:void|int|char|long|size_t|double|float|bool)\s*\*?\s*([A-Za-z_]\w*)\s*\([^;]*$/.exec(raw)
  if (cFn) return `${cFn[1]}()`
  return null
}

/** Splits source lines into logical function/phase blocks so stops only happen when a new function starts. */
export function splitIntoCodeBlocks(nonEmptyNums: number[], byLine: Map<number, string>, fallbackWindow = 90): { startLine: number; endLine: number; label: string; lines: number[] }[] {
  const blocks: { startLine: number; endLine: number; label: string; lines: number[] }[] = []
  let curLabel = 'Start / Header'
  let curLines: number[] = []

  const flush = () => {
    if (!curLines.length) return
    blocks.push({ startLine: curLines[0], endLine: curLines[curLines.length - 1], label: curLabel, lines: curLines })
    curLines = []
  }

  for (const ln of nonEmptyNums) {
    const raw = byLine.get(ln) ?? ''
    const label = detectBlockLabel(raw)
    if (label && curLines.length > 0) {
      flush()
      curLabel = label
    } else if (label && curLines.length === 0) {
      curLabel = label
    }
    curLines.push(ln)
    if (!label && curLines.length >= fallbackWindow) {
      // Only break an unstructured file with no functions at all after fallbackWindow lines.
      const hasAnyLabelAhead = nonEmptyNums.some((n) => n > ln && detectBlockLabel(byLine.get(n) ?? '') !== null)
      if (!hasAnyLabelAhead) {
        flush()
        curLabel = `L${ln + 1}+`
      }
    }
  }
  flush()

  // Merge tiny trailing catch-all (`*) ;; esac`, <= 6 lines) into the preceding block so the last function ends cleanly at EOF.
  if (blocks.length >= 2 && blocks[blocks.length - 1].lines.length <= 6 && /^\s*\*\)/.test(byLine.get(blocks[blocks.length - 1].startLine) ?? '')) {
    const tail = blocks.pop()!
    const prev = blocks[blocks.length - 1]
    prev.lines.push(...tail.lines)
    prev.endLine = tail.endLine
  }
  return blocks
}

/**
 * Splits a source file into chunks aligned to function/class/section boundaries so no function
 * is cut in half across chunks, and every chunk's section lists all functions it contains.
 */
export function chunkSourceLines(relPath: string, rawText: string, maxLines = 55, maxChars = 2800): { section: string; text: string; filePath: string; lineStart: number; lineEnd: number }[] {
  const lines = rawText.replace(/\r/g, '').split('\n')
  if (!SOURCE_FILE_RE.test(relPath)) {
    const out: { section: string; text: string; filePath: string; lineStart: number; lineEnd: number }[] = []
    for (let i = 0; i < lines.length; i += 65) {
      const slice = lines.slice(i, i + 65)
      const numbered = slice.map((ln, idx) => `${i + idx + 1}: ${ln}`).join('\n').trim()
      if (!numbered) continue
      out.push({ section: `${relPath} L${i + 1}-${i + slice.length}`, text: numbered, filePath: relPath, lineStart: i + 1, lineEnd: i + slice.length })
    }
    return out
  }

  const byLine = new Map<number, string>()
  const nonEmptyNums: number[] = []
  lines.forEach((raw, idx) => {
    const ln = idx + 1
    byLine.set(ln, raw)
    if (raw.trim() !== '') nonEmptyNums.push(ln)
  })
  if (!nonEmptyNums.length) return []

  const blocks = splitIntoCodeBlocks(nonEmptyNums, byLine, maxLines)
  const out: { section: string; text: string; filePath: string; lineStart: number; lineEnd: number }[] = []

  let groupLines: number[] = []
  let groupLabels: string[] = []
  const flushGroup = () => {
    if (!groupLines.length) return
    const from = groupLines[0]
    const to = groupLines[groupLines.length - 1]
    const text = groupLines.map((ln) => `${ln}: ${byLine.get(ln) ?? ''}`).join('\n').trim()
    if (text) {
      const uniqLabels = [...new Set(groupLabels.filter((l) => l && l !== 'Start / Header'))]
      const headLabel = uniqLabels.length ? uniqLabels.slice(0, 5).join(', ') : `L${from}-${to}`
      out.push({
        section: `${relPath} · ${headLabel} L${from}-${to}`,
        text,
        filePath: relPath,
        lineStart: from,
        lineEnd: to
      })
    }
    groupLines = []
    groupLabels = []
  }

  for (const blk of blocks) {
    // Oversized single function (> maxLines * 1.4): emit as its own function sub-slices preserving block label
    if (blk.lines.length > Math.round(maxLines * 1.4)) {
      flushGroup()
      for (let i = 0; i < blk.lines.length; i += maxLines) {
        const sub = blk.lines.slice(i, i + maxLines)
        const from = sub[0]
        const to = sub[sub.length - 1]
        const text = sub.map((ln) => `${ln}: ${byLine.get(ln) ?? ''}`).join('\n').trim()
        if (text) {
          out.push({
            section: `${relPath} · ${blk.label} L${from}-${to}`,
            text,
            filePath: relPath,
            lineStart: from,
            lineEnd: to
          })
        }
      }
      continue
    }
    const blkChars = blk.lines.reduce((s, ln) => s + (byLine.get(ln)?.length ?? 0) + 6, 0)
    const curChars = groupLines.reduce((s, ln) => s + (byLine.get(ln)?.length ?? 0) + 6, 0)
    if (groupLines.length > 0 && (groupLines.length + blk.lines.length > maxLines || curChars + blkChars > maxChars)) {
      flushGroup()
    }
    groupLines.push(...blk.lines)
    if (blk.label && blk.label !== 'Start / Header') groupLabels.push(blk.label)
  }
  flushGroup()
  return out
}

/** Extracts up to `windowLines` non-empty lines within the current logical function/block without crossing into the next function. */
export function extractCodeSlice(
  index: Bm25Index,
  allChunks: Chunk[],
  query: string,
  contextHint = '',
  startLine = 1,
  windowLines = 40,
  preferredDocId?: string
): CodeSliceResult | null {
  const codeChunks = allChunks.filter((c) => c.kind === 'code')
  if (!codeChunks.length) return null

  const searchHits = index.search(contextHint ? `${query} ${contextHint}` : query, 12)
  const docId =
    (preferredDocId && codeChunks.some((c) => c.documentId === preferredDocId) ? preferredDocId : undefined) ??
    matchDocByFilename(codeChunks, query) ??
    matchDocByFilename(codeChunks, contextHint) ??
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
  const blocks = splitIntoCodeBlocks(nonEmptyNums, byLine, Math.max(windowLines * 2, 80))
  const idx = blocks.findIndex((b) => b.endLine >= startLine)
  if (idx < 0) return null
  const block = blocks[idx]
  const remainingInBlock = block.lines.filter((ln) => ln >= startLine)
  if (!remainingInBlock.length) return null
  const picked = remainingInBlock.slice(0, windowLines)
  const from = picked[0]
  const to = picked[picked.length - 1]
  const startsBlock = from === block.startLine
  const endsBlock = to === block.endLine
  const sliceLines = picked.map((ln) => `${ln}: ${byLine.get(ln) ?? ''}`)
  const docName = docChunks[0].filePath || docChunks[0].docName
  return {
    docId,
    docName,
    startLine: from,
    endLine: to,
    totalLines,
    stopLine: totalLines,
    blockTitle: block.label,
    blockIndex: idx + 1,
    totalBlocks: blocks.length,
    blockStartLine: block.startLine,
    blockEndLine: block.endLine,
    startsBlock,
    endsBlock,
    chunk: {
      id: `${docId}:walk:${from}-${to}`,
      documentId: docId,
      docName,
      kind: 'code',
      section: `${docName} · ${block.label} L${from}-${to}`,
      text: sliceLines.join('\n'),
      filePath: docChunks[0].filePath,
      lineStart: from,
      lineEnd: to
    }
  }
}

/** Finds a specific named function/block mentioned in the query or visible screen text and returns only that function's lines. */
export function extractFunctionBlock(
  allChunks: Chunk[],
  query: string,
  contextHint = '',
  startLine = 1,
  windowLines = 40,
  preferredDocId?: string
): CodeSliceResult | null {
  const codeChunks = allChunks.filter((c) => c.kind === 'code')
  if (!codeChunks.length) return null

  const byDoc = new Map<string, Chunk[]>()
  for (const ch of codeChunks) {
    if (preferredDocId && ch.documentId !== preferredDocId) continue
    const arr = byDoc.get(ch.documentId) ?? []
    arr.push(ch)
    byDoc.set(ch.documentId, arr)
  }

  const qTokens = new Set((query.toLowerCase().match(/[a-z_][a-z0-9_-]{2,}/g) ?? []))
  const hintTokens = new Set((contextHint.toLowerCase().match(/[a-z_][a-z0-9_-]{2,}/g) ?? []))
  const preferredByName = matchDocByFilename(codeChunks, query) ?? matchDocByFilename(codeChunks, contextHint)

  let best: {
    docId: string
    docChunks: Chunk[]
    byLine: Map<number, string>
    blocks: ReturnType<typeof splitIntoCodeBlocks>
    idx: number
    totalLines: number
    score: number
  } | null = null

  for (const [docId, rawDocChunks] of byDoc) {
    const docChunks = [...rawDocChunks].sort((a, b) => (a.lineStart ?? 0) - (b.lineStart ?? 0))
    const byLine = new Map<number, string>()
    for (const ch of docChunks) {
      for (const raw of ch.text.split('\n')) {
        const m = /^(\d+):\s?(.*)$/.exec(raw)
        if (!m) continue
        const ln = Number(m[1])
        if (!byLine.has(ln)) byLine.set(ln, m[2])
      }
    }
    const nonEmptyNums = [...byLine.keys()].filter((ln) => (byLine.get(ln) ?? '').trim() !== '').sort((a, b) => a - b)
    if (!nonEmptyNums.length) continue
    const totalLines = nonEmptyNums[nonEmptyNums.length - 1]
    const blocks = splitIntoCodeBlocks(nonEmptyNums, byLine, Math.max(windowLines * 2, 80))
    const docBonus = preferredByName === docId ? 5 : 0

    for (let idx = 0; idx < blocks.length; idx++) {
      const lbl = blocks[idx].label.replace(/\(\)$/, '').toLowerCase()
      if (!lbl || lbl === 'start / header' || lbl.length < 3) continue
      let score = 0
      if (qTokens.has(lbl)) score += 20
      else if (hintTokens.has(lbl)) score += 10
      if (score === 0) continue
      score += docBonus
      if (!best || score > best.score) {
        best = { docId, docChunks, byLine, blocks, idx, totalLines, score }
      }
    }
  }

  if (!best) return null
  const block = best.blocks[best.idx]
  const fromFloor = Math.max(block.startLine, startLine)
  const remainingInBlock = block.lines.filter((ln) => ln >= fromFloor)
  if (!remainingInBlock.length) return null
  const picked = remainingInBlock.slice(0, windowLines)
  const from = picked[0]
  const to = picked[picked.length - 1]
  const sliceLines = picked.map((ln) => `${ln}: ${best.byLine.get(ln) ?? ''}`)
  const docName = best.docChunks[0].filePath || best.docChunks[0].docName
  return {
    docId: best.docId,
    docName,
    startLine: from,
    endLine: to,
    totalLines: best.totalLines,
    stopLine: block.endLine,
    blockTitle: block.label,
    blockIndex: 1,
    totalBlocks: 1,
    blockStartLine: block.startLine,
    blockEndLine: block.endLine,
    startsBlock: from === block.startLine,
    endsBlock: to === block.endLine,
    chunk: {
      id: `${best.docId}:fn:${from}-${to}`,
      documentId: best.docId,
      docName,
      kind: 'code',
      section: `${docName} · ${block.label} L${from}-${to}`,
      text: sliceLines.join('\n'),
      filePath: best.docChunks[0].filePath,
      lineStart: from,
      lineEnd: to
    }
  }
}

/**
 * Extracts a compact list of function/class/section signatures with [file:line] anchors
 * so prompts always expose the full file symbol map regardless of screen scroll position.
 */
export function extractProjectSymbols(allChunks: Chunk[], maxSymbols = 45): string[] {
  const codeChunks = allChunks.filter((c) => c.kind === 'code').sort((a, b) => (a.lineStart ?? 0) - (b.lineStart ?? 0))
  const out: string[] = []
  const seen = new Set<string>()
  for (const ch of codeChunks) {
    const file = (ch.filePath ?? ch.docName).split('/').pop() ?? ch.docName
    for (const raw of ch.text.split('\n')) {
      const m = /^(\d+):\s*(.+)$/.exec(raw)
      if (!m) continue
      const ln = m[1]
      const body = m[2].trim()
      const sig =
        /^(?:async\s+)?(?:def|class)\s+[A-Za-z_]\w*\s*(?:\([^)]*\))?/.exec(body)?.[0] ??
        /^(?:export\s+(?:default\s+)?)?(?:async\s+)?function\s+[A-Za-z_$][\w$]*\s*(?:\([^)]*\))?/.exec(body)?.[0] ??
        /^[A-Za-z_][A-Za-z0-9_]*\s*\(\s*\)\s*\{/.exec(body)?.[0]?.replace(/\{\s*$/, '').trim() ??
        /^(?:pub\s+)?(?:fn|func)\s+[A-Za-z_]\w*\s*(?:\([^)]*\))?/.exec(body)?.[0]
      if (!sig) continue
      const entry = `${sig} [${file}:${ln}]`
      if (seen.has(entry)) continue
      seen.add(entry)
      out.push(entry)
      if (out.length >= maxSymbols) return out
    }
  }
  return out
}

export function retrieveKnowledge(index: Bm25Index, allChunks: Chunk[], query: string, k = 6, wholeCode = false, contextHint = ''): Chunk[] {
  const lineNums = extractLineNumbers(query)
  const hits: Chunk[] = []
  const seen = new Set<string>()
  const qLow = `${query} ${contextHint}`.toLowerCase()
  const codeChunks = allChunks.filter((c) => c.kind === 'code')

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
  const searchHits = index.search(searchQuery, Math.max(k * 2, 12))

  // Identify the active source file (if any) so defense answers never miss functions scrolled off screen.
  const namedDoc = matchDocByFilename(codeChunks, query) ?? matchDocByFilename(codeChunks, contextHint)
  const activeCodeDoc =
    namedDoc ??
    searchHits.find((r) => r.chunk.kind === 'code' && SOURCE_FILE_RE.test(r.chunk.filePath ?? r.chunk.docName))?.chunk.documentId ??
    searchHits.find((r) => r.chunk.kind === 'code')?.chunk.documentId ??
    codeChunks.find((c) => SOURCE_FILE_RE.test(c.filePath ?? c.docName))?.documentId

  if (wholeCode) {
    const fallbackDoc = activeCodeDoc ?? codeChunks[0]?.documentId
    if (fallbackDoc) {
      const fileChunks = codeChunks.filter((c) => c.documentId === fallbackDoc).sort((a, b) => (a.lineStart ?? 0) - (b.lineStart ?? 0))
      for (const ch of fileChunks) {
        if (!seen.has(ch.id)) {
          seen.add(ch.id)
          hits.push(ch)
          if (hits.length >= k) return hits
        }
      }
    }
  } else if (activeCodeDoc) {
    // Include the complete active source file while reserving slots so ukazka/* samples and lectures always fit alongside it.
    const fileChunks = codeChunks.filter((c) => c.documentId === activeCodeDoc).sort((a, b) => (a.lineStart ?? 0) - (b.lineStart ?? 0))
    const codeSlotCap = Math.max(1, k - 4)
    let codeChars = 0
    for (const ch of fileChunks) {
      if (hits.length >= codeSlotCap || codeChars + ch.text.length > 14_000) break
      if (!seen.has(ch.id)) {
        seen.add(ch.id)
        hits.push(ch)
        codeChars += ch.text.length
      }
    }
  }

  for (const r of searchHits) {
    if (seen.has(r.chunk.id)) continue
    seen.add(r.chunk.id)
    hits.push(r.chunk)
    if (hits.length >= k) break
  }

  // Ensure sample/log fixtures (e.g. ukazka/auth.log, ukazka/web.log) are included alongside the active code file
  // whenever slots remain so concrete-input questions (e.g. date spacing, log formats) are answered from real examples.
  if (activeCodeDoc && !wholeCode && hits.length < k) {
    const sampleDocs = codeChunks.filter((c) => c.documentId !== activeCodeDoc && !SOURCE_FILE_RE.test(c.filePath ?? c.docName))
    for (const ch of sampleDocs) {
      if (hits.length >= k) break
      if (!seen.has(ch.id)) {
        seen.add(ch.id)
        hits.push(ch)
      }
    }
  }

  // Overview fallback: when a broad project question shares no BM25 tokens, seed leading code chunks + a sample log/data chunk if present.
  if (!hits.length) {
    const srcChunks = codeChunks.filter((c) => SOURCE_FILE_RE.test(c.filePath ?? c.docName))
    const dataChunks = codeChunks.filter((c) => !SOURCE_FILE_RE.test(c.filePath ?? c.docName))
    const cap = wholeCode ? k : Math.min(3, k)
    const srcCap = dataChunks.length && cap >= 3 ? cap - 1 : cap
    for (const ch of srcChunks) {
      if (hits.length >= srcCap) break
      hits.push(ch)
    }
    for (const ch of dataChunks) {
      if (hits.length >= cap) break
      hits.push(ch)
    }
  }
  return hits
}

/** Cheap stemmer with Latin diacritic folding so STT Slovak accents match code identifiers and docs cleanly. */
export function tokenize(text: string): string[] {
  return (foldAscii(text).match(/[\p{L}\p{N}+#.]+/gu) ?? [])
    .map((w) => w.replace(/^\.+|\.+$/g, ''))
    .filter((w) => (w.length > 1 || /^\d$/.test(w)) && !STOP.has(w))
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
    const rawTerms = [...new Set(tokenize(query))]
    const expanded: { term: string; weight: number }[] = []
    const vocabKeys = [...this.df.keys()]
    for (const t of rawTerms) {
      if (this.df.has(t)) {
        expanded.push({ term: t, weight: 1 })
        continue
      }
      if (t.length < 5) continue
      const maxD = t.length >= 8 ? 2 : 1
      let bestTerm: string | null = null
      let bestDist = Infinity
      for (const cand of vocabKeys) {
        if (cand.length < 4 || Math.abs(cand.length - t.length) > maxD) continue
        const d = editDist(t, cand)
        if (d <= maxD && d < bestDist) {
          bestDist = d
          bestTerm = cand
        }
      }
      if (bestTerm) expanded.push({ term: bestTerm, weight: 0.7 })
    }

    const N = this.docs.length
    const k1 = 1.2
    const b = 0.75
    return this.docs
      .map((d) => {
        let score = 0
        for (const { term, weight } of expanded) {
          const f = d.tf.get(term)
          if (!f) continue
          const df = this.df.get(term) ?? 0
          const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5))
          score += weight * ((idf * f * (k1 + 1)) / (f + k1 * (1 - b + (b * d.len) / (this.avgLen || 1))))
        }
        return { chunk: d.chunk, score }
      })
      .filter((r) => r.score > 0)
      .sort((x, y) => y.score - x.score)
      .slice(0, k)
  }
}
