import { spawn, type ChildProcess } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { app, dialog, ipcMain, shell } from 'electron'
import { IPC_CHANNELS, type WorkspaceCommandOutputEvent } from '../../../shared/ipc-channels'
import { htmlToReadableMarkdown } from '../../tools/web/fetch'
import type { IpcContext } from '../context'
import { buildFileTree, searchRelativeFiles } from '../../workspace/file-tree'
import { WorkspacePreviewServer } from '../../workspace/preview-server'

export function registerWorkspaceHandlers(context: Pick<IpcContext, 'getMainWindow' | 'store' | 'contextBuilder' | 'previewServer'>): void {
  const { getMainWindow, store, contextBuilder } = context
  const previewServer = context.previewServer ?? new WorkspacePreviewServer()
  app.on('before-quit', () => previewServer.close())

  // Workspaces
  ipcMain.handle(IPC_CHANNELS.WORKSPACE_LIST, () => store.listWorkspaces())
  ipcMain.handle(IPC_CHANNELS.WORKSPACE_PICK_DIR, async () => {
    const win = getMainWindow()
    const opts: Electron.OpenDialogOptions = {
      properties: ['openDirectory'],
      title: '选择要挂载的工作区目录'
    }
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    if (res.canceled || res.filePaths.length === 0) return null
    return res.filePaths[0]
  })
  ipcMain.handle(IPC_CHANNELS.WORKSPACE_CREATE, (_, name: string, rootPath: string | null) => {
    return store.createWorkspace(name, rootPath)
  })
  ipcMain.handle(IPC_CHANNELS.WORKSPACE_DELETE, (_, id: string) => {
    store.deleteWorkspace(id)
  })
  ipcMain.handle(IPC_CHANNELS.WORKSPACE_LIST_FILES, (_, workspaceId: string) => {
    const ws = store.getWorkspace(workspaceId)
    if (!ws?.rootPath || !fs.existsSync(ws.rootPath)) return []
    return buildFileTree(ws.rootPath, ws.rootPath)
  })
  ipcMain.handle(IPC_CHANNELS.WORKSPACE_SEARCH_FILES, (_, workspaceId: string, query: string) => {
    const ws = store.getWorkspace(workspaceId)
    if (!ws?.rootPath || !fs.existsSync(ws.rootPath)) return []
    const out: string[] = []
    searchRelativeFiles(ws.rootPath, ws.rootPath, query ?? '', out)
    return out
  })
  ipcMain.handle(
    IPC_CHANNELS.WORKSPACE_READ_FILE,
    async (_, workspaceId: string, relativePath: string) => {
      const ws = store.getWorkspace(workspaceId)
      if (!ws?.rootPath || !fs.existsSync(ws.rootPath)) {
        return { ok: false, error: '当前对话未绑定本地文件夹' }
      }
      const cleanRel = String(relativePath ?? '').trim()
      if (!cleanRel) return { ok: false, error: '文件路径为空' }
      const rootResolved = path.resolve(ws.rootPath)
      const fullPath = path.isAbsolute(cleanRel)
        ? path.resolve(cleanRel)
        : path.resolve(rootResolved, cleanRel)
      const relCheck = path.relative(rootResolved, fullPath)
      if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
        return { ok: false, error: '不允许读取工作区目录之外的文件' }
      }
      if (!fs.existsSync(fullPath)) {
        return { ok: false, error: `文件不存在：${cleanRel}` }
      }
      try {
        const stat = fs.statSync(fullPath)
        if (stat.isDirectory()) {
          return { ok: false, error: '所选路径是文件夹而非文件' }
        }
        const ext = path.extname(fullPath).toLowerCase()
        const imageMimeMap: Record<string, string> = {
          '.png': 'image/png',
          '.jpg': 'image/jpeg',
          '.jpeg': 'image/jpeg',
          '.gif': 'image/gif',
          '.webp': 'image/webp',
          '.bmp': 'image/bmp',
          '.ico': 'image/x-icon',
          '.svg': 'image/svg+xml'
        }
        if (ext in imageMimeMap) {
          const MAX_IMAGE_BYTES = 6 * 1024 * 1024
          if (stat.size > MAX_IMAGE_BYTES) {
            return {
              ok: false,
              fullPath,
              size: stat.size,
              error: '图片超过 6MB，请点击「系统打开」查看。'
            }
          }
          const imgBuf = fs.readFileSync(fullPath)
          const mimeType = imageMimeMap[ext]
          return {
            ok: true,
            isImage: true,
            mimeType,
            dataUrl: `data:${mimeType};base64,${imgBuf.toString('base64')}`,
            size: stat.size,
            fullPath
          }
        }
        const isHtml = ext === '.html' || ext === '.htm'
        const MAX_BYTES = isHtml ? 2 * 1024 * 1024 : 256 * 1024
        const readLen = Math.min(stat.size, MAX_BYTES)
        const fd = fs.openSync(fullPath, 'r')
        const buf = Buffer.alloc(readLen)
        try {
          fs.readSync(fd, buf, 0, readLen, 0)
        } finally {
          fs.closeSync(fd)
        }
        // Quick binary detection: check for NUL bytes in first 4KB
        const sampleLen = Math.min(buf.length, 4096)
        for (let i = 0; i < sampleLen; i++) {
          if (buf[i] === 0) {
            return {
              ok: false,
              fullPath,
              size: stat.size,
              error: '该文件为二进制文件，暂不支持文本预览，可点击「系统打开」查看。'
            }
          }
        }
        return {
          ok: true,
          content: buf.toString('utf8'),
          size: stat.size,
          truncated: stat.size > MAX_BYTES,
          fullPath,
          previewUrl: isHtml ? await previewServer.urlForFile(ws.rootPath, fullPath) : undefined
        }
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err)
        }
      }
    }
  )
  const runningCommands = new Map<string, { child: ChildProcess; aborted: boolean }>()

  const emitCommandOutput = (event: WorkspaceCommandOutputEvent): void => {
    const win = getMainWindow()
    if (win && !win.isDestroyed()) {
      win.webContents.send(IPC_CHANNELS.WORKSPACE_COMMAND_OUTPUT, event)
    }
  }

  const killProcessTree = (child: ChildProcess): void => {
    if (process.platform === 'win32' && child.pid) {
      try {
        const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
          windowsHide: true,
          stdio: 'ignore'
        })
        killer.unref()
        killer.on('error', () => { try { child.kill('SIGTERM') } catch { /* already gone */ } })
        return
      } catch {
        // fallback to child.kill()
      }
    }
    try {
      child.kill('SIGTERM')
    } catch {
      // ignore
    }
  }

  ipcMain.handle(IPC_CHANNELS.WORKSPACE_STOP_COMMAND, (_, runId: string) => {
    const entry = runningCommands.get(runId)
    if (!entry) return { ok: false }
    entry.aborted = true
    killProcessTree(entry.child)
    return { ok: true }
  })

  app.on('before-quit', () => {
    for (const entry of runningCommands.values()) {
      entry.aborted = true
      killProcessTree(entry.child)
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.WORKSPACE_EXEC_COMMAND,
    async (_, workspaceId: string, command: string, providedRunId?: string) => {
      const cleanCmd = String(command ?? '').trim()
      const runId = providedRunId?.trim() || `cmd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
      if (runningCommands.has(runId)) {
        return { ok: false, runId, output: '该命令仍在运行，请先停止', exitCode: 1, durationMs: 0, isError: true }
      }
      if (!cleanCmd) {
        return { ok: false, runId, output: '命令不能为空', exitCode: 1, durationMs: 0, isError: true }
      }
      const ws = store.getWorkspace(workspaceId)
      const cwd = ws?.rootPath && fs.existsSync(ws.rootPath) ? ws.rootPath : process.cwd()
      const startedAt = Date.now()
      return new Promise<{
        ok: boolean
        runId: string
        output: string
        exitCode: number | null
        durationMs: number
        isError?: boolean
        aborted?: boolean
      }>((resolve) => {
        const isWin = process.platform === 'win32'
        const shellExe = isWin ? 'powershell.exe' : '/bin/sh'
        const shellArgs = isWin
          ? ['-NoProfile', '-NonInteractive', '-Command', cleanCmd]
          : ['-c', cleanCmd]
        const child = spawn(shellExe, shellArgs, {
          cwd,
          windowsHide: true,
          env: { ...process.env }
        })
        const record = { child, aborted: false }
        runningCommands.set(runId, record)

        let output = ''
        let settled = false
        let truncatedNotified = false
        const MAX_OUT = 512 * 1024
        const append = (chunk: Buffer): void => {
          const text = chunk.toString('utf8')
          if (!text) return
          if (output.length >= MAX_OUT) {
            if (!truncatedNotified) {
              truncatedNotified = true
              const note = '\n...[输出超过 512KB 已截断，命令仍在后台继续运行]'
              output += note
              emitCommandOutput({ runId, chunk: note })
            }
            return
          }
          const remaining = MAX_OUT - output.length
          const piece = text.length > remaining ? text.slice(0, remaining) : text
          output += piece
          emitCommandOutput({ runId, chunk: piece })
        }
        child.stdout?.on('data', append)
        child.stderr?.on('data', append)

        child.on('error', (err) => {
          if (settled) return
          settled = true
          runningCommands.delete(runId)
          const durationMs = Date.now() - startedAt
          emitCommandOutput({
            runId,
            chunk: err.message,
            done: true,
            exitCode: 1,
            durationMs,
            isError: true,
            aborted: record.aborted
          })
          resolve({
            ok: false,
            runId,
            output: err.message,
            exitCode: 1,
            durationMs,
            isError: true,
            aborted: record.aborted
          })
        })
        child.on('close', (code) => {
          if (settled) return
          settled = true
          runningCommands.delete(runId)
          const durationMs = Date.now() - startedAt
          const aborted = record.aborted
          const isError = !aborted && code !== 0
          const finalOutput = aborted
            ? `${output}${output.endsWith('\n') || !output ? '' : '\n'}[命令已手动中断]`.trim()
            : output.trim() || (isError ? `退出码 ${code}` : '(命令已执行，无输出)')
          if (aborted) {
            emitCommandOutput({
              runId,
              chunk: `${output.endsWith('\n') || !output ? '' : '\n'}[命令已手动中断]`,
              done: true,
              exitCode: code,
              durationMs,
              isError: false,
              aborted: true
            })
          } else {
            emitCommandOutput({
              runId,
              done: true,
              exitCode: code,
              durationMs,
              isError,
              aborted: false
            })
          }
          resolve({
            ok: !isError && !aborted,
            runId,
            output: finalOutput,
            exitCode: code,
            durationMs,
            isError,
            aborted
          })
        })
      })
    }
  )
  ipcMain.handle(IPC_CHANNELS.SHELL_OPEN_EXTERNAL, async (_, rawUrl: string) => {
    const clean = String(rawUrl ?? '').trim()
    if (!/^(https?|mailto):/i.test(clean)) {
      return { ok: false, error: '仅支持打开 http/https/mailto 链接' }
    }
    try {
      await shell.openExternal(clean)
      return { ok: true }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  })
  ipcMain.handle(
    IPC_CHANNELS.SHELL_OPEN_PATH,
    async (_, targetPath: string, options?: { reveal?: boolean; workspaceId?: string }) => {
      try {
        let resolved = String(targetPath ?? '').trim()
        if (!resolved) return { ok: false, error: '路径为空' }
        if (resolved.startsWith('file://')) {
          try {
            resolved = decodeURIComponent(new URL(resolved).pathname)
            if (process.platform === 'win32' && /^\/[A-Za-z]:/.test(resolved)) {
              resolved = resolved.slice(1)
            }
          } catch {
            // keep raw
          }
        }
        if (!path.isAbsolute(resolved) && options?.workspaceId) {
          const ws = store.getWorkspace(options.workspaceId)
          if (ws?.rootPath) {
            resolved = path.resolve(ws.rootPath, resolved)
          }
        }
        if (!fs.existsSync(resolved)) {
          return { ok: false, error: `路径不存在：${resolved}` }
        }
        if (options?.reveal) {
          shell.showItemInFolder(resolved)
          return { ok: true }
        }
        const errMsg = await shell.openPath(resolved)
        return errMsg ? { ok: false, error: errMsg } : { ok: true }
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) }
      }
    }
  )
  ipcMain.handle(IPC_CHANNELS.WEB_FETCH_PREVIEW, async (_, rawUrl: string) => {
    let url = String(rawUrl ?? '').trim()
    if (!url) return { ok: false, error: '请输入网址' }
    if (!/^https?:\/\//i.test(url)) {
      url = `https://${url}`
    }
    try {
      const parsed = new URL(url)
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 15_000)
      try {
        const res = await fetch(url, {
          signal: controller.signal,
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
            Accept: 'text/html,application/xhtml+xml,text/plain,application/json;q=0.9,*/*;q=0.8'
          }
        })
        if (!res.ok) {
          return { ok: false, error: `HTTP ${res.status} ${res.statusText}` }
        }
        const ct = res.headers.get('content-type') || ''
        const body = await res.text()
        if (ct.includes('application/json') || ct.includes('text/plain')) {
          return {
            ok: true,
            preview: {
              id: `wp_${crypto.randomUUID().slice(0, 8)}`,
              url,
              title: parsed.hostname + parsed.pathname,
              domain: parsed.hostname,
              markdown: body.slice(0, 20000),
              fetchedAt: Date.now(),
              fetchedVia: 'http' as const
            }
          }
        }
        const extracted = htmlToReadableMarkdown(body, url)
        return {
          ok: true,
          preview: {
            id: `wp_${crypto.randomUUID().slice(0, 8)}`,
            url,
            title: extracted.title || parsed.hostname,
            domain: parsed.hostname,
            markdown: extracted.markdown || '(页面未提取到可读正文)',
            fetchedAt: Date.now(),
            fetchedVia: 'http' as const
          }
        }
      } finally {
        clearTimeout(timer)
      }
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : '抓取网页失败'
      }
    }
  })
  ipcMain.handle(IPC_CHANNELS.WORKSPACE_RULES_SKILLS, (_, workspaceId: string) => {
    const ws = store.getWorkspace(workspaceId)
    return contextBuilder.discoverRulesAndSkills(ws?.rootPath ?? null)
  })

}
