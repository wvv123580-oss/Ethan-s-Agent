import type { MemoryCategory, MemoryScope } from '../../shared/types/memory'
import type { AppStore } from '../storage/store'
import type { RegisteredTool } from './registry'

const VALID_CATEGORIES = new Set<MemoryCategory>(['preference', 'fact', 'workflow', 'project'])

export function createMemoryTools(store: AppStore): RegisteredTool[] {
  return [
    {
      definition: {
        name: 'memory_save',
        description:
          'Save or update a persistent long-term memory about the user (preferences, facts, workflows, or project conventions). Use when the user asks you to remember something or shares a durable preference.',
        riskLevel: 'write',
        parameters: {
          type: 'object',
          properties: {
            title: {
              type: 'string',
              description: 'Short concise title for this memory (e.g. "回复语言偏好")'
            },
            content: {
              type: 'string',
              description: 'Clear, self-contained memory content to recall in future conversations'
            },
            category: {
              type: 'string',
              description: 'Memory category',
              enum: ['preference', 'fact', 'workflow', 'project']
            },
            scope: {
              type: 'string',
              description: 'Scope: "global" for all chats, or "workspace" for the current project folder only',
              enum: ['global', 'workspace']
            },
            pinned: {
              type: 'boolean',
              description: 'Optional: pin high-priority rules so they always appear first'
            }
          },
          required: ['title', 'content']
        }
      },
      execute: async (args, ctx) => {
        const title = String(args.title ?? '').trim()
        const content = String(args.content ?? '').trim()
        if (!title || !content) {
          return { output: '保存记忆失败：标题与内容不能为空。', isError: true }
        }
        const rawCat = String(args.category ?? 'preference') as MemoryCategory
        const category: MemoryCategory = VALID_CATEGORIES.has(rawCat) ? rawCat : 'preference'
        const session = store.getSession(ctx.sessionId)
        const sessionWsId = session?.workspaceId
        const requestedScope = String(args.scope ?? 'global') as MemoryScope
        const scope: MemoryScope =
          requestedScope === 'workspace' && sessionWsId && sessionWsId !== 'ws-general'
            ? 'workspace'
            : 'global'
        const workspaceId = scope === 'workspace' ? sessionWsId : undefined

        // Deduplicate by matching normalized title within the same scope/workspace
        const existing = store.listMemories({ includeDisabled: true }).find(
          (m) =>
            m.title.trim().toLowerCase() === title.toLowerCase() &&
            m.scope === scope &&
            (m.workspaceId ?? undefined) === workspaceId
        )

        const saved = store.saveMemory({
          id: existing?.id,
          title,
          content,
          category,
          scope,
          workspaceId,
          source: 'agent',
          enabled: true,
          pinned: typeof args.pinned === 'boolean' ? args.pinned : (existing?.pinned ?? false)
        })

        return {
          output: existing
            ? `已更新长期记忆 [${saved.id}]：${saved.title}`
            : `已记住长期记忆 [${saved.id}]：${saved.title}`,
          metadata: { memoryId: saved.id, updated: Boolean(existing) }
        }
      }
    },
    {
      definition: {
        name: 'memory_list',
        description:
          'List currently stored long-term memories applicable to this conversation (global and current workspace).',
        riskLevel: 'read',
        parameters: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: 'Optional keyword to filter memories by title or content'
            }
          }
        }
      },
      execute: async (args, ctx) => {
        const session = store.getSession(ctx.sessionId)
        const query = String(args.query ?? '').trim().toLowerCase()
        const items = store
          .listMemories({
            workspaceId: session?.workspaceId,
            includeDisabled: false,
            forPrompt: true
          })
          .filter(
            (m) =>
              !query ||
              m.title.toLowerCase().includes(query) ||
              m.content.toLowerCase().includes(query)
          )

        if (items.length === 0) {
          return { output: '当前暂无匹配的长期记忆。' }
        }
        const lines = items.map(
          (m) =>
            `- [${m.id}] (${m.scope === 'workspace' ? '当前工作区' : '全局'} · ${m.category}${m.pinned ? ' · 置顶' : ''}) **${m.title}**: ${m.content}`
        )
        return { output: lines.join('\n') }
      }
    },
    {
      definition: {
        name: 'memory_delete',
        description: 'Forget / delete a specific long-term memory by its ID.',
        riskLevel: 'delete',
        parameters: {
          type: 'object',
          properties: {
            id: {
              type: 'string',
              description: 'The memory ID (e.g. mem_a1b2c3d4) to delete'
            }
          },
          required: ['id']
        }
      },
      execute: async (args) => {
        const id = String(args.id ?? '').trim()
        if (!id) {
          return { output: '请提供要删除的记忆 ID。', isError: true }
        }
        const ok = store.deleteMemory(id)
        return ok
          ? { output: `已删除记忆 [${id}]。` }
          : { output: `未找到 ID 为 ${id} 的记忆。`, isError: true }
      }
    }
  ]
}
