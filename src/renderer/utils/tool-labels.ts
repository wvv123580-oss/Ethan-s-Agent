export type ToolIconKind =
  | 'file-create'
  | 'file-edit'
  | 'file-read'
  | 'search'
  | 'terminal'
  | 'web'
  | 'memory'
  | 'tool'

export interface FriendlyToolLabel {
  verb: string
  target: string
  iconKind: ToolIconKind
}

function basenameOf(raw: string): string {
  const cleaned = raw.replace(/\\/g, '/').replace(/\/+$/, '')
  const parts = cleaned.split('/').filter(Boolean)
  return parts[parts.length - 1] || raw
}

export function formatToolAction(
  name: string,
  input: Record<string, unknown>
): FriendlyToolLabel {
  const pathVal =
    typeof input.path === 'string'
      ? input.path
      : typeof input.file_path === 'string'
        ? input.file_path
        : typeof input.target === 'string'
          ? input.target
          : ''

  if (name === 'write_file') {
    return { verb: '新建', target: pathVal ? basenameOf(pathVal) : '文件', iconKind: 'file-create' }
  }
  if (name === 'edit_file') {
    return { verb: '修改', target: pathVal ? basenameOf(pathVal) : '文件', iconKind: 'file-edit' }
  }
  if (name === 'delete_file') {
    return { verb: '删除', target: pathVal ? basenameOf(pathVal) : '文件', iconKind: 'file-edit' }
  }
  if (name === 'read_file' || name === 'read_document') {
    return { verb: '读取', target: pathVal ? basenameOf(pathVal) : '文件', iconKind: 'file-read' }
  }
  if (name === 'list_dir') {
    return { verb: '浏览目录', target: pathVal ? basenameOf(pathVal) : '当前目录', iconKind: 'search' }
  }
  if (name === 'search_files' || name === 'grep_files') {
    const q =
      typeof input.pattern === 'string'
        ? input.pattern
        : typeof input.query === 'string'
          ? input.query
          : '*'
    return { verb: '搜索', target: q, iconKind: 'search' }
  }
  if (name === 'run_command') {
    const cmd = typeof input.command === 'string' ? input.command.trim() : '命令'
    return {
      verb: '运行',
      target: cmd.length > 44 ? `${cmd.slice(0, 44)}…` : cmd,
      iconKind: 'terminal'
    }
  }
  if (name === 'web_search') {
    const q = typeof input.query === 'string' ? input.query : ''
    return { verb: '联网搜索', target: q, iconKind: 'web' }
  }
  if (name === 'web_fetch') {
    const u = typeof input.url === 'string' ? input.url : ''
    try {
      const host = u ? new URL(u).hostname : ''
      return { verb: '阅读网页', target: host || u, iconKind: 'web' }
    } catch {
      return { verb: '阅读网页', target: u, iconKind: 'web' }
    }
  }
  if (name === 'review_local_page') {
    return { verb: '视觉验收', target: typeof input.viewport === 'string' ? input.viewport : '', iconKind: 'web' }
  }
  if (name === 'review_workspace') {
    const count = Array.isArray(input.questions) ? input.questions.length : 0
    return { verb: '并行审阅', target: count ? `${count} 项问题` : '', iconKind: 'file-read' }
  }
  if (name === 'memory_save') {
    const title = typeof input.title === 'string' ? input.title : '偏好'
    return { verb: '记住', target: title, iconKind: 'memory' }
  }
  if (name === 'memory_list') {
    return { verb: '查阅记忆', target: typeof input.query === 'string' ? input.query : '', iconKind: 'memory' }
  }
  if (name === 'memory_delete') {
    return { verb: '移除记忆', target: typeof input.id === 'string' ? input.id : '', iconKind: 'memory' }
  }
  if (name === 'update_task_plan') {
    const count = Array.isArray(input.items) ? input.items.length : 0
    return { verb: '更新任务清单', target: count > 0 ? `${count} 项步骤` : '', iconKind: 'tool' }
  }
  if (name === 'rename_session') {
    const title = typeof input.title === 'string' ? input.title.trim() : ''
    return { verb: '重命名会话', target: title, iconKind: 'file-edit' }
  }
  if (name.startsWith('mcp__')) {
    const segs = name.split('__').slice(1)
    return { verb: segs[0] || '扩展工具', target: segs.slice(1).join(' / '), iconKind: 'tool' }
  }

  const fallbackTarget =
    pathVal
      ? basenameOf(pathVal)
      : typeof input.command === 'string'
        ? input.command.slice(0, 40)
        : typeof input.query === 'string'
          ? input.query
          : ''
  return { verb: name, target: fallbackTarget, iconKind: 'tool' }
}

export function buildTimelineSummary(params: {
  hasThinking: boolean
  tools: Array<{ name: string; input: Record<string, unknown> }>
  isLive?: boolean
}): string {
  const parts: string[] = []
  if (params.hasThinking) {
    parts.push(params.isLive ? '正在思考' : '思考')
  }

  if (params.tools.length === 1) {
    const info = formatToolAction(params.tools[0].name, params.tools[0].input)
    if (info.verb === '新建' || info.verb === '修改') {
      parts.push(`${info.verb} 1 个文件${info.target ? ` · ${info.target}` : ''}`)
    } else if (info.verb === '搜索' || info.verb === '浏览目录') {
      parts.push('查找文件')
    } else {
      const compactVerb = info.verb.length > 36 ? `${info.verb.slice(0, 36)}…` : info.verb
      parts.push(info.target ? `${compactVerb} · ${info.target}` : compactVerb)
    }
  } else if (params.tools.length > 1) {
    const writeCount = params.tools.filter(
      (t) => t.name === 'write_file' || t.name === 'edit_file'
    ).length
    if (writeCount > 0 && writeCount === params.tools.length) {
      parts.push(`处理 ${writeCount} 个文件`)
    } else {
      parts.push(`执行 ${params.tools.length} 项操作`)
    }
  }

  if (parts.length === 0) return params.isLive ? '处理中...' : '已完成'
  return parts.join('、')
}
