import { describe, expect, it } from 'vitest'
import { extractSpokenTail, matchScreenLine, matchSpokenLine } from '../src/renderer/lib/teleprompter'

const ITEMS = [
  '1) Вхід у awk-блок та читання рядка логу',
  '[12] seen404[$1]++ -> лічильник 404 помилок для кожного IP-адресу',
  '[48] is_bf = (total >= limit) -> прапорець brute-force атаки',
  '[95] END { for (ip in seen404) print ip } -> фінальний вивід результатів',
  '[148] exit code 0 -> успішне завершення скрипта'
]

describe('teleprompter voice line matcher', () => {
  it('matches explicit line numbers when reading code aloud', () => {
    expect(matchSpokenLine('рядок 148 робить успішне завершення', ITEMS, 0)).toBe(4)
    expect(matchSpokenLine('на лінії 48 перевіряємо', ITEMS, 1)).toBe(2)
  })

  it('matches exact code identifiers such as snake_case or variable names', () => {
    expect(matchSpokenLine('тут оновлюється seen404 для IP', ITEMS, 0)).toBe(1)
    expect(matchSpokenLine('далі виставляємо is_bf якщо більше ліміту', ITEMS, 1)).toBe(2)
  })

  it('prefers forward progression when multiple lines share generic vocabulary', () => {
    const repeated = [
      'Перевірка масиву та лічильника',
      'Оновлення змінної всередині циклу',
      'Фінальний цикл і вивід результату',
      'Перевірка масиву перед виходом'
    ]
    // Already read up to index 2 -> reading "перевірка масиву" advances forward to index 3 rather than jumping backward to 0
    expect(matchSpokenLine('далі перевірка масиву перед виходом', repeated, 2)).toBe(3)
  })

  it('ignores short filler phrases that do not match confidently', () => {
    expect(matchSpokenLine('ну так ось тут далі', ITEMS, 1)).toBeNull()
    expect(matchSpokenLine('', ITEMS, 0)).toBeNull()
  })

  it('extracts recent user speech tail while ignoring remote speaker segments', () => {
    const tail = extractSpokenTail(
      [
        { source: 'remote', text: 'What does line 95 do?' },
        { source: 'user', text: 'Так зараз дивлюсь на скрипт' },
        { source: 'user', text: 'на 95 рядку є блок END' }
      ],
      'де виводяться айпі'
    )
    expect(tail).not.toContain('What does')
    expect(tail).toContain('95 рядку')
    expect(tail).toContain('де виводяться айпі')
  })

  it('anchors overlay scroll to visible code lines captured by screen OCR (up and down)', () => {
    const ocrDown = `
      146  function finalizeReport() {
      147    const total = countErrors()
      148    exit code 0
      149  }
    `
    expect(matchScreenLine(ocrDown, ITEMS, 0)).toBe(4)

    // Scrolling terminal back up to line 12 adjusts cheat-sheet back upward cleanly
    const ocrUp = `
      11  # count failed requests per IP
      12  seen404[$1]++
      13  if (seen404[$1] > 10) flag = 1
    `
    expect(matchScreenLine(ocrUp, ITEMS, 4)).toBe(1)
  })

  it('returns null when screen OCR only contains unrelated desktop chrome', () => {
    expect(matchScreenLine('File Edit Selection View Go Run Terminal Help 23:29', ITEMS, 0)).toBeNull()
  })
})
