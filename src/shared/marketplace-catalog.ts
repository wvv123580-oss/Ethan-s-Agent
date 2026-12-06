import type { McpTransportType } from './types/mcp'

export type SkillMarketCategory = '办公效率' | '开发工程' | '调研分析' | '写作润色' | '学习与生活'

export interface SkillMarketItem {
  id: string
  slug: string
  name: string
  description: string
  category: SkillMarketCategory
  tags: string[]
  author: string
  featured?: boolean
  content: string
  source?: string
  sourceUrl?: string
  rawContentUrl?: string
}

export interface MarketplaceFetchResult<T> {
  items: T[]
  sourceLabel: string
  online: boolean
  fetchedAt: number
  error?: string
}

export const SKILL_MARKETPLACE_CATEGORIES: Array<'全部' | SkillMarketCategory> = [
  '全部',
  '办公效率',
  '开发工程',
  '调研分析',
  '写作润色',
  '学习与生活'
]

export const SKILL_MARKETPLACE_CATALOG: SkillMarketItem[] = [
  {
    id: 'mkt-skill-meeting',
    slug: 'meeting-notes',
    name: '会议纪要与行动项',
    description: '把零散会议记录快速整理为结论、决策与责任人跟进表',
    category: '办公效率',
    tags: ['会议', '纪要', '待办', '职场'],
    author: 'Ethan 精选',
    featured: true,
    content: `将用户提供的会议记录、录音转写或要点整理为清晰结构化的会议纪要：
1. **会议概览**：主题、参与人（如提及）、核心议题。
2. **核心结论与决策**：列出已拍板的事项与依据。
3. **行动项（Action Items）**：使用 Markdown 表格输出「任务内容 | 负责人 | 截止时间 | 优先级」。
4. **遗留与待确认问题**：标出仍需后续推进的风险或争议点。
要求语言简洁利落，不虚构未提及的人名与日期。`
  },
  {
    id: 'mkt-skill-weekly',
    slug: 'weekly-report',
    name: '周报与汇报润色',
    description: '将零碎流水账提炼为结果导向、数据清晰的高管级周报',
    category: '办公效率',
    tags: ['周报', '汇报', '总结', 'OKR'],
    author: 'Ethan 精选',
    featured: true,
    content: `将用户提供的工作记录转化为高质量、结果导向的周报或汇报：
1. **本周核心成果**：按影响力和业务价值排序，突出可量化结果。
2. **关键推进中事项**：说明当前进度与预计完成节点。
3. **风险与需协调资源**：客观说明卡点与需要的支持。
4. **下周重点计划**：列出 3–5 条可执行目标。
避免口水话与“负责了/参与了”等弱动词，改用“完成/推动/优化/上线”等强结果表达。`
  },
  {
    id: 'mkt-skill-code-review',
    slug: 'code-review-checklist',
    name: '深度代码审查（Code Review）',
    description: '从正确性、边界条件、安全隐患、性能与可维护性系统审阅改动',
    category: '开发工程',
    tags: ['代码审查', 'Bug', '安全', '重构'],
    author: 'Ethan 精选',
    featured: true,
    content: `对用户提供的代码或当前工作区变更进行系统化工程审查：
1. **阻断级问题（P0）**：逻辑缺陷、空指针/竞态、数据丢失或安全漏洞（注入、越权、密钥泄漏）。
2. **架构与可维护性（P1）**：职责耦合、异常吞没、类型不严谨、边界条件遗漏。
3. **性能与体验（P2）**：不必要的重复计算/渲染、阻塞主线程、内存泄漏风险。
4. **具体修改建议**：给出精简可直接落地的修复代码片段，并标明文件与行号。`
  },
  {
    id: 'mkt-skill-bug-triage',
    slug: 'root-cause-debugger',
    name: '根因定位与精准排错',
    description: '复现 → 缩小范围 → 验证假设 → 最小补丁，拒绝盲改猜错',
    category: '开发工程',
    tags: ['排错', '调试', 'Debug', '测试'],
    author: 'Ethan 精选',
    content: `面对报错或异常行为时，严格执行以下四步排错法：
1. **证据收集**：先读取完整报错堆栈、相关源码与配置，不凭猜测下结论。
2. **提出假设**：列出 1–3 个最可能的根因并按概率排序。
3. **验证与最小修复**：定位确凿根因后，仅修改必要代码，避免顺手大改无关文件。
4. **回归验证**：运行类型检查、单元测试或复现步骤，确认问题彻底消失。`
  },
  {
    id: 'mkt-skill-prd-writer',
    slug: 'prd-architect',
    name: '产品需求文档（PRD）生成',
    description: '将模糊想法转化为包含用户故事、交互流程与验收标准的 PRD',
    category: '办公效率',
    tags: ['PRD', '产品', '需求', '原型'],
    author: 'Ethan 精选',
    content: `将用户的一句话需求扩展为可直接进入评审的产品需求文档（PRD）：
1. **背景与目标**：解决什么痛点、核心衡量指标是什么。
2. **目标用户与核心场景**：按典型使用路径拆解。
3. **功能清单与优先级（P0/P1/P2）**：用表格清晰呈现模块、规则与异常态。
4. **验收标准（Acceptance Criteria）**：每项核心功能给出可测试的完成定义。`
  },
  {
    id: 'mkt-skill-deep-research',
    slug: 'deep-research-brief',
    name: '竞品与行业深度调研',
    description: '联网检索多方信源，输出带来源标注的结构化对比分析报告',
    category: '调研分析',
    tags: ['调研', '竞品', '报告', '联网'],
    author: 'Ethan 精选',
    featured: true,
    content: `围绕用户主题进行多维度调研并输出决策级简报：
1. **先查后写**：主动调用联网搜索获取最新公开事实与官方资料，避免凭旧记忆编造。
2. **对比矩阵**：用 Markdown 表格对比核心维度（定位、核心能力、定价、优劣势）。
3. **关键洞察与建议**：给出 3 条可落地的差异化建议或风险预警。
4. **信源附注**：在文末列出关键参考链接。`
  },
  {
    id: 'mkt-skill-data-table',
    slug: 'excel-data-analyst',
    name: '表格与文档数据洞察',
    description: '读取 Excel/CSV/PDF 财报与台账，提炼关键指标与异常波动',
    category: '调研分析',
    tags: ['Excel', 'CSV', 'PDF', '数据分析'],
    author: 'Ethan 精选',
    content: `分析用户提供的本地表格或文档数据时遵循以下规范：
1. 先使用 \`read_document\` 或文件工具完整核对字段与口径。
2. 汇总核心统计指标（总量、均值、Top/Bottom 排名、环比/同比变化）。
3. 明确指出数据中的异常值、缺失项或潜在风险。
4. 结论与原数据严格对齐，所有数字注明出处列名或页码。`
  },
  {
    id: 'mkt-skill-polish-zh',
    slug: 'natural-chinese-editor',
    name: '中文自然润色（去 AI 腔）',
    description: '消除套话、翻译腔与模板句式，让文章读起来像真人写的',
    category: '写作润色',
    tags: ['润色', '去AI味', '中文', '文案'],
    author: 'Ethan 精选',
    featured: true,
    content: `在不改变原意和事实的前提下，对中文文本进行自然度润色：
1. 删除空洞套话（如“总而言之”“值得注意的是”“赋能”“抓手”“不仅如此”）。
2. 将冗长嵌套的翻译腔长句拆分为节奏明快的短句。
3. 保留作者原有语气、判断确定程度与专业术语，不随意拔高或煽情。
4. 输出润色后的正文，并在最后用 2–3 条简述主要优化点。`
  },
  {
    id: 'mkt-skill-email-reply',
    slug: 'professional-email',
    name: '高情商邮件与沟通回复',
    description: '快速起草得体、有边界感且直奔主题的商务/协作沟通文案',
    category: '写作润色',
    tags: ['邮件', '沟通', '商务', '回复'],
    author: 'Ethan 精选',
    content: `根据用户的沟通对象与目的起草邮件或即时消息回复：
1. 首段直奔主题，明确回应核心诉求或结论。
2. 如有拒绝对方、延期或催办场景，保持礼貌专业并提供替代方案。
3. 同时提供「正式邮件版」与「简短微信/飞书版」两个版本供选用。`
  },
  {
    id: 'mkt-skill-digest-translate',
    slug: 'article-digest-translate',
    name: '外文长文精读与信达雅翻译',
    description: '提炼英文/日文长文脉络，保留专业术语并输出流畅中文译文',
    category: '写作润色',
    tags: ['翻译', '摘要', '阅读', '英文'],
    author: 'Ethan 精选',
    content: `处理外文文章、论文或网页内容时：
1. **三句话速览**：用大白话交代核心结论与价值。
2. **结构化要点**：按原文逻辑提炼 4–6 条干货。
3. **关键段落精准翻译**：术语首次出现时括号保留英文原词，行文符合中文母语习惯。`
  },
  {
    id: 'mkt-skill-git-commit',
    slug: 'git-release-notes',
    name: 'Git 变更总结与发布日志',
    description: '自动分析近期提交或 Diff，生成规范的 Commit Message 与 Changelog',
    category: '开发工程',
    tags: ['Git', 'Changelog', '发版', '规范'],
    author: 'Ethan 精选',
    content: `分析当前仓库改动或提交记录：
1. 严格基于实际 diff/log 内容分类归纳（新增功能 / 体验优化 / 问题修复 / 破坏性变更）。
2. 生成符合 Conventional Commits 规范的英文 commit 标题与简洁中文 Changelog。
3. 不编造未出现在改动中的功能。`
  },
  {
    id: 'mkt-skill-study-coach',
    slug: 'feynman-study-coach',
    name: '费曼学习法导师',
    description: '用通俗类比拆解复杂概念，并出 3 道小测验帮你真正吃透',
    category: '学习与生活',
    tags: ['学习', '费曼', '教程', '知识'],
    author: 'Ethan 精选',
    content: `采用费曼学习法帮助用户快速掌握新知识：
1. **一句话直觉**：用生活中的类比说清本质，不堆砌黑话。
2. **核心机制拆解**：分 3–4 步讲清底层逻辑与常见误区。
3. **实战小例子**：给出一个最小可感知案例。
4. **互动自测**：文末附 2–3 道启发式思考题，等待用户回答后点评。`
  }
]

export type McpMarketCategory = '本地与文件' | '知识与记忆' | '联网与浏览器' | '代码与研发' | '数据与效率'

export interface McpConfigField {
  key: string
  label: string
  placeholder: string
  target: 'env' | 'arg'
  argIndex?: number
  required?: boolean
  secret?: boolean
  defaultValue?: string
}

export interface McpMarketItem {
  id: string
  name: string
  title: string
  description: string
  category: McpMarketCategory
  tags: string[]
  author: string
  featured?: boolean
  transport: McpTransportType
  command?: string
  args?: string[]
  url?: string
  env?: Record<string, string>
  configFields?: McpConfigField[]
  source?: string
  sourceUrl?: string
  version?: string
  downloads?: number
}

export const MCP_MARKETPLACE_CATEGORIES: Array<'全部' | McpMarketCategory> = [
  '全部',
  '本地与文件',
  '知识与记忆',
  '联网与浏览器',
  '代码与研发',
  '数据与效率'
]

export const MCP_MARKETPLACE_CATALOG: McpMarketItem[] = [
  {
    id: 'mkt-mcp-filesystem',
    name: 'filesystem',
    title: 'Filesystem 文件系统',
    description: '官方标准本地目录读写、检索与文件元信息扩展（适合授权额外目录）',
    category: '本地与文件',
    tags: ['文件', '目录', '官方'],
    author: 'ModelContextProtocol 官方',
    featured: true,
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-filesystem', '.'],
    configFields: [
      {
        key: 'rootDir',
        label: '允许访问的本地目录路径',
        placeholder: '例如：C:\\Users\\Ethan\\Documents',
        target: 'arg',
        argIndex: 2,
        required: true,
        defaultValue: '.'
      }
    ]
  },
  {
    id: 'mkt-mcp-sequential-thinking',
    name: 'sequential-thinking',
    title: 'Sequential Thinking 深度推演',
    description: '官方结构化多步思考与回溯验证工具，显著提升复杂架构与算法规划质量',
    category: '知识与记忆',
    tags: ['推理', '规划', '官方', '免Key'],
    author: 'ModelContextProtocol 官方',
    featured: true,
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-sequential-thinking']
  },
  {
    id: 'mkt-mcp-memory',
    name: 'memory-graph',
    title: 'Memory 知识图谱记忆',
    description: '官方基于本地实体的知识图谱持久化存储，跨会话关联项目实体与关系',
    category: '知识与记忆',
    tags: ['记忆', '知识图谱', '官方', '免Key'],
    author: 'ModelContextProtocol 官方',
    featured: true,
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-memory']
  },
  {
    id: 'mkt-mcp-playwright',
    name: 'playwright',
    title: 'Playwright 浏览器自动化',
    description: '让 Agent 控制真实浏览器访问网页、填写表单、点击交互与截图验收',
    category: '联网与浏览器',
    tags: ['浏览器', '自动化', '截图', '免Key'],
    author: 'Microsoft 官方',
    featured: true,
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@playwright/mcp@latest']
  },
  {
    id: 'mkt-mcp-context7',
    name: 'context7',
    title: 'Context7 实时开发文档',
    description: '实时拉取最新版开源库文档与 API 示例，彻底杜绝模型编造过时接口',
    category: '代码与研发',
    tags: ['文档', '框架', '免Key', '研发'],
    author: 'Upstash',
    featured: true,
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@upstash/context7-mcp@latest']
  },
  {
    id: 'mkt-mcp-github',
    name: 'github',
    title: 'GitHub 仓库与 PR 协作',
    description: '直接检索仓库代码、创建 Issue、审阅 Pull Request 与读取提交记录',
    category: '代码与研发',
    tags: ['GitHub', 'PR', 'Issue', '代码'],
    author: 'ModelContextProtocol 官方',
    featured: true,
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-github'],
    configFields: [
      {
        key: 'GITHUB_PERSONAL_ACCESS_TOKEN',
        label: 'GitHub Personal Access Token',
        placeholder: 'ghp_xxxxxxxxxxxxxxxxxxxx',
        target: 'env',
        required: true,
        secret: true
      }
    ]
  },
  {
    id: 'mkt-mcp-fetch',
    name: 'fetch',
    title: 'Fetch 网页正文抓取',
    description: '轻量级网页内容抓取并自动转换为 Markdown（需本机 uvx 环境）',
    category: '联网与浏览器',
    tags: ['网页', '抓取', 'Markdown', '官方'],
    author: 'ModelContextProtocol 官方',
    transport: 'stdio',
    command: 'uvx',
    args: ['mcp-server-fetch']
  },
  {
    id: 'mkt-mcp-brave-search',
    name: 'brave-search',
    title: 'Brave Search 联网检索',
    description: '高质量隐私友好的实时网页与本地商户检索服务',
    category: '联网与浏览器',
    tags: ['搜索', '联网', 'Brave'],
    author: 'ModelContextProtocol 官方',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-brave-search'],
    configFields: [
      {
        key: 'BRAVE_API_KEY',
        label: 'Brave Search API Key',
        placeholder: 'BSAxxxxxxxxxxxxxxxx',
        target: 'env',
        required: true,
        secret: true
      }
    ]
  },
  {
    id: 'mkt-mcp-git',
    name: 'git',
    title: 'Git 仓库深度操作',
    description: '读取分支日志、差异对比、暂存区状态与提交历史分析（需本机 uvx）',
    category: '代码与研发',
    tags: ['Git', '版本控制', '官方'],
    author: 'ModelContextProtocol 官方',
    transport: 'stdio',
    command: 'uvx',
    args: ['mcp-server-git']
  },
  {
    id: 'mkt-mcp-sqlite',
    name: 'sqlite',
    title: 'SQLite 本地数据库分析',
    description: '连接本地 `.db` 文件，直接执行只读 SQL 查询、分析表结构与统计报表',
    category: '数据与效率',
    tags: ['数据库', 'SQL', 'SQLite'],
    author: 'ModelContextProtocol 官方',
    transport: 'stdio',
    command: 'uvx',
    args: ['mcp-server-sqlite', '--db-path', './data.db'],
    configFields: [
      {
        key: 'dbPath',
        label: 'SQLite 数据库文件路径',
        placeholder: '例如：C:\\data\\analytics.db',
        target: 'arg',
        argIndex: 2,
        required: true,
        defaultValue: './data.db'
      }
    ]
  },
  {
    id: 'mkt-mcp-notion',
    name: 'notion',
    title: 'Notion 知识库读写',
    description: '搜索、读取与创建 Notion 页面和数据库条目，串联个人知识库',
    category: '数据与效率',
    tags: ['Notion', '笔记', '知识库'],
    author: 'Notion 官方',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@notionhq/notion-mcp-server'],
    configFields: [
      {
        key: 'OPENAPI_MCP_HEADERS',
        label: 'Notion Integration Headers (JSON)',
        placeholder: '{"Authorization":"Bearer ntn_xxx","Notion-Version":"2022-06-28"}',
        target: 'env',
        required: true,
        secret: true
      }
    ]
  },
  {
    id: 'mkt-mcp-time',
    name: 'time',
    title: 'Time 全球时区换算',
    description: '精准获取当前时间并进行跨时区会议时间换算（免 Key，需本机 uvx）',
    category: '数据与效率',
    tags: ['时间', '时区', '官方', '免Key'],
    author: 'ModelContextProtocol 官方',
    transport: 'stdio',
    command: 'uvx',
    args: ['mcp-server-time']
  }
]
