import fs from 'node:fs'
import path from 'node:path'
import { app, BrowserWindow, dialog, Menu, nativeImage, nativeTheme, shell, Tray } from 'electron'
import { IPC_CHANNELS } from '../shared/ipc-channels'
import type { AgentStreamEvent } from '../shared/types/agent'
import { registerIpcHandlers } from './ipc/register'
import type { AppStore } from './storage/store'
import { createApplicationServices } from './app/services'

let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null
let isQuitting = false

// Global main-process stability guards: prevent stray async/pipe errors from crashing the app
process.on('uncaughtException', (err) => {
  console.error('[main] uncaughtException:', err)
})
process.on('unhandledRejection', (reason) => {
  console.error('[main] unhandledRejection:', reason)
})

function resolveIconPath(filename: 'icon.png' | 'icon.ico' = 'icon.png'): string | undefined {
  const candidates = [
    path.join(process.resourcesPath || '', filename),
    path.join(app.getAppPath(), 'build', filename),
    path.join(__dirname, '../../build', filename)
  ]
  for (const p of candidates) {
    if (p && fs.existsSync(p)) return p
  }
  return undefined
}

function createTrayIcon(): Electron.NativeImage {
  const iconPath = resolveIconPath('icon.png')
  if (iconPath) {
    try {
      const img = nativeImage.createFromPath(iconPath)
      if (!img.isEmpty()) {
        return img.resize({ width: 16, height: 16 })
      }
    } catch {
      // continue fallback
    }
  }
  // 16x16 BGRA bitmap fallback: crisp Ink Black rounded tile with subtle Blue center sparkle
  const size = 16
  const buf = Buffer.alloc(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4
      const corner = (x < 2 || x > 13) && (y < 2 || y > 13)
      if (corner) {
        buf[idx] = 0
        buf[idx + 1] = 0
        buf[idx + 2] = 0
        buf[idx + 3] = 0
        continue
      }
      const dx = x - 7.5
      const dy = y - 7.5
      const dist = Math.sqrt(dx * dx + dy * dy)
      if (dist <= 3.1) {
        buf[idx] = 235
        buf[idx + 1] = 99
        buf[idx + 2] = 37
        buf[idx + 3] = 255
      } else {
        buf[idx] = 17
        buf[idx + 1] = 17
        buf[idx + 2] = 17
        buf[idx + 3] = 255
      }
    }
  }
  return nativeImage.createFromBitmap(buf, { width: size, height: size })
}

function resolveWindowBackground(theme?: 'light' | 'dark' | 'system'): string {
  const isDark = theme === 'dark' || (theme === 'system' && nativeTheme.shouldUseDarkColors)
  return isDark ? '#1E1D1B' : '#FAF9F5'
}

function createWindow(store: AppStore): BrowserWindow {
  const windowIcon = resolveIconPath(process.platform === 'win32' ? 'icon.ico' : 'icon.png')
  const backgroundColor = resolveWindowBackground(store.getSettings().theme)
  const win = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 960,
    minHeight: 640,
    frame: false,
    backgroundColor,
    icon: windowIcon,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })

  win.once('ready-to-show', () => {
    win.show()
  })

  win.on('close', (event) => {
    const settings = store.getSettings()
    if (!isQuitting && settings.minimizeToTray && tray !== null) {
      event.preventDefault()
      win.hide()
    } else if (process.platform !== 'darwin') {
      isQuitting = true
    }
  })

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https?|mailto):/i.test(url)) {
      void shell.openExternal(url)
    }
    return { action: 'deny' }
  })

  // Prevent ANY in-place navigation (e.g. clicking markdown links, file:// URLs, or relative paths)
  // which would otherwise unload/restart the Electron renderer app.
  win.webContents.on('will-navigate', (event, url) => {
    const devUrl = process.env.ELECTRON_RENDERER_URL
    if (devUrl && url.startsWith(devUrl)) {
      return
    }
    event.preventDefault()
    if (/^(https?|mailto):/i.test(url)) {
      void shell.openExternal(url)
    }
  })

  // Auto-recover if Chromium renderer process ever crashes unexpectedly
  win.webContents.on('render-process-gone', (_event, details) => {
    console.error('[main] render-process-gone:', details.reason, details.exitCode)
    if (!win.isDestroyed() && details.reason !== 'clean-exit') {
      if (process.env.ELECTRON_RENDERER_URL) {
        void win.loadURL(process.env.ELECTRON_RENDERER_URL)
      } else {
        void win.loadFile(path.join(__dirname, '../renderer/index.html'))
      }
    }
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void win.loadFile(path.join(__dirname, '../renderer/index.html'))
  }

  return win
}

function createTray(store: AppStore): Tray {
  const showOrCreateWindow = (): void => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      mainWindow = createWindow(store)
      return
    }
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  }
  const t = new Tray(createTrayIcon())
  t.setToolTip("Ethan's Agent")
  const menu = Menu.buildFromTemplate([
    {
      label: "显示 Ethan's Agent",
      click: showOrCreateWindow
    },
    { type: 'separator' },
    {
      label: '完全退出',
      click: () => {
        isQuitting = true
        app.quit()
      }
    }
  ])
  t.setContextMenu(menu)
  t.on('double-click', showOrCreateWindow)
  return t
}

const ownsAppLock=app.requestSingleInstanceLock()
if(!ownsAppLock)app.quit()
app.on('second-instance',()=>{
  if(mainWindow?.isMinimized())mainWindow.restore()
  mainWindow?.show()
  mainWindow?.focus()
})

if(ownsAppLock)app.whenReady().then(() => {
  const dataDir = path.join(app.getPath('userData'), 'ethans-agent-data')
  const emitEvent = (event: AgentStreamEvent): void => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.CHAT_STREAM_EVENT, event)
    }
  }

  const services = createApplicationServices(dataDir, emitEvent, app.getVersion())
  const { store, scheduleRunner, mcpManager, acpManager, codexAcpManager, commandRunner } = services

  registerIpcHandlers({ ...services, getMainWindow: () => mainWindow })

  mainWindow = createWindow(store)
  try {
    tray = createTray(store)
  } catch {
    tray = null
  }

  // Defer non-critical background services until after the first window paint to keep cold startup snappy
  let backgroundStarted = false
  const startBackgroundServices = (): void => {
    if (backgroundStarted || isQuitting) return
    backgroundStarted = true
    scheduleRunner.start()
    void mcpManager.connectAutoStartServers()
    void acpManager.checkCli().then((st) => {
      if (st.cliDetected) {
        void acpManager.connect(null)
      }
    })
    void codexAcpManager.checkCli().then((st) => {
      if (st.cliDetected) {
        void codexAcpManager.connect(null)
      }
    })
  }
  mainWindow.once('ready-to-show', () => {
    setTimeout(startBackgroundServices, 160)
  })
  setTimeout(startBackgroundServices, 1200)

  app.on('before-quit', () => {
    isQuitting = true
    scheduleRunner.stop()
    commandRunner.stopAll()
    services.developmentService.stopAll()
    services.browserService.closeAll()
    services.previewServer.close()
    void mcpManager.disconnectAll()
    void acpManager.disconnect()
    void codexAcpManager.disconnect()
    store.close()
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createWindow(store)
    } else {
      mainWindow?.show()
    }
  })

  void tray
}).catch(error => {
  dialog.showErrorBox('启动失败',`${String(error)}\n\n未自动清空历史数据。数据目录：${app.getPath('userData')}。请保留原文件与迁移备份后再恢复。`)
  app.quit()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && isQuitting) {
    app.quit()
  }
})
