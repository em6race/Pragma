import { t } from '@shared/i18n'
import { lstatSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { basename, extname, join, relative } from 'node:path'
import type { ExtractFailure, ExtractJob, ExtractResult } from './extract'

const MAX_BYTES = 15 * 1024 * 1024
// About a thousand pages. Splitting and indexing the text stays in the main process, so it has to be quick.
export const MAX_CHARS = 3_000_000

const CODE_EXTS = new Set([
  '.py',
  '.sh',
  '.bash',
  '.c',
  '.h',
  '.cpp',
  '.hpp',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.sql',
  '.java',
  '.go',
  '.rs',
  '.json',
  '.yml',
  '.yaml',
  '.toml',
  '.md',
  '.txt',
  '.conf',
  '.cfg',
  '.ini',
  '.service',
  '.timer',
  '.socket',
  '.xml',
  '.awk',
  '.sed',
  '.diff',
  '.patch',
  '.log',
  '.html',
  '.htm'
])
const CODE_NAMES = new Set(['Makefile', 'Dockerfile', 'CMakeLists.txt', 'README.md'])
const IGNORE_DIRS = new Set([
  '.git',
  '.venv',
  'venv',
  'node_modules',
  '__pycache__',
  'dist',
  'build',
  'out',
  'release',
  '.pytest_cache',
  '.mypy_cache',
  'graphify-out'
])

export interface ProjectDocImport {
  name: string
  chunks: { section: string; text: string; filePath: string; lineStart: number; lineEnd: number }[]
}

export interface ImportedDocument {
  text: string
  /** Something to know about a document that was imported all the same, e.g. that some pages are only pictures. */
  warning?: string
}

type Extract = (job: ExtractJob) => Promise<ExtractResult>

/** I extract text locally only (FR-C01): nothing leaves the machine during import. */
export async function readDocument(filePath: string, extract: Extract): Promise<ImportedDocument> {
  const { size } = await readable(stat(filePath))
  if (size > MAX_BYTES) throw new Error(t('Файл больше 15 МБ'))
  const ext = extname(filePath).toLowerCase()
  switch (ext) {
    case '.txt':
    case '.md':
    case '.markdown': {
      const text = (await readable(readFile(filePath, 'utf8'))).replace(/^﻿/, '')
      if (!text.trim()) throw new Error(t('В документе нет текста'))
      return { text }
    }
    case '.docx': {
      const [text] = await parse('docx', filePath, extract)
      if (!text.trim())
        throw new Error(t('В документе нет текста. Если текст в нём на картинках, распознайте его в другой программе и добавьте кнопкой «Вставить текст».'))
      return { text }
    }
    case '.pdf':
      return fromPages(await parse('pdf', filePath, extract))
    case '.html':
    case '.htm': {
      const raw = (await readable(readFile(filePath, 'utf8'))).replace(/^﻿/, '')
      const text = htmlToText(raw)
      if (!text.trim()) throw new Error(t('В документе нет текста'))
      return { text }
    }
    default:
      throw new Error(
        ext
          ? t('Формат {ext} не поддерживается — используйте PDF, DOCX, HTML, TXT или MD', { ext })
          : t('Файлы без расширения не поддерживаются — используйте PDF, DOCX, HTML, TXT или MD')
      )
  }
}

export function htmlToText(html: string): string {
  const cleaned = html
    .replace(/<(script|style|noscript|svg|template|nav|header|footer)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6]|pre|blockquote|section|article|main)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d{1,6});/g, (_, d) => String.fromCodePoint(Math.min(0x10ffff, Number(d))))
    .replace(/&#x([0-9a-f]{1,5});/gi, (_, h) => String.fromCodePoint(Math.min(0x10ffff, parseInt(h, 16))))
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
  return cleaned
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
}

export function scanProjectDir(dirPath: string, maxFiles = 400): { docs: ProjectDocImport[]; vocab: string[] } {
  const dirs = dirPath
    .split(/[;\r\n]+/)
    .map((d) => d.trim())
    .filter(Boolean)
  if (!dirs.length) throw new Error(t('Указанный путь не является папкой'))
  for (const d of dirs) {
    if (!statSync(d).isDirectory()) throw new Error(t('Указанный путь не является папкой'))
  }
  const docs: ProjectDocImport[] = []
  const files: { root: string; full: string }[] = []
  const seen = new Set<string>()
  const walk = (root: string, dir: string) => {
    if (files.length >= maxFiles) return
    let entries: string[]
    try {
      entries = readdirSync(dir)
    } catch {
      return
    }
    for (const name of entries) {
      if (files.length >= maxFiles) break
      const full = join(dir, name)
      let st: ReturnType<typeof lstatSync>
      try {
        // Use lstat so symlinks never escape dirPath or form directory cycles.
        st = lstatSync(full)
      } catch {
        continue
      }
      if (st.isSymbolicLink()) continue
      if (st.isDirectory()) {
        if (!IGNORE_DIRS.has(name) && !name.startsWith('.')) walk(root, full)
        continue
      }
      if (!st.isFile() || st.size === 0 || st.size > 512 * 1024) continue
      if (CODE_EXTS.has(extname(name).toLowerCase()) || CODE_NAMES.has(name)) {
        if (!seen.has(full)) {
          seen.add(full)
          files.push({ root, full })
        }
      }
    }
  }
  for (const d of dirs) walk(d, d)

  const multi = dirs.length > 1
  const vocabSet = new Set<string>()
  let totalChars = 0
  for (const { root, full } of files) {
    if (totalChars >= MAX_CHARS) break
    let raw = ''
    try {
      raw = readFileSync(full, 'utf8')
    } catch {
      continue
    }
    const ext = extname(full).toLowerCase()
    if (ext === '.html' || ext === '.htm') raw = htmlToText(raw)
    if (ext === '.log' && raw.length > 16 * 1024) raw = raw.slice(0, 16 * 1024)
    if (!raw.trim()) continue
    if (totalChars + raw.length > MAX_CHARS) raw = raw.slice(0, MAX_CHARS - totalChars)
    totalChars += raw.length
    const baseRel = relative(root, full).replace(/\\/g, '/')
    const rel = multi ? `${basename(root)}/${baseRel}` : baseRel
    const lines = raw.replace(/\r/g, '').split('\n')
    const chunks: ProjectDocImport['chunks'] = []
    const windowSize = 65
    for (let i = 0; i < lines.length; i += windowSize) {
      const slice = lines.slice(i, i + windowSize)
      const numbered = slice.map((ln, idx) => `${i + idx + 1}: ${ln}`).join('\n').trim()
      if (!numbered) continue
      const fnMatch = slice.find((l) => /^\s*(?:def |class |function |async function |export function |[a-zA-Z_][\w]*\s*\(\s*\)\s*\{)/.test(l))
      const sec = fnMatch ? `${rel} · ${fnMatch.trim().slice(0, 60)}` : `${rel} L${i + 1}-${i + slice.length}`
      chunks.push({ section: sec, text: numbered, filePath: rel, lineStart: i + 1, lineEnd: i + slice.length })
    }
    if (chunks.length) docs.push({ name: rel, chunks })
    vocabSet.add(rel.split('/').pop() || rel)
    for (const sig of raw.matchAll(/^\s*(?:async\s+)?(?:def|class|function|func|fn)\s+([A-Za-z_][A-Za-z0-9_]{2,32})/gm)) {
      if (vocabSet.size < 140) vocabSet.add(sig[1])
    }
    for (const m of raw.match(/\b[A-Za-z_][A-Za-z0-9_]{3,32}\b/g) ?? []) {
      if (vocabSet.size < 140) vocabSet.add(m)
    }
  }

  // Optional graphify architectural summary if graphify-out/graph.json exists in the project
  try {
    const gPath = join(dirPath, 'graphify-out', 'graph.json')
    const rawG = readFileSync(gPath, 'utf8')
    const g = JSON.parse(rawG) as { nodes?: { label?: string }[]; links?: unknown[] }
    if (Array.isArray(g.nodes) && g.nodes.length) {
      const top = g.nodes
        .slice(0, 40)
        .map((n) => n.label)
        .filter(Boolean)
        .join(', ')
      docs.push({
        name: 'graphify-out/graph.json',
        chunks: [
          {
            section: 'Project Knowledge Graph',
            text: `Nodes (${g.nodes.length}), edges (${g.links?.length ?? 0}). Key symbols: ${top}`,
            filePath: 'graphify-out/graph.json',
            lineStart: 1,
            lineEnd: 1
          }
        ]
      })
    }
  } catch {
    // graphify-out not present
  }

  return { docs, vocab: [...vocabSet].slice(0, 140) }
}

async function readable<T>(op: Promise<T>): Promise<T> {
  try {
    return await op
  } catch {
    throw new Error(t('Не удалось прочитать файл: его удалили или переместили, он занят другой программой или к нему нет доступа.'))
  }
}

async function parse(kind: ExtractJob['kind'], filePath: string, extract: Extract): Promise<string[]> {
  const data = await readable(readFile(filePath))
  if (!data.length) throw new Error(t('Файл пустой'))
  const r = await extract({ kind, data, maxChars: MAX_CHARS })
  if (!r.ok) throw new Error(failureText(r.reason, kind))
  return r.pages
}

function failureText(reason: ExtractFailure, kind: ExtractJob['kind']): string {
  switch (reason) {
    case 'password':
      return t('Документ защищён паролем. Откройте его, сохраните копию без пароля и импортируйте её.')
    case 'oldDoc':
      return t('Это документ с паролем или в старом формате DOC. Откройте его, сохраните как DOCX без пароля и импортируйте снова.')
    case 'tooLong':
      return t('В документе слишком много текста (больше {n} млн символов). Разделите его на части или импортируйте только нужное.', { n: MAX_CHARS / 1e6 })
    case 'tooBig':
      return t('Для разбора документа нужно слишком много памяти. Сохраните его заново, разделите на части или добавьте текст кнопкой «Вставить текст».')
    case 'timeout':
      return t('Документ разбирается слишком долго, импорт остановлен. Сохраните его заново, разделите на части или добавьте текст кнопкой «Вставить текст».')
    case 'crashed':
      return t('При разборе документа произошёл сбой. Попробуйте ещё раз, сохраните документ заново или добавьте текст кнопкой «Вставить текст».')
    case 'damaged':
      return kind === 'pdf'
        ? t('Файл повреждён или это не PDF. Откройте его в программе просмотра и сохраните заново.')
        : t('Файл повреждён или это не DOCX. Откройте его в Word и сохраните заново.')
  }
}

function fromPages(pages: string[]): ImportedDocument {
  const withText = pages.map((v, k) => ({ i: k + 1, v })).filter((p) => p.v)
  if (!withText.length)
    throw new Error(
      t('В документе нет текста: похоже, это скан. Распознайте его в программе с OCR и импортируйте результат или добавьте текст кнопкой «Вставить текст».')
    )
  const text = withText.map((p) => t('## Страница {i}\n{v}', p)).join('\n\n')
  const bare = pages.flatMap((v, k) => (v ? [] : [k + 1]))
  if (!bare.length) return { text }
  return { text, warning: t('Страницы без текста пропущены: {list}. Если это сканы, распознайте их в программе с OCR.', { list: ranges(bare) }) }
}

/** 1, 2, 3, 7 → «1–3, 7» */
function ranges(nums: number[]): string {
  const out: [number, number][] = []
  for (const n of nums) {
    const last = out.at(-1)
    if (last && last[1] === n - 1) last[1] = n
    else out.push([n, n])
  }
  const shown = out.slice(0, 10).map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`))
  return shown.join(', ') + (out.length > shown.length ? '…' : '')
}
