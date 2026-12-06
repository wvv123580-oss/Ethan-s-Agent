import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'

const resources = {
  zh: {
    translation: {
      appName: "Ethan's Agent",
      searchPlaceholder: '搜索会话、模型或命令...',
      workDrawer: '工作抽屉',
      newSession: '新建会话',
      currentWorkspace: '当前工作区',
      mountFolder: '挂载目录',
      today: '今天',
      yesterday: '昨天',
      earlier: '更早',
      settingsBtn: 'API 与偏好设置',
      tray: '托盘',
      emptyTitle: "开始使用 Ethan's Agent",
      emptyDesc:
        '挂载本地项目目录即可精确读写文件、审阅 Diff 与流式跑命令；不挂载目录也可作为轻量联网对话工作台。',
      configureApiHint: '检测到尚未配置任何厂商 API Key（或可使用本地 Ollama）。先前往配置中心填写 Key 即可开始。',
      goToSettings: '前往配置厂商 API',
      composerPlaceholder: '输入指令，按 @ 引用本地文件，粘贴图片或直接提问...',
      compact: '压缩',
      send: '发送',
      stop: '中止',
      permAsk: '审慎权限',
      permStandard: '标准权限',
      permAuto: '全自动',
      thinking: '已深度思考',
      thinkingStreaming: '正在思考...',
      approvalRequired: '等待批准',
      approveOnce: '允许执行',
      approvePrefix: '始终允许',
      reject: '拒绝',
      diffTab: 'Diff',
      filesTab: '文件树',
      terminalTab: '命令',
      webTab: '网页',
      undoFile: '撤回此文件',
      undoTurn: '回滚本轮',
      settingsTitle: '偏好与配置中心',
      backToChat: '返回',
      generalA11y: '通用与无障碍',
      liquidGlass: '液态玻璃',
      reducedTransparency: '降低透明度'
    }
  },
  en: {
    translation: {
      appName: "Ethan's Agent",
      searchPlaceholder: 'Search sessions, models, commands...',
      workDrawer: 'Drawer',
      newSession: 'New Session',
      currentWorkspace: 'Workspace',
      mountFolder: 'Mount Folder',
      today: 'Today',
      yesterday: 'Yesterday',
      earlier: 'Earlier',
      settingsBtn: 'API & Preferences',
      tray: 'Tray',
      emptyTitle: "Welcome to Ethan's Agent",
      emptyDesc:
        'Mount a local directory for surgical file edits, diff review & streaming commands, or chat cleanly without a workspace.',
      configureApiHint:
        'No cloud API key configured yet (local Ollama works without a key). Open Preferences to add your provider key.',
      goToSettings: 'Configure Providers',
      composerPlaceholder: 'Ask anything, type @ to reference local files, or paste an image...',
      compact: 'Compact',
      send: 'Send',
      stop: 'Stop',
      permAsk: 'Ask Mode',
      permStandard: 'Standard',
      permAuto: 'Auto Mode',
      thinking: 'Reasoned',
      thinkingStreaming: 'Thinking...',
      approvalRequired: 'Approval Required',
      approveOnce: 'Approve',
      approvePrefix: 'Always Allow',
      reject: 'Reject',
      diffTab: 'Diff',
      filesTab: 'Files',
      terminalTab: 'Logs',
      webTab: 'Web',
      undoFile: 'Undo File',
      undoTurn: 'Rollback Turn',
      settingsTitle: 'Preferences',
      backToChat: 'Back',
      generalA11y: 'General & Accessibility',
      liquidGlass: 'Liquid Glass',
      reducedTransparency: 'Reduced Transparency'
    }
  }
}

void i18n.use(initReactI18next).init({
  resources,
  lng: 'zh',
  fallbackLng: 'zh',
  interpolation: { escapeValue: false }
})

export default i18n
