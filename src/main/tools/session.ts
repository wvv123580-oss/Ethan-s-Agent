import { sanitizeGeneratedTitle } from '../agent/title-generator'
import type { RegisteredTool } from './registry'

export function createSessionTitleTool(deps: {
  onRenameSession: (sessionId: string, title: string) => void
}): RegisteredTool {
  return {
    definition: {
      name: 'rename_session',
      description:
        '主动重命名当前会话标题。可在每轮对话开始时（按最新主题更新标题）、话题切换时或用户要求改名时随时调用。标题应简洁准确（4-20字，不带引号和末尾标点）。',
      riskLevel: 'read',
      parameters: {
        type: 'object',
        properties: {
          title: {
            type: 'string',
            description: '新的会话标题（简洁准确的中文或双语短语，4-20字）'
          }
        },
        required: ['title']
      }
    },
    async execute(input, ctx) {
      const clean = sanitizeGeneratedTitle(String(input.title ?? ''))
      if (!clean || clean.length < 2) {
        return {
          output: '标题无效：请提供至少 2 个字符的简洁标题。',
          isError: true
        }
      }
      deps.onRenameSession(ctx.sessionId, clean)
      return {
        output: `已将当前会话重命名为：「${clean}」`,
        metadata: { title: clean }
      }
    }
  }
}
