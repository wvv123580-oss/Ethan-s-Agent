import { ArrowBendDownRight, ArrowRight, ArrowUpRight, ChatsCircle, CircleNotch, FolderSimple, Plus, WarningCircle } from '@phosphor-icons/react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '../../stores/appStore'
import { ENGINE_LABELS } from './engine-labels'

export function Dashboard() {
  const {
    sessions, workspaces, approvals, tasks, activeId, selectSession,
    createNewSession, openPrimaryView, setSettingsOpen
  } = useAppStore(useShallow((state) => ({
    sessions: state.sessions,
    workspaces: state.workspaces,
    approvals: state.pendingApprovalsBySession,
    tasks: state.scheduledTasks,
    activeId: state.activeSession?.id,
    selectSession: state.selectSession,
    createNewSession: state.createNewSession,
    openPrimaryView: state.openPrimaryView,
    setSettingsOpen: state.setSettingsOpen
  })))
  const recent = [...sessions].sort((a, b) => b.updatedAt - a.updatedAt)
  const active = recent.find((session) => session.id === activeId)
  const resume = active && (active.engineLocked || active.workspaceId !== 'ws-general')
    ? active
    : recent.find((session) => session.engineLocked || session.workspaceId !== 'ws-general')
  const projects = workspaces.filter((workspace) => workspace.rootPath)
    .sort((a, b) => b.lastOpenedAt - a.lastOpenedAt)
  const attention = recent.filter((session) =>
    approvals[session.id] || session.status === 'aborted' || session.status === 'error'
  ).slice(0, 3)
  const failedJobs = tasks.filter((task) => task.lastStatus === 'error').slice(0, Math.max(0, 3 - attention.length))
  const projectName = (id: string) => projects.find((workspace) => workspace.id === id)?.name ?? '通用对话'
  const recentOthers = recent.filter((session) => session.id !== resume?.id).slice(0, 5)

  return (
    <main className="desk-page ea-scroll" aria-labelledby="desk-title">
      <div className="desk-inner lg-stagger">
        <header className="desk-heading">
          <h1 id="desk-title">工作台</h1>
          {resume && (
            <button className="surface-button surface-primary" type="button" onClick={() => void createNewSession()}>
              <Plus size={18} /> 新建会话
            </button>
          )}
        </header>

          <section className="desk-resume" aria-label="继续会话">
            <div className="desk-resume-copy">
              <span className="desk-resume-category"><ArrowBendDownRight size={17} /> {resume ? '继续会话' : '开始对话'}</span>
              <h2>{resume?.title ?? '从一个想法开始'}</h2>
              <p>{resume ? `${projectName(resume.workspaceId)} · ${ENGINE_LABELS[resume.engineType]}` : '选择引擎，按需要绑定本地项目。'}</p>
            </div>
            <button className="surface-button desk-resume-action" type="button"
              onClick={() => void (resume ? selectSession(resume.id) : createNewSession())}>
              {resume ? <>打开会话 <ArrowRight size={17} /></> : <><Plus size={17} /> 新建会话</>}
            </button>
          </section>

        <div className="desk-grid">
          <section className="desk-panel desk-projects" aria-labelledby="desk-projects-heading">
            <header className="section-row">
              <h2 id="desk-projects-heading">最近项目</h2>
              <button className="surface-icon" type="button" aria-label="查看所有项目" onClick={() => openPrimaryView('projects')}>
                <ArrowUpRight size={17} />
              </button>
            </header>
            {projects.slice(0, 3).map((workspace) => (
              <button className="desk-project-link" key={workspace.id} type="button" onClick={() => openPrimaryView('projects', workspace.id)}>
                <span className="desk-folder"><FolderSimple size={19} /></span>
                <span><strong>{workspace.name}</strong><small title={workspace.rootPath ?? undefined}>{workspace.rootPath}</small></span>
              </button>
            ))}
            {!projects.length && <p className="desk-empty">还没有本地项目。可以在项目页打开文件夹。</p>}
          </section>

          <section className="desk-panel desk-history" aria-labelledby="desk-history-heading">
            <header className="section-row">
              <h2 id="desk-history-heading">最近会话</h2>
              <button className="surface-text" type="button" onClick={() => openPrimaryView('sessions')}>全部会话 <ArrowRight size={15} /></button>
            </header>
            {recentOthers.map((session) => (
              <button type="button" className="desk-history-link" key={session.id} onClick={() => void selectSession(session.id)}>
                <ChatsCircle size={18} />
                <span className="desk-history-name">{session.title}</span>
                <span className="desk-history-project">{projectName(session.workspaceId)}</span>
                <ArrowUpRight size={15} />
              </button>
            ))}
            {!recentOthers.length && <p className="desk-empty">新建的会话会出现在这里。</p>}
          </section>

          {(attention.length > 0 || failedJobs.length > 0) && (
            <section className="desk-panel desk-attention" aria-labelledby="desk-attention-heading">
              <header className="section-row"><h2 id="desk-attention-heading">待处理</h2></header>
              {attention.map((session) => (
                <button type="button" className="desk-issue" key={session.id} onClick={() => void selectSession(session.id)}>
                  {approvals[session.id] ? <CircleNotch size={18} /> : <WarningCircle size={18} />}
                  <span><strong>{session.title}</strong><small>{approvals[session.id] ? '等待批准' : session.status === 'aborted' ? '运行已停止' : '运行遇到错误'}</small></span>
                </button>
              ))}
              {failedJobs.map((task) => (
                <button type="button" className="desk-issue" key={task.id} onClick={() => setSettingsOpen(true, 'tasks')}>
                  <WarningCircle size={18} /><span><strong>{task.name}</strong><small>定时任务失败</small></span>
                </button>
              ))}
            </section>
          )}
        </div>
      </div>
    </main>
  )
}
