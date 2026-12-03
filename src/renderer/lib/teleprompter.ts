export type AutoScrollMode = 'voice' | 'pace' | 'off'

interface ItemFeatures {
  lineNums: Set<string>
  identifiers: Set<string>
  words: string[]
}

const IDENT_RE = /[a-zA-Z_][a-zA-Z0-9_]{2,}/g
const LINE_NUM_RE = /(?:\[(\d+)\]|(?:^|[\s(])L(\d+)\b)/gi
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
