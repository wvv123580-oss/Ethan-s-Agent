import type { ScheduledTask } from '../../shared/types/schedule'
import type { AntigravityAcpManager } from '../acp/client'
import type { AgentLoop } from '../agent/loop'
import type { AppStore } from '../storage/store'

export class ScheduleRunner {
  private timer: ReturnType<typeof setInterval> | null = null
  private runningIds = new Set<string>()

  constructor(
    private deps: {
      store: AppStore
      agentLoop: Pick<AgentLoop, 'runTurn'>
      acpManager: Pick<AntigravityAcpManager, 'runPrompt'>
      codexAcpManager?: Pick<AntigravityAcpManager, 'runPrompt'>
    }
  ) {}

  start(intervalMs = 30_000): void {
    if (this.timer) return
    this.timer = setInterval(() => {
      void this.tick()
    }, intervalMs)
    if (typeof this.timer.unref === 'function') {
      this.timer.unref()
    }
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  async tick(now = Date.now()): Promise<number> {
    const tasks = this.deps.store.listScheduledTasks()
    let triggered = 0
    for (const task of tasks) {
      if (!task.enabled) continue
      if (this.runningIds.has(task.id)) continue
      if (task.nextRunAt && task.nextRunAt <= now) {
        triggered += 1
        void this.executeTask(task)
      }
    }
    return triggered
  }

  async runTaskNow(taskId: string): Promise<{ ok: boolean; sessionId?: string; error?: string }> {
    const task = this.deps.store.getScheduledTask(taskId)
    if (!task) {
      return { ok: false, error: '未找到对应的定时任务' }
    }
    if (this.runningIds.has(task.id)) {
      return { ok: false, error: '该定时任务正在执行中' }
    }
    return this.executeTask(task)
  }

  private async executeTask(
    task: ScheduledTask
  ): Promise<{ ok: boolean; sessionId?: string; error?: string }> {
    this.runningIds.add(task.id)
    const startedAt = Date.now()
    const nextRunAt = task.enabled
      ? startedAt + Math.max(1, task.intervalMinutes) * 60_000
      : undefined

    const session = this.deps.store.createSession({
      workspaceId: task.workspaceId || 'ws-general',
      title: `[定时] ${task.name}`,
      engineType: task.engineType,
      agentPresetId: task.agentPresetId ?? 'agent-general'
    })

    this.deps.store.updateScheduledTaskRunState(task.id, {
      lastRunAt: startedAt,
      nextRunAt,
      lastStatus: 'running',
      lastSessionId: session.id,
      lastError: undefined
    })

    try {
      if (task.engineType === 'antigravity-acp') {
        await this.deps.acpManager.runPrompt({
          sessionId: session.id,
          userText: task.prompt
        })
      } else if (task.engineType === 'codex-acp' && this.deps.codexAcpManager) {
        await this.deps.codexAcpManager.runPrompt({
          sessionId: session.id,
          userText: task.prompt
        })
      } else {
        await this.deps.agentLoop.runTurn({
          sessionId: session.id,
          userText: task.prompt
        })
      }
      const finalSession = this.deps.store.getSession(session.id)
      if (finalSession?.status === 'error' || finalSession?.status === 'aborted') {
        const msg =
          finalSession.status === 'aborted'
            ? '定时任务在执行过程中被中止'
            : '定时任务执行失败，请打开对应会话查看详细错误'
        this.deps.store.updateScheduledTaskRunState(task.id, {
          lastStatus: 'error',
          lastError: msg
        })
        return { ok: false, sessionId: session.id, error: msg }
      }
      this.deps.store.updateScheduledTaskRunState(task.id, {
        lastStatus: 'ok',
        lastError: undefined
      })
      return { ok: true, sessionId: session.id }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      this.deps.store.updateScheduledTaskRunState(task.id, {
        lastStatus: 'error',
        lastError: msg
      })
      return { ok: false, sessionId: session.id, error: msg }
    } finally {
      this.runningIds.delete(task.id)
    }
  }
}
