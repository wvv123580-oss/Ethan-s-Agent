import { ArrowUpRight, FileText, FolderOpen, FolderSimple, Plus } from '@phosphor-icons/react'
import { useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '../../stores/appStore'
import { ENGINE_LABELS } from './engine-labels'

export function ProjectsView() {
  const {
    workspaces, sessions, focusedId, openPrimaryView, selectSession, createNewSession
  } = useAppStore(useShallow((state) => ({
    workspaces: state.workspaces,
    sessions: state.sessions,
    focusedId: state.focusedProjectId,
    openPrimaryView: state.openPrimaryView,
    selectSession: state.selectSession,
    createNewSession: state.createNewSession
  })))
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState('')
  const projects = workspaces.filter((item) => item.rootPath).sort((a, b) => b.lastOpenedAt - a.lastOpenedAt)
  const selected = projects.find((item) => item.id === focusedId) ?? projects[0]
  const history = sessions.filter((item) => item.workspaceId === selected?.id)
    .sort((a, b) => b.updatedAt - a.updatedAt)

  const addProject = async () => {
    if (opening) return
    setOpening(true)
    setError('')
    try {
      const folder = await window.api.workspace.pickDirectory()
      if (!folder) return
      const name = folder.split(/[\\/]/).filter(Boolean).at(-1) ?? folder
      const project = await window.api.workspace.create(name, folder)
      const refreshed = await window.api.workspace.list()
      const current = useAppStore.getState()
      useAppStore.setState({ workspaces: refreshed })
      if (current.primaryView === 'projects' && !current.settingsOpen) openPrimaryView('projects', project.id)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setOpening(false)
    }
  }

  return (
    <main className="projects-page" aria-labelledby="projects-title">
      <aside className="project-index ea-scroll">
        <header>
          <h1 id="projects-title">项目</h1>
          <button type="button" className="surface-icon" aria-label="添加项目文件夹" title="添加项目文件夹"
            disabled={opening} onClick={() => void addProject()}><Plus size={19} /></button>
        </header>
        {projects.map((project) => (
          <button key={project.id} type="button" className="project-index-row"
            aria-current={project.id === selected?.id ? 'true' : undefined}
            onClick={() => { setError(''); openPrimaryView('projects', project.id) }}>
            <FolderSimple size={19} /><span>{project.name}</span>
          </button>
        ))}
      </aside>

      <section className="project-document ea-scroll" aria-label={selected?.name ?? '项目详情'}>
        {selected?.rootPath ? (
          <div key={selected.id} className="project-content">
            <header className="project-heading">
              <div className="project-glyph"><FolderOpen size={30} weight="duotone" /></div>
              <h2>{selected.name}</h2>
              <code title={selected.rootPath}>{selected.rootPath}</code>
              <div className="project-actions">
                <button className="surface-button surface-primary" type="button"
                  onClick={() => void createNewSession(undefined, selected.id)}><Plus size={17} /> 在此项目中新建会话</button>
                <button className="surface-button" type="button" onClick={() => {
                  void window.api.shell.openPath(selected.rootPath!, { workspaceId: selected.id }).then((result) => {
                    if (!result.ok) setError(result.error ?? '无法打开项目文件夹')
                  }).catch((err: unknown) => setError(String(err)))
                }}>打开文件夹 <ArrowUpRight size={15} /></button>
              </div>
            </header>
            <div className="project-ledger">
              <h3>项目会话</h3>
              {history.map((session) => (
                <button type="button" className="project-session-row" key={session.id} onClick={() => void selectSession(session.id)}>
                  <FileText size={18} /><strong>{session.title}</strong>
                  <span>{ENGINE_LABELS[session.engineType]}</span>
                  <time dateTime={new Date(session.updatedAt).toISOString()}>{new Date(session.updatedAt).toLocaleDateString()}</time>
                </button>
              ))}
              {!history.length && <p>这个项目还没有会话。</p>}
            </div>
          </div>
        ) : (
          <div className="project-content project-empty">
            <div className="project-glyph"><FolderOpen size={36} weight="duotone" /></div>
            <h2>打开一个项目</h2>
            <p>选择本机文件夹，集中查看项目会话和工作目录。</p>
            <button className="surface-button surface-primary" type="button" disabled={opening} onClick={() => void addProject()}>
              <FolderOpen size={17} /> 选择文件夹
            </button>
          </div>
        )}
        {error && <p className="project-error" role="alert">{error}</p>}
      </section>
    </main>
  )
}
