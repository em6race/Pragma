import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { t } from '@shared/i18n'
import type { OmniRouteStatus } from '@shared/types'

const DEFAULT_PORT = 20128
const START_TIMEOUT_MS = 45_000
const INSTALL_TIMEOUT_MS = 600_000

function safePort(port?: number): number {
  return Number.isFinite(port) && (port as number) >= 1024 && (port as number) <= 65535 ? Math.round(port as number) : DEFAULT_PORT
}

function fmtElapsed(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(sec / 60)
  const s = String(sec % 60).padStart(2, '0')
  return `${m}:${s}`
}

function runNpmInstall(
  file: string,
  args: string[],
  onStage: (stage: string) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let errTail = ''
    let settled = false
    const done = (err?: Error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (err) reject(err)
      else resolve()
    }
    const timer = setTimeout(() => {
      try {
        if (process.platform === 'win32' && child.pid) execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
        else child.kill('SIGTERM')
      } catch {
        // already exited
      }
      done(new Error('npm install timeout'))
    }, INSTALL_TIMEOUT_MS)

    const onChunk = (buf: Buffer) => {
      const text = String(buf)
      errTail = (errTail + text).slice(-1600)
      const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
      for (const l of lines) {
        const clean = l.replace(/^npm\s+(http|info|notice|verbose)\s+/i, '').slice(0, 72)
        if (clean) onStage(clean)
      }
    }
    child.stdout?.on('data', onChunk)
    child.stderr?.on('data', onChunk)
    child.on('error', (e) => done(e))
    child.on('exit', (code) => {
      if (code === 0) done()
      else done(new Error(errTail.trim() || `npm exited with code ${code ?? -1}`))
    })
  })
}

export function findNodeBinary(): string | null {
  const candidates =
    process.platform === 'win32'
      ? [
          'node.exe',
          join(process.env.ProgramFiles ?? 'C:\\Program Files', 'nodejs', 'node.exe'),
          join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'nodejs', 'node.exe'),
          join(process.env.LOCALAPPDATA ?? '', 'Programs', 'nodejs', 'node.exe')
        ]
      : ['node', '/usr/local/bin/node', '/opt/homebrew/bin/node', '/usr/bin/node']
  for (const c of candidates) {
    if (!c.includes('\\') && !c.includes('/')) {
      try {
        execFileSync(c, ['-v'], { windowsHide: true, timeout: 3000, stdio: 'ignore' })
        return c
      } catch {
        continue
      }
    }
    if (existsSync(c)) return c
  }
  return null
}

function findNpmCli(nodeBin: string | null): string | null {
  const candidates = [
    nodeBin && (nodeBin.includes('\\') || nodeBin.includes('/'))
      ? join(dirname(nodeBin), 'node_modules', 'npm', 'bin', 'npm-cli.js')
      : '',
    join(process.env.ProgramFiles ?? 'C:\\Program Files', 'nodejs', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    join(process.env.LOCALAPPDATA ?? '', 'Programs', 'nodejs', 'node_modules', 'npm', 'bin', 'npm-cli.js')
  ].filter(Boolean)
  return candidates.find((p) => existsSync(p)) ?? null
}

function findNpmCommand(nodeBin: string | null): string | null {
  if (process.platform === 'win32') {
    const candidates = [
      nodeBin && nodeBin !== 'node.exe' ? join(dirname(nodeBin), 'npm.cmd') : '',
      join(process.env.ProgramFiles ?? 'C:\\Program Files', 'nodejs', 'npm.cmd'),
      'npm.cmd'
    ].filter(Boolean)
    for (const c of candidates) {
      if (c === 'npm.cmd') return 'npm.cmd'
      if (existsSync(c)) return c
    }
    return 'npm.cmd'
  }
  return 'npm'
}

export class OmniRouteManager {
  private child: ChildProcess | null = null
  private managedByPragma = false
  private installing = false
  private starting = false
  private installProgress: string | null = null
  private lastError: string | null = null
  private activePort = DEFAULT_PORT
  private inflightStart: Promise<OmniRouteStatus> | null = null

  constructor(
    private installRoot: string,
    private log: (kind: string, data: unknown) => void,
    private onStatus?: (st: OmniRouteStatus) => void
  ) {}

  baseUrl(port?: number): string {
    return `http://127.0.0.1:${safePort(port)}/v1`
  }

  dashboardUrl(port?: number): string {
    return `http://127.0.0.1:${safePort(port)}`
  }

  findEntrypoint(): string | null {
    const local = join(this.installRoot, 'node_modules', 'omniroute', 'bin', 'omniroute.mjs')
    if (existsSync(local)) return local
    const globalCandidates =
      process.platform === 'win32'
        ? [join(process.env.APPDATA ?? '', 'npm', 'node_modules', 'omniroute', 'bin', 'omniroute.mjs')]
        : [
            '/usr/local/lib/node_modules/omniroute/bin/omniroute.mjs',
            '/opt/homebrew/lib/node_modules/omniroute/bin/omniroute.mjs',
            join(process.env.HOME ?? '', '.npm-global', 'lib', 'node_modules', 'omniroute', 'bin', 'omniroute.mjs')
          ]
    return globalCandidates.find((p) => p && existsSync(p)) ?? null
  }

  async probe(port?: number): Promise<boolean> {
    const p = safePort(port)
    for (const path of ['/v1/models', '/']) {
      try {
        const res = await fetch(`http://127.0.0.1:${p}${path}`, { signal: AbortSignal.timeout(1200) })
        if (res.status > 0) return true
      } catch {
        // Not listening on this path/port yet
      }
    }
    return false
  }

  private snapshot(running: boolean, port: number): OmniRouteStatus {
    const ep = this.findEntrypoint()
    return {
      installed: !!ep,
      running,
      managedByPragma: this.managedByPragma && !!this.child,
      installing: this.installing,
      starting: this.starting,
      port,
      baseUrl: this.baseUrl(port),
      dashboardUrl: this.dashboardUrl(port),
      installPath: ep ? dirname(dirname(ep)) : null,
      installProgress: this.installProgress,
      error: this.lastError
    }
  }

  private async emit(port: number): Promise<OmniRouteStatus> {
    const running = this.installing ? false : await this.probe(port)
    const st = this.snapshot(running, port)
    this.onStatus?.(st)
    return st
  }

  async status(port?: number): Promise<OmniRouteStatus> {
    const p = safePort(port ?? this.activePort)
    const running = this.installing ? false : await this.probe(p)
    if (!running && this.managedByPragma && !this.starting && !this.child) this.managedByPragma = false
    return this.snapshot(running, p)
  }

  async install(port?: number): Promise<void> {
    const p = safePort(port ?? this.activePort)
    if (this.findEntrypoint()) return
    const nodeBin = findNodeBinary()
    if (!nodeBin) throw new Error(t('Для OmniRoute нужен Node.js (>=22) — установите с nodejs.org'))
    const npmCmd = findNpmCommand(nodeBin)
    if (!npmCmd) throw new Error(t('Не найден npm для установки OmniRoute'))

    this.installing = true
    this.lastError = null
    const startedAt = Date.now()
    let stage = 'npm install omniroute'
    const refreshProgress = () => {
      this.installProgress = `${fmtElapsed(Date.now() - startedAt)} · ${stage}`
      this.onStatus?.(this.snapshot(false, p))
    }
    refreshProgress()
    const tick = setInterval(refreshProgress, 1000)
    try {
      mkdirSync(this.installRoot, { recursive: true })
      const pkgFile = join(this.installRoot, 'package.json')
      if (!existsSync(pkgFile)) writeFileSync(pkgFile, JSON.stringify({ name: 'pragma-omniroute', private: true }, null, 2))
      this.log('omniroute_install_start', { installRoot: this.installRoot })
      const npmCli = findNpmCli(nodeBin)
      const onStage = (s: string) => {
        stage = s
      }
      if (npmCli) {
        await runNpmInstall(nodeBin, [npmCli, 'install', '--no-audit', '--no-fund', '--loglevel=http', '--prefix', this.installRoot, 'omniroute'], onStage)
      } else if (process.platform === 'win32') {
        await runNpmInstall('cmd.exe', [
          '/d',
          '/s',
          '/c',
          `"\"${npmCmd}\" install --no-audit --no-fund --loglevel=http --prefix \"${this.installRoot}\" omniroute"`
        ], onStage)
      } else {
        await runNpmInstall(npmCmd, ['install', '--no-audit', '--no-fund', '--loglevel=http', '--prefix', this.installRoot, 'omniroute'], onStage)
      }
      if (!this.findEntrypoint()) throw new Error(t('Пакет omniroute установился без точки входа'))
      this.log('omniroute_install_ok', { installRoot: this.installRoot })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      this.lastError = msg
      this.log('omniroute_install_fail', { message: msg })
      throw e
    } finally {
      clearInterval(tick)
      this.installing = false
      this.installProgress = null
      await this.emit(p)
    }
  }

  async start(port?: number): Promise<OmniRouteStatus> {
    if (this.inflightStart) return this.inflightStart
    this.inflightStart = this.doStart(port).finally(() => {
      this.inflightStart = null
    })
    return this.inflightStart
  }

  private async doStart(port?: number): Promise<OmniRouteStatus> {
    const p = safePort(port ?? this.activePort)
    this.activePort = p
    this.lastError = null

    if (await this.probe(p)) {
      return await this.emit(p)
    }

    if (!this.findEntrypoint()) {
      await this.install(p)
    }

    const entry = this.findEntrypoint()
    if (!entry) throw new Error(t('OmniRoute не установлен'))
    const nodeBin = findNodeBinary()
    if (!nodeBin) throw new Error(t('Для OmniRoute нужен Node.js (>=22) — установите с nodejs.org'))

    this.starting = true
    this.onStatus?.(this.snapshot(false, p))

    let stderrTail = ''
    let exitedCode: number | null = null
    try {
      const child = spawn(nodeBin, [entry, 'serve', '--port', String(p), '--no-open', '--no-tray'], {
        cwd: this.installRoot,
        windowsHide: true,
        detached: false,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, OMNIROUTE_NO_UPDATE_NOTIFIER: '1', OMNIROUTE_HEADLESS: '0' }
      })
      this.child = child
      this.managedByPragma = true
      child.stderr?.on('data', (d) => {
        stderrTail = (stderrTail + String(d)).slice(-1200)
      })
      child.on('exit', (code) => {
        exitedCode = code ?? 0
        if (this.child === child) {
          this.child = null
          this.managedByPragma = false
        }
        this.log('omniroute_exit', { code })
        void this.emit(p)
      })

      const deadline = Date.now() + START_TIMEOUT_MS
      while (Date.now() < deadline) {
        if (exitedCode !== null) {
          throw new Error(stderrTail.trim() || t('OmniRoute завершился при запуске (код {code})', { code: exitedCode }))
        }
        if (await this.probe(p)) {
          this.log('omniroute_started', { port: p, pid: child.pid })
          return await this.emit(p)
        }
        await new Promise((r) => setTimeout(r, 450))
      }
      throw new Error(t('OmniRoute не ответил на порту {port} за 45 сек', { port: p }))
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      this.lastError = msg
      this.log('omniroute_start_fail', { message: msg })
      this.stopSync()
      throw e
    } finally {
      this.starting = false
      await this.emit(p)
    }
  }

  async stop(): Promise<OmniRouteStatus> {
    this.stopSync()
    await new Promise((r) => setTimeout(r, 250))
    return await this.emit(this.activePort)
  }

  /** Synchronously kills Pragma-owned OmniRoute child tree so app quit never leaves background processes. */
  stopSync(): void {
    const child = this.child
    const pid = child?.pid
    this.child = null
    this.managedByPragma = false
    if (!pid) return
    try {
      if (process.platform === 'win32') {
        execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, timeout: 4000, stdio: 'ignore' })
      } else {
        child.kill('SIGTERM')
      }
      this.log('omniroute_stopped', { pid })
    } catch {
      try {
        child.kill('SIGKILL')
      } catch {
        // already exited
      }
    }
  }
}
