export type AutoScrollMode = 'screen' | 'voice' | 'pace' | 'off'

interface ItemFeatures {
  lineNums: Set<string>
  identifiers: Set<string>
  words: string[]
}

const IDENT_RE = /[a-zA-Z_][a-zA-Z0-9_]{2,}/g
const LINE_NUM_RE = /(?:\[(\d+)\]|(?:^|[\s(])L(\d+)\b)/gi
const SCREEN_GUTTER_NUM_RE = /(?:^|[\s|:\[\]()L])(\d{1,5})(?=\s|:|\||\]|\)|$)/gm
const WORD_RE = /[\p{L}\p{N}_]+/gu

function normalizeWords(text: string): string[] {
  const matches = text.toLowerCase().match(WORD_RE)
  if (!matches) return []
  return matches.filter((w) => w.length >= 3)
}

function stemMatches(spokenWord: string, itemWords: string[]): boolean {
  if (itemWords.includes(spokenWord)) return true
  if (spokenWord.length < 4) return false
  const prefix = spokenWord.slice(0, Math.min(spokenWord.length, 5))
  return itemWords.some((w) => w.length >= 4 && (w.startsWith(prefix) || spokenWord.startsWith(w.slice(0, Math.min(w.length, 5)))))
}

function extractItemFeatures(raw: string): ItemFeatures {
  const lineNums = new Set<string>()
  for (const m of raw.matchAll(LINE_NUM_RE)) {
    const num = m[1] || m[2]
    if (num) lineNums.add(num)
  }

  const identifiers = new Set<string>()
  for (const m of raw.matchAll(IDENT_RE)) {
    const id = m[0].toLowerCase()
    if (id.includes('_') || /[a-z][A-Z]/.test(m[0]) || id.length >= 4) {
      identifiers.add(id)
    }
  }

  const words = normalizeWords(raw)
  return { lineNums, identifiers, words }
}

export function extractSpokenTail(segments: { source: string; text: string }[], partialUser?: string): string {
  const recentUser = segments
    .filter((s) => s.source === 'user' && s.text.trim())
    .slice(-2)
    .map((s) => s.text.trim())
  if (partialUser?.trim()) recentUser.push(partialUser.trim())
  const combined = recentUser.join(' ').trim()
  if (!combined) return ''
  const tokens = combined.split(/\s+/)
  return tokens.slice(-22).join(' ')
}

export function matchSpokenLine(speech: string, itemTexts: string[], cursor: number): number | null {
  if (!speech.trim() || !itemTexts.length) return null

  const speechLower = speech.toLowerCase()
  const spokenNums = new Set(speechLower.match(/\b\d+\b/g) ?? [])
  const spokenIdents = new Set((speechLower.match(IDENT_RE) ?? []).map((s) => s.toLowerCase()))
  const spokenWords = Array.from(new Set(normalizeWords(speechLower)))

  if (!spokenNums.size && !spokenIdents.size && !spokenWords.length) return null

  let bestIdx: number | null = null
  let bestScore = 0

  for (let i = 0; i < itemTexts.length; i++) {
    const feat = extractItemFeatures(itemTexts[i])
    let rawScore = 0

    for (const num of spokenNums) {
      if (feat.lineNums.has(num)) rawScore += 6.0
    }

    for (const id of spokenIdents) {
      if (feat.identifiers.has(id)) {
        rawScore += id.includes('_') || id.length >= 5 ? 3.2 : 2.2
      }
    }

    for (const w of spokenWords) {
      if (feat.words.includes(w)) {
        rawScore += 1.15
      } else if (stemMatches(w, feat.words)) {
        rawScore += 0.85
      }
    }

    if (rawScore < 2.1) continue

    // Bias toward staying on track / stepping forward as the speaker moves down the file
    let rankScore = rawScore
    if (cursor >= 0) {
      if (i === cursor) rankScore += 0.2
      else if (i > cursor && i <= cursor + 6) rankScore += 0.5
      else if (i > cursor + 6) rankScore += 0.15
      else if (i < cursor - 2) rankScore -= 0.7
    }

    if (rankScore > bestScore) {
      bestScore = rankScore
      bestIdx = i
    }
  }

  return bestIdx
}

/**
 * Matches a full screen OCR snapshot (terminal / IDE viewport containing ~20-35 lines of code)
 * against rendered cheat-sheet items and anchors to the upper visible matching cluster.
 */
export function matchScreenLine(ocrText: string, itemTexts: string[], cursor: number): number | null {
  if (!ocrText.trim() || !itemTexts.length) return null

  const lower = ocrText.toLowerCase()
  const screenIdents = new Set((lower.match(IDENT_RE) ?? []).map((s) => s.toLowerCase()))
  const screenWords = new Set(normalizeWords(lower))
  const gutterNums = new Set<string>()
  for (const m of ocrText.matchAll(SCREEN_GUTTER_NUM_RE)) {
    if (m[1]) gutterNums.add(m[1])
  }

  if (!screenIdents.size && !screenWords.size && !gutterNums.size) return null

  const scores = itemTexts.map((raw) => {
    const feat = extractItemFeatures(raw)
    let identHits = 0
    for (const rawId of raw.match(IDENT_RE) ?? []) {
      const id = rawId.toLowerCase()
      if (!screenIdents.has(id)) continue
      const isUniqueSymbol = id.includes('_') || /\d/.test(id) || /[a-z][A-Z]/.test(rawId)
      if (isUniqueSymbol) identHits += 3.0
      else if (id.length >= 4) identHits += 1.1
    }

    let wordHits = 0
    for (const w of feat.words) {
      if (screenWords.has(w)) wordHits += 0.9
    }

    let lineNumHit = 0
    for (const num of feat.lineNums) {
      if (gutterNums.has(num)) lineNumHit += 3.2
    }

    // Require either solid code-token evidence (>= 2.2) or a line-number match corroborated by code words/tokens.
    const textScore = identHits + Math.min(wordHits, 3.6)
    if (textScore >= 2.2) return textScore + lineNumHit
    if (lineNumHit > 0 && textScore >= 0.9) return textScore + lineNumHit
    return 0
  })

  // Anchor to the start of the strongest contiguous matching cluster so the visible block stays top-to-bottom.
  let bestClusterStart: number | null = null
  let bestClusterScore = 0
  for (let i = 0; i < scores.length; i++) {
    if (scores[i] <= 0) continue
    let cluster = scores[i]
    for (let j = i + 1; j < Math.min(scores.length, i + 4); j++) {
      if (scores[j] <= 0) break
      cluster += scores[j] * 0.65
    }
    if (cursor >= 0 && Math.abs(i - cursor) <= 2) cluster += 0.25
    if (cluster > bestClusterScore) {
      bestClusterScore = cluster
      bestClusterStart = i
    }
  }

  return bestClusterStart
}
