import type { TaskPlanItem } from '../../shared/types/agent'
import type { RegisteredTool } from './registry'

const VALID_STATUSES = new Set<TaskPlanItem['status']>(['pending', 'in_progress', 'done', 'blocked'])

export function createTaskPlanTool(deps: {
  onUpdatePlan: (sessionId: string, items: TaskPlanItem[]) => void
}): RegisteredTool {
  return {
    definition: {
      name: 'update_task_plan',
      description:
        '创建或更新当前复杂任务的步骤清单（用于多步任务防遗忘与实时进度跟踪）。每完成一步或推进到下一步时请及时调用更新状态。',
      riskLevel: 'read',
      parameters: {
        type: 'object',
        properties: {
          items: {
            type: 'array',
            description:
              '完整有序的任务步骤清单（最多 12 项），每项包含 { id?: string, title: string, status: "pending"|"in_progress"|"done"|"blocked", note?: string }',
            items: { type: 'object' }
          }
        },
        required: ['items']
      }
    },
    async execute(input, ctx) {
      const rawItems = Array.isArray(input.items) ? input.items : []
      const normalized: TaskPlanItem[] = rawItems.slice(0, 12).map((raw, idx) => {
        const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
        const title = String(obj.title ?? '').trim() || `步骤 ${idx + 1}`
        const statusRaw = String(obj.status ?? 'pending') as TaskPlanItem['status']
        const status = VALID_STATUSES.has(statusRaw) ? statusRaw : 'pending'
        const id = String(obj.id ?? '').trim() || `s${idx + 1}`
        const note = typeof obj.note === 'string' && obj.note.trim() ? obj.note.trim() : undefined
        return { id, title, status, note }
      })

      deps.onUpdatePlan(ctx.sessionId, normalized)

      const doneCount = normalized.filter((i) => i.status === 'done').length
      const inProgress = normalized.find((i) => i.status === 'in_progress')
      return {
        output: `任务清单已更新（已完成 ${doneCount}/${normalized.length}${inProgress ? ` · 当前进行中：${inProgress.title}` : ''}）。`,
        metadata: { planCount: normalized.length, doneCount }
      }
    }
  }
}
