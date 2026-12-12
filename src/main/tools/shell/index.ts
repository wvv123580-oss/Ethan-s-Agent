import { spawn, type ChildProcess } from 'node:child_process'
import crypto from 'node:crypto'
import type { BackgroundTaskInfo } from '../../../shared/types/agent'
import type { AppSettings } from '../../../shared/types/workspace'
import type { RegisteredTool } from '../registry'

interface InternalTask {
  info: BackgroundTaskInfo
  child: ChildProcess
}

function killProcessTree(pid: number | undefined): void {
  if (!pid) return
  if (process.platform === 'win32') {
    try {
      const killer = spawn('taskkill', ['/pid', String(pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore'
      })
      killer.on('error', () => { try { process.kill(pid) } catch { /* already gone */ } })
    } catch {
      // ignore
    }
  } else {
    try {
      process.kill(-pid, 'SIGKILL')
    } catch {
      try {
        process.kill(pid, 'SIGKILL')
      } catch {
        // ignore
      }
    }
  }
}

function spawnShellCommand(
  command: string,
  cwd: string,
  shellType: AppSettings['defaultShell'],
  customEnv?: Record<string, string>
): ChildProcess {
  const mergedEnv: Record<string, string | undefined> = {
    ...process.env,
    FORCE_COLOR: '1'
  }
  if (customEnv) {
    for (const [k, v] of Object.entries(customEnv)) {
      if (k.trim()) mergedEnv[k.trim()] = v
    }
  }

  if (process.platform === 'win32') {
    if (shellType === 'cmd') {
      return spawn('cmd.exe', ['/d', '/s', '/c', command], {
        cwd,
        windowsHide: true,
        env: mergedEnv
      })
    }
    return spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-Command', command], {
      cwd,
      windowsHide: true,
      env: mergedEnv
    })
  }
  return spawn('/bin/bash', ['-lc', command], {
    cwd,
    detached: true,
    env: mergedEnv
  })
}

export class CommandRunner {
  private foreground = new Set<ChildProcess>()
  private tasks = new Map<string, InternalTask>()

  listTasks(): BackgroundTaskInfo[] {
    return [...this.tasks.values()]
      .map((t) => ({ ...t.info }))
      .sort((a, b) => b.startedAt - a.startedAt)
  }

  stopTask(taskId: string): boolean {
    const task = this.tasks.get(taskId)
    if (!task) return false
    if (task.info.status === 'running') {
      killProcessTree(task.info.pid)
      task.info.status = 'stopped'
    }
    return true
  }

  stopAll(): void {
    for(const child of this.foreground)killProcessTree(child.pid)
    this.foreground.clear()
    for (const id of this.tasks.keys()) {
      this.stopTask(id)
    }
  }

  createTools(getSettings: () => AppSettings): RegisteredTool[] {
    return [
      {
        definition: {
          name: 'run_command',
          riskLevel: 'exec',
          description:
            '在工作区目录执行本地命令（支持实时流式输出、超时控制与后台长驻任务启动）。',
          parameters: {
            type: 'object',
            properties: {
              command: { type: 'string', description: '要执行的 Shell 命令' },
              cwd: { type: 'string', description: '执行工作目录（默认当前工作区根目录）' },
              timeout_ms: { type: 'integer', description: '超时毫秒数（默认 60000）' },
              background: {
                type: 'boolean',
                description: '是否作为后台长驻任务运行（如 dev server，默认 false）'
              }
            },
            required: ['command']
          }
        },
        execute: async (args, ctx) => {
          const command = String(args.command ?? '').trim()
          if (!command) return { output: '缺少 command 参数', isError: true }
          const cwd = String(args.cwd || ctx.workspaceRoot || process.cwd())
          const settings = getSettings()
          const defaultTimeoutMs = Math.max(5, settings.terminal?.defaultTimeoutSec ?? 60) * 1000
          const maxOutputChars = Math.max(4000, settings.terminal?.maxOutputChars ?? 32000)
          const timeoutMs = Number(args.timeout_ms ?? defaultTimeoutMs)
          const isBackground = Boolean(args.background)

          const child = spawnShellCommand(
            command,
            cwd,
            settings.defaultShell,
            settings.terminal?.customEnv
          )
          if(!isBackground){this.foreground.add(child);child.once('close',()=>this.foreground.delete(child));child.once('error',()=>this.foreground.delete(child))}

          if (isBackground) {
            const taskId = `task_${crypto.randomUUID().slice(0, 8)}`
            const info: BackgroundTaskInfo = {
              id: taskId,
              command,
              cwd,
              pid: child.pid,
              status: 'running',
              exitCode: null,
              startedAt: Date.now(),
              recentOutput: ''
            }
            const append = (chunk: string): void => {
              info.recentOutput = (info.recentOutput + chunk).slice(-8000)
              ctx.emitOutput(chunk)
            }
            child.stdout?.on('data', (d) => append(d.toString('utf8')))
            child.stderr?.on('data', (d) => append(d.toString('utf8')))
            child.on('error', (err) => {
              append(`\n[启动进程失败: ${err.message}]`)
              if (info.status === 'running') {
                info.status = 'exited'
                info.exitCode = -1
              }
            })
            child.on('close', (code) => {
              if (info.status === 'running') {
                info.status = 'exited'
                info.exitCode = code
              }
            })
            this.tasks.set(taskId, { info, child })
            return {
              output: `已启动后台任务 ${taskId} (PID ${child.pid ?? 'unknown'}): ${command}`,
              metadata: { taskId, pid: child.pid }
            }
          }

          return await new Promise((resolve) => {
            let output = ''
            let settled = false
            let timer: ReturnType<typeof setTimeout> | null = null

            const onAbort = (): void => {
              if (settled) return
              settled = true
              if (timer) clearTimeout(timer)
              killProcessTree(child.pid)
              resolve({
                output: `${output}\n[命令已中止]`,
                isError: true,
                metadata: { aborted: true }
              })
            }

            if (ctx.signal.aborted) {
              onAbort()
              return
            }
            ctx.signal.addEventListener('abort', onAbort, { once: true })

            timer = setTimeout(() => {
              if (settled) return
              settled = true
              ctx.signal.removeEventListener('abort', onAbort)
              killProcessTree(child.pid)
              resolve({
                output: `${output}\n[命令超时 (${timeoutMs}ms) 已强杀进程树]`,
                isError: true,
                metadata: { timedOut: true }
              })
            }, timeoutMs)

            const pushChunk = (text: string): void => {
              output += text
              if (output.length > maxOutputChars) {
                output = output.slice(-maxOutputChars)
              }
              ctx.emitOutput(text)
            }

            child.stdout?.on('data', (d) => pushChunk(d.toString('utf8')))
            child.stderr?.on('data', (d) => pushChunk(d.toString('utf8')))
            child.on('error', (err) => {
              if (settled) return
              settled = true
              if (timer) clearTimeout(timer)
              ctx.signal.removeEventListener('abort', onAbort)
              resolve({ output: `启动进程失败: ${err.message}`, isError: true })
            })
            child.on('close', (code, signal) => {
              if (settled) return
              settled = true
              if (timer) clearTimeout(timer)
              ctx.signal.removeEventListener('abort', onAbort)
              const terminatedBySignal = signal !== null && signal !== undefined
              const exitCode = typeof code === 'number' ? code : -1
              const isError = terminatedBySignal || exitCode !== 0
              const suffix = terminatedBySignal
                ? `[Terminated by signal: ${signal}]`
                : `[Exit Code: ${exitCode}]`
              resolve({
                output: `${output.trimEnd()}\n${suffix}`.trim(),
                isError,
                metadata: { exitCode, ...(terminatedBySignal ? { signal } : {}) }
              })
            })
          })
        }
      },

      {
        definition: {
          name: 'manage_background_task',
          riskLevel: 'exec',
          description: '查看或停止后台长驻任务（list / status / stop）。',
          parameters: {
            type: 'object',
            properties: {
              action: { type: 'string', enum: ['list', 'status', 'stop'], description: '操作类型' },
              task_id: { type: 'string', description: '任务 ID（status / stop 时必填）' }
            },
            required: ['action']
          }
        },
        execute: async (args) => {
          const action = String(args.action ?? 'list')
          const taskId = String(args.task_id ?? '')
          if (action === 'list') {
            const list = this.listTasks()
            return {
              output:
                list.length === 0
                  ? '当前无后台任务'
                  : list
                      .map((t) => `${t.id} | ${t.status} | PID ${t.pid ?? '-'} | ${t.command}`)
                      .join('\n')
            }
          }
          if (action === 'status') {
            const t = this.tasks.get(taskId)
            if (!t) return { output: `未找到任务: ${taskId}`, isError: true }
            return {
              output: `状态: ${t.info.status} (exit=${t.info.exitCode ?? '-'})\n最近输出:\n${t.info.recentOutput}`
            }
          }
          if (action === 'stop') {
            const ok = this.stopTask(taskId)
            return {
              output: ok ? `已停止后台任务进程树: ${taskId}` : `未找到任务: ${taskId}`,
              isError: !ok
            }
          }
          return { output: `不支持的操作: ${action}`, isError: true }
        }
      }
    ]
  }
}
