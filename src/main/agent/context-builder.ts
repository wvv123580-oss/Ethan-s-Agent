import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { TaskPlanItem } from '../../shared/types/agent'
import type { MemoryCategory } from '../../shared/types/memory'
import type { RuleItem, SkillInput, SkillItem } from '../../shared/types/workspace'
import type { AppStore } from '../storage/store'
import { buildWorkspaceSnapshot, getCachedGitSummary } from './workspace-snapshot'

const MEMORY_CATEGORY_LABELS: Record<MemoryCategory, string> = {
  preference: '个人偏好',
  fact: '背景信息',
  workflow: '工作习惯',
  project: '项目约定'
}

export function sanitizeSkillSlug(name: string): string {
  const ascii = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
  if (ascii) return ascii.slice(0, 48)
  const hash = crypto.createHash('sha1').update(name.trim() || 'skill').digest('hex').slice(0, 8)
  return `skill-${hash}`
}

export function stripSkillFrontmatter(content: string): string {
  return content.replace(/^---\s*\r?\n[\s\S]*?\r?\n---\s*(?:\r?\n)?/, '').trim()
}

export function formatSkillMarkdown(name: string, description: string, body: string): string {
  const safeName = name.replace(/\r?\n/g, ' ').trim()
  const safeDesc = description.replace(/\r?\n/g, ' ').trim() || '自定义本地技能'
  const cleanBody = stripSkillFrontmatter(body)
  return `---\nname: ${JSON.stringify(safeName)}\ndescription: ${JSON.stringify(safeDesc)}\n---\n\n${cleanBody}\n`
}

function parseSkillMetadata(content: string, fallbackName: string): { name: string; description: string } {
  const fmMatch = content.match(/^---\s*\r?\n([\s\S]*?)\r?\n---/)
  if (!fmMatch) return { name: fallbackName, description: '自定义本地技能' }
  const block = fmMatch[1]
  const nameMatch = block.match(/^name:\s*(.+)$/m)
  const descMatch = block.match(/^description:\s*(.+)$/m)
  return {
    name: nameMatch ? nameMatch[1].replace(/^["']|["']$/g, '').trim() : fallbackName,
    description: descMatch ? descMatch[1].replace(/^["']|["']$/g, '').trim() : '自定义本地技能'
  }
}

export class ContextBuilder {
  lastRuleSources: readonly string[] = []
  workflowContext?: (sessionId:string)=>Promise<string>
  workflowExhausted?: (sessionId:string)=>Promise<boolean>
  private rulesSkillsCache: {
    key: string
    at: number
    result: { rules: RuleItem[]; skills: SkillItem[] }
  } | null = null
  constructor(
    private store: AppStore,
    private globalDataDir: string
  ) {}

  invalidateDiscoveryCache(): void {
    this.rulesSkillsCache = null
  }

  getGlobalSkillsDir(): string {
    const dir = path.join(this.globalDataDir, 'skills')
    fs.mkdirSync(dir, { recursive: true })
    return dir
  }

  discoverRulesAndSkills(workspaceRoot: string | null): {
    rules: RuleItem[]
    skills: SkillItem[]
  } {
    const cacheKey = workspaceRoot ?? '__global__'
    const now = Date.now()
    if (this.rulesSkillsCache && this.rulesSkillsCache.key === cacheKey && now - this.rulesSkillsCache.at < 5000) {
      return this.rulesSkillsCache.result
    }
    const rules: RuleItem[] = []
    const skills: SkillItem[] = []

    const scanRuleFile = (filePath: string, scope: 'workspace' | 'global', name: string): void => {
      if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        try {
          const content = fs.readFileSync(filePath, 'utf8').trim()
          if (content) {
            rules.push({
              id: `${scope}:${filePath}`,
              name,
              sourcePath: filePath,
              scope,
              content,
              enabled: true
            })
          }
        } catch {
          // ignore
        }
      }
    }

    const scanSkillsDir = (dirPath: string, scope: 'workspace' | 'global'): void => {
      if (!fs.existsSync(dirPath)) return
      try {
        for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
          if (entry.name.startsWith('.')) continue
          const skillFile = entry.isDirectory()
            ? path.join(dirPath, entry.name, 'SKILL.md')
            : entry.name.endsWith('.md')
              ? path.join(dirPath, entry.name)
              : null
          if (!skillFile || !fs.existsSync(skillFile)) continue
          const content = fs.readFileSync(skillFile, 'utf8')
          const rawSlug = entry.name.replace(/\.md$/i, '')
          const meta = parseSkillMetadata(content, rawSlug)
          const id = `${scope}:skill:${meta.name}`
          skills.push({
            id,
            slug: rawSlug,
            name: meta.name,
            description: meta.description,
            sourcePath: skillFile,
            scope,
            content,
            body: stripSkillFrontmatter(content),
            enabled: !this.store.isSkillDisabled(id),
            editable: scope === 'global'
          })
        }
      } catch {
        // ignore
      }
    }

    // Global rules & skills
    scanRuleFile(path.join(this.globalDataDir, 'AGENTS.md'), 'global', '全局 AGENTS.md')
    scanSkillsDir(path.join(this.globalDataDir, 'skills'), 'global')

    // Workspace rules & skills
    if (workspaceRoot) {
      scanRuleFile(path.join(workspaceRoot, 'AGENTS.md'), 'workspace', '项目 AGENTS.md')
      const wsRulesDir = path.join(workspaceRoot, '.agents', 'rules')
      if (fs.existsSync(wsRulesDir)) {
        for (const f of fs.readdirSync(wsRulesDir)) {
          if (f.startsWith('.')) continue
          if (f.endsWith('.md')) {
            scanRuleFile(path.join(wsRulesDir, f), 'workspace', `.agents/rules/${f}`)
          }
        }
      }
      scanSkillsDir(path.join(workspaceRoot, '.agents', 'skills'), 'workspace')
    }

    const result = { rules, skills }
    this.rulesSkillsCache = { key: cacheKey, at: now, result }
    return result
  }

  saveGlobalSkill(input: SkillInput): SkillItem {
    const name = input.name.trim()
    const body = stripSkillFrontmatter(input.content)
    if (!name || !body) {
      throw new Error('技能名称和指令内容不能为空')
    }
    const slug = sanitizeSkillSlug(input.slug?.trim() || name)
    const skillsDir = this.getGlobalSkillsDir()
    const skillFolder = path.join(skillsDir, slug)
    const resolvedDir = path.resolve(skillsDir)
    const resolvedFolder = path.resolve(skillFolder)
    if (!resolvedFolder.startsWith(resolvedDir + path.sep)) {
      throw new Error('非法的技能目录名称')
    }
    fs.mkdirSync(resolvedFolder, { recursive: true })
    const filePath = path.join(resolvedFolder, 'SKILL.md')
    const description = input.description.trim() || '自定义本地技能'
    const markdown = formatSkillMarkdown(name, description, body)
    fs.writeFileSync(filePath, markdown, 'utf8')

    const id = `global:skill:${name}`
    this.invalidateDiscoveryCache()
    return {
      id,
      slug,
      name,
      description,
      sourcePath: filePath,
      scope: 'global',
      content: markdown,
      body,
      enabled: !this.store.isSkillDisabled(id),
      editable: true
    }
  }

  deleteGlobalSkill(skillId: string): boolean {
    const { skills } = this.discoverRulesAndSkills(null)
    const target = skills.find((s) => s.id === skillId && s.scope === 'global')
    if (!target) return false

    const skillsDir = path.resolve(this.getGlobalSkillsDir())
    const targetPath = path.resolve(target.sourcePath)
    const rel = path.relative(skillsDir, targetPath)
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
      return false
    }

    const parentDir = path.dirname(targetPath)
    if (path.basename(targetPath).toLowerCase() === 'skill.md' && parentDir !== skillsDir) {
      fs.rmSync(parentDir, { recursive: true, force: true })
    } else {
      fs.rmSync(targetPath, { force: true })
    }
    this.store.setSkillEnabled(skillId, true)
    this.invalidateDiscoveryCache()
    return true
  }

  buildMemorySection(workspaceId: string | null): string {
    if (!this.store.getSettings().memoryEnabled) return ''
    const memories = this.store.listMemories({
      workspaceId: workspaceId ?? undefined,
      includeDisabled: false,
      forPrompt: true
    })
    if (memories.length === 0) return ''

    const lines: string[] = []
    let totalChars = 0
    for (const m of memories.slice(0, 30)) {
      const scopeTag = m.scope === 'workspace' ? '当前工作区' : '全局'
      const catTag = MEMORY_CATEGORY_LABELS[m.category] ?? m.category
      const line = `- [${catTag} · ${scopeTag}${m.pinned ? ' · 置顶' : ''}] **${m.title}**：${m.content}`
      if (totalChars + line.length > 4000) break
      lines.push(line)
      totalChars += line.length
    }
    if (lines.length === 0) return ''
    return `## 关于用户的长期记忆\n请在回复与执行中自然遵循以下已记住的偏好、习惯与背景信息：\n${lines.join('\n')}`
  }

  expandSkillAttachments(
    workspaceRoot: string | null,
    skillIds?: string[]
  ): { names: string[]; promptBlock: string } {
    if (!skillIds || skillIds.length === 0) return { names: [], promptBlock: '' }
    const { skills } = this.discoverRulesAndSkills(workspaceRoot)
    const names: string[] = []
    const blocks: string[] = []
    for (const id of skillIds) {
      const found = skills.find((s) => s.id === id && s.enabled)
        if (!found) throw new Error('所选技能已移除或禁用，请重新选择：'+id)
      const body = found.body ?? stripSkillFrontmatter(found.content)
      names.push(found.name)
        blocks.push(JSON.stringify({name:found.name,source:found.sourcePath,content:body}))
    }
    return {
      names,
        promptBlock: `<selected_skills>\n${blocks.join('\n')}\n</selected_skills>`
    }
  }

  buildAgentPersonaSection(agentPresetId?: string | null): string {
    if (!agentPresetId || agentPresetId === 'agent-general') return ''
    const preset = this.store.getAgentPreset(agentPresetId)
    if (!preset || !preset.systemPrompt.trim()) return ''
    return `## 当前助手角色：${preset.name}\n${preset.systemPrompt.trim()}`
  }

  buildTaskPlanSection(taskPlan?: TaskPlanItem[]): string {
    if (!taskPlan || taskPlan.length === 0) return ''
    const hasOpen = taskPlan.some((i) => i.status === 'pending' || i.status === 'in_progress' || i.status === 'blocked')
    if (!hasOpen) return ''
    const lines = taskPlan.map((i, idx) => {
      const tag =
        i.status === 'done'
          ? '[已完成]'
          : i.status === 'in_progress'
            ? '[进行中]'
            : i.status === 'blocked'
              ? '[阻塞]'
              : '[待处理]'
      return `${idx + 1}. ${tag} ${i.title}${i.note ? `（${i.note}）` : ''}`
    })
    return `## 当前任务进度锚点（请严格对齐，完成每步后调用 update_task_plan 更新）\n${lines.join('\n')}`
  }

  /**
   * Builds only the stable, cache-friendly system prompt prefix (rules, persona, workspace snapshot, skills index).
   * Volatile per-turn state (taskPlan, invoked skills, workflow checkpoints) belongs in `buildDynamicTailSections`.
   */
  buildStaticSystemPrompt(
    workspaceRoot: string | null,
    options?: {
      workspaceId?: string | null
      agentPresetId?: string | null
    }
  ): string {
    const { rules, skills } = this.discoverRulesAndSkills(workspaceRoot)
    this.lastRuleSources = rules.map((rule) => rule.sourcePath)
    const settings = this.store.getSettings()
    const envSnapshot = buildWorkspaceSnapshot(workspaceRoot, settings.defaultShell)

    const parts: string[] = [
      "你是 Ethan's Agent —— 一位严谨、直接、像资深同事般自然协作的桌面 AI 智能体助手。回答直接给结论与方案，不铺垫“作为 AI 助手”“仅供参考”等免责套话；遇到真实边界用一句具体平实的话说明即可。",
      '## 会话标题管理\n你可以随时调用 `rename_session` 工具主动重命名当前会话标题（建议在每轮对话开始且话题明确变化时，或用户明确要求改名时直接调用，标题控制在 4-20 字，简洁准确）。',
      workspaceRoot
        ? `当前已挂载本地工作区目录：${workspaceRoot}\n请遵循高可靠工程纪律：\n1. **先读后改**：修改任何文件前先读取核对上下文，优先使用 \`edit_file\` 进行精确最小替换。\n2. **改后必验**：完成关键代码或配置修改后，主动运行类型检查、单元测试或构建命令核实结果，绝不凭猜测宣称完成。\n3. **多步防遗忘**：当任务包含 3 个以上步骤时，先调用 \`update_task_plan\` 建立步骤清单并在推进时持续更新。\n4. **诚实透明**：绝不编造未实际读取的文件内容或未运行的命令输出。`
        : '当前为通用轻对话模式（未挂载本地工作目录）。你可以进行高质量分析、写作与图片理解，需要最新事实时主动调用 `web_search` 与 `web_fetch` 获取一手资料，绝不编造事实。',
      `## 当前运行环境与项目快照\n${envSnapshot}`
    ]

    const personaSection = this.buildAgentPersonaSection(options?.agentPresetId)
    if (personaSection) parts.push(personaSection)

    if (rules.length > 0) {
      parts.push(
        '## 已加载的规则文件 (Rules)\n' +
          rules.map((r) => `### ${r.name}\n${r.content}`).join('\n\n')
      )
    }

    const enabledSkills = skills.filter((s) => s.enabled)
    if (enabledSkills.length > 0) {
      parts.push(
        '## 可用技能索引 (Skills)\n' +
          enabledSkills
            .map((s) => `- **${s.name}**: ${s.description}（文件路径: \`${s.sourcePath}\`，需要时可用 read_file 读取完整指令）`)
            .join('\n')
      )
    }

    if (settings.memoryEnabled) {
      parts.push(
        '## 长期记忆能力\n当用户明确要求“记住/以后都这样”或分享了长期个人偏好、项目约定时，可主动调用 `memory_save` 持久化保存；当用户要求忘掉某条偏好时，可先 `memory_list` 再调用 `memory_delete`。'
      )
    }

    return parts.join('\n\n')
  }

  /**
   * Volatile per-turn context appended as an ephemeral tail (never written to persisted history)
   * so updating task plans, checkpoints, or memories never invalidates the cached prefix.
   */
  buildDynamicTailSections(
    workspaceRoot: string | null,
    options?: {
      workspaceId?: string | null
      invokedSkillIds?: string[]
      taskPlan?: TaskPlanItem[]
    }
  ): string[] {
    const sections: string[] = []
    const gitSummary = getCachedGitSummary(workspaceRoot)
    if (gitSummary) {
      sections.push(`## 当前工作区 Git 状态\n${gitSummary}`)
    }
    const memorySection = this.buildMemorySection(options?.workspaceId ?? null)
    if (memorySection) sections.push(memorySection)

    const planSection = this.buildTaskPlanSection(options?.taskPlan)
    if (planSection) sections.push(planSection)

    const invoked = this.expandSkillAttachments(workspaceRoot, options?.invokedSkillIds)
    if (invoked.promptBlock) {
      sections.push(`## 本轮显式调用的技能指令（请优先遵循）\n${invoked.promptBlock}`)
    }
    return sections
  }

  buildSystemPrompt(
    workspaceRoot: string | null,
    options?: {
      workspaceId?: string | null
      invokedSkillIds?: string[]
      agentPresetId?: string | null
      taskPlan?: TaskPlanItem[]
    }
  ): string {
    const { rules, skills } = this.discoverRulesAndSkills(workspaceRoot)
    this.lastRuleSources=rules.map(rule=>rule.sourcePath)
    const settings = this.store.getSettings()
    const envSnapshot = buildWorkspaceSnapshot(workspaceRoot, settings.defaultShell)

    // --- Stable Static Prefix (Cache-Friendly) ---
    const parts: string[] = [
      "你是 Ethan's Agent —— 一位严谨、直接、像资深同事般自然协作的桌面 AI 智能体助手。回答直接给结论与方案，不铺垫“作为 AI 助手”“仅供参考”等免责套话；遇到真实边界用一句具体平实的话说明即可。",
      '## 会话标题管理\n你可以随时调用 `rename_session` 工具主动重命名当前会话标题（建议在每轮对话开始且话题明确变化时，或用户明确要求改名时直接调用，标题控制在 4-20 字，简洁准确）。',
      workspaceRoot
        ? `当前已挂载本地工作区目录：${workspaceRoot}\n请遵循高可靠工程纪律：\n1. **先读后改**：修改任何文件前先读取核对上下文，优先使用 \`edit_file\` 进行精确最小替换。\n2. **改后必验**：完成关键代码或配置修改后，主动运行类型检查、单元测试或构建命令核实结果，绝不凭猜测宣称完成。\n3. **多步防遗忘**：当任务包含 3 个以上步骤时，先调用 \`update_task_plan\` 建立步骤清单并在推进时持续更新。\n4. **诚实透明**：绝不编造未实际读取的文件内容或未运行的命令输出。`
        : '当前为通用轻对话模式（未挂载本地工作目录）。你可以进行高质量分析、写作与图片理解，需要最新事实时主动调用 `web_search` 与 `web_fetch` 获取一手资料，绝不编造事实。',
      `## 当前运行环境与项目快照\n${envSnapshot}`
    ]

    const personaSection = this.buildAgentPersonaSection(options?.agentPresetId)
    if (personaSection) {
      parts.push(personaSection)
    }

    if (rules.length > 0) {
      parts.push(
        '## 已加载的规则文件 (Rules)\n' +
          rules.map((r) => `### ${r.name}\n${r.content}`).join('\n\n')
      )
    }

    const enabledSkills = skills.filter((s) => s.enabled)
    if (enabledSkills.length > 0) {
      parts.push(
        '## 可用技能索引 (Skills)\n' +
          enabledSkills
            .map((s) => `- **${s.name}**: ${s.description}（文件路径: \`${s.sourcePath}\`，需要时可用 read_file 读取完整指令）`)
            .join('\n')
      )
    }

    // --- Dynamic Suffix (Per-Turn / Session State) ---
    const memoryEnabled = settings.memoryEnabled
    const memorySection = this.buildMemorySection(options?.workspaceId ?? null)
    if (memorySection) {
      parts.push(memorySection)
    }
    if (memoryEnabled) {
      parts.push(
        '## 长期记忆能力\n当用户明确要求“记住/以后都这样”或分享了长期个人偏好、项目约定时，可主动调用 `memory_save` 持久化保存；当用户要求忘掉某条偏好时，可先 `memory_list` 再调用 `memory_delete`。'
      )
    }

    const planSection = this.buildTaskPlanSection(options?.taskPlan)
    if (planSection) {
      parts.push(planSection)
    }

    const invoked = this.expandSkillAttachments(workspaceRoot, options?.invokedSkillIds)
    if (invoked.promptBlock) {
      parts.push(`## 本轮显式调用的技能指令（请优先遵循）\n${invoked.promptBlock}`)
    }

    return parts.join('\n\n')
  }

  expandFileMentions(workspaceRoot: string | null, files: string[]): string {
    if (!files || files.length === 0) return ''
    const blocks: string[] = []
    for (const rel of files) {
      const target = workspaceRoot ? path.resolve(workspaceRoot, rel) : path.resolve(rel)
      if (!fs.existsSync(target) || !fs.statSync(target).isFile()) continue
      try {
        const content = fs.readFileSync(target, 'utf8')
        const clipped =
          content.length > 12000
            ? `${content.slice(0, 12000)}\n...(已截断，共 ${content.length} 字符)`
            : content
        blocks.push(`<referenced_file path="${rel}">\n${clipped}\n</referenced_file>`)
      } catch {
        // ignore unreadable file
      }
    }
    return blocks.join('\n\n')
  }
}
