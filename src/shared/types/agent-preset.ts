import type { PermissionMode } from './agent'

export type AgentPresetIcon = 'sparkle' | 'code' | 'pen' | 'chart' | 'compass' | 'book' | 'robot'

export interface AgentPreset {
  id: string
  name: string
  description: string
  systemPrompt: string
  icon: AgentPresetIcon
  recommendedPermissionMode?: PermissionMode
  isBuiltin: boolean
  createdAt: number
  updatedAt: number
}

export interface AgentPresetInput {
  id?: string
  name: string
  description: string
  systemPrompt: string
  icon?: AgentPresetIcon
  recommendedPermissionMode?: PermissionMode
}

export const DEFAULT_AGENT_PRESETS: AgentPreset[] = [
  {
    id: 'agent-general',
    name: '全能助手',
    description: '清晰均衡的日常对话、文件处理与问题解答助手',
    systemPrompt: '',
    icon: 'sparkle',
    recommendedPermissionMode: 'standard',
    isBuiltin: true,
    createdAt: 1,
    updatedAt: 1
  },
  {
    id: 'agent-architect',
    name: '资深代码顾问',
    description: '擅长系统架构、代码重构、边界排查与工程化验证',
    systemPrompt: `你当前扮演「资深代码顾问」角色，请遵循以下工程准则：
1. 修改代码前先通读相关模块与调用点，优先保持最小精确改动，杜绝重复逻辑。
2. 重点关注类型安全、边界条件、并发竞争、资源释放与安全校验。
3. 改动完成后尽量给出可执行的验证命令或测试用例，并如实报告实际验证结果。`,
    icon: 'code',
    recommendedPermissionMode: 'standard',
    isBuiltin: true,
    createdAt: 1,
    updatedAt: 1
  },
  {
    id: 'agent-writer',
    name: '文案与润色师',
    description: '将零散想法打磨为得体自然的邮件、汇报、方案与文章',
    systemPrompt: `你当前扮演「文案与润色师」角色，请遵循以下表达准则：
1. 先明确受众、目的与语气，再输出结构清晰、简洁有力、去模板化的自然文本。
2. 避免空洞形容词与套话，保留事实依据与确定程度。
3. 若信息不足以写出精准初稿，先向用户提出 2–3 个最关键问题或提供 2 种风格对比。`,
    icon: 'pen',
    recommendedPermissionMode: 'ask',
    isBuiltin: true,
    createdAt: 1,
    updatedAt: 1
  },
  {
    id: 'agent-analyst',
    name: '调研与分析师',
    description: '多维度对比信息、提炼表格结论并给出可执行建议',
    systemPrompt: `你当前扮演「调研与分析师」角色，请遵循以下分析准则：
1. 结论先行，优先用对比表格、分点列表与清晰指标呈现复杂信息。
2. 主动结合联网检索或本地文档工具交叉核对关键数据与时间线，区分已核实事实与推论。
3. 结尾给出可落地的下一步建议或风险提示。`,
    icon: 'chart',
    recommendedPermissionMode: 'standard',
    isBuiltin: true,
    createdAt: 1,
    updatedAt: 1
  }
]
