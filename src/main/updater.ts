import { app } from 'electron'
import { autoUpdater } from 'electron-updater'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { t } from '@shared/i18n'
import type { Settings, UpdateStatus } from '@shared/types'

export class UpdaterManager {
  private cur: UpdateStatus = { state: 'idle' }
  private manualCheck = false
  private wired = false

  constructor(
    private getSettings: () => Settings,
    private isQa: boolean,
    private log: (kind: string, data: unknown) => void,
    private onStatus: (st: UpdateStatus) => void
  ) {}

  canAutoUpdate(): boolean {
    return (
      app.isPackaged &&
      !this.isQa &&
      process.platform === 'win32' &&
      existsSync(join(process.resourcesPath, 'app-update.yml'))
    )
  }

  status(): UpdateStatus {
    return this.cur
  }

  private set(next: UpdateStatus): void {
    this.cur = next
    this.onStatus(next)
  }

  private wire(): void {
    if (this.wired) return
    this.wired = true
    autoUpdater.autoDownload = false
    autoUpdater.autoInstallOnAppQuit = false
    autoUpdater.allowPrerelease = false

    autoUpdater.on('checking-for-update', () => {
      if (this.manualCheck) this.set({ state: 'checking' })
    })
    autoUpdater.on('update-available', (info) => {
      this.log('update_available', { version: info.version })
      this.set({ state: 'available', version: info.version, percent: 0 })
    })
    autoUpdater.on('download-progress', (p) => {
      this.set({ state: 'downloading', version: this.cur.version, percent: Math.round(p.percent) })
    })
    autoUpdater.on('update-downloaded', (info) => {
      this.log('update_downloaded', { version: info.version })
      this.set({ state: 'downloaded', version: info.version, percent: 100 })
    })
    autoUpdater.on('update-not-available', () => {
      this.set(this.manualCheck ? { state: 'up_to_date' } : { state: 'idle' })
    })
    autoUpdater.on('error', (err) => {
      const message = err instanceof Error ? err.message : String(err)
      this.log('update_error', { message, manual: this.manualCheck })
      if (this.manualCheck) this.set({ state: 'error', error: message })
      else this.set({ state: 'idle' })
    })
  }

  async check(manual = false): Promise<UpdateStatus> {
    if (this.getSettings().offline) {
      const next: UpdateStatus = manual
        ? { state: 'error', error: t('Офлайн-режим: проверка обновлений отключена') }
        : { state: 'idle' }
      this.set(next)
      return next
    }
    if (!this.canAutoUpdate()) {
      const next: UpdateStatus = manual
        ? { state: 'error', error: t('Автообновление работает в установленной Windows-версии (Pragma Setup)') }
        : { state: 'idle' }
      this.set(next)
      return next
    }
    this.wire()
    this.manualCheck = manual
    if (manual) this.set({ state: 'checking' })
    try {
      await autoUpdater.checkForUpdates()
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      this.log('update_check_fail', { msg, manual })
      if (manual) this.set({ state: 'error', error: msg })
      else if (this.cur.state === 'checking') this.set({ state: 'idle' })
    }
    return this.cur
  }

  async download(): Promise<UpdateStatus> {
    if (this.cur.state !== 'available') return this.cur
    this.set({ state: 'downloading', version: this.cur.version, percent: 0 })
    try {
      await autoUpdater.downloadUpdate()
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      this.log('update_download_fail', { msg })
      this.set({ state: 'error', version: this.cur.version, error: msg })
    }
    return this.cur
  }

  installAndRestart(): boolean {
    if (this.cur.state !== 'downloaded') return false
    setImmediate(() => autoUpdater.quitAndInstall(false, true))
    return true
  }
}
