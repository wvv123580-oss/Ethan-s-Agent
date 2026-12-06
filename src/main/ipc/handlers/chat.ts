import { ipcMain } from 'electron'
import { randomUUID } from 'node:crypto'
import { IPC_CHANNELS, type SendMessagePayload } from '../../../shared/ipc-channels'
import type { AcpEngineType, SessionEngineType } from '../../../shared/types/acp'
import type { ApprovalDecision } from '../../../shared/types/agent'
import { compactConversation } from '../../agent/compactor'
import { normalizeToGoogleRpcError } from '../../errors/google-error'
import type { IpcContext } from '../context'
import path from 'node:path'
import { SubmissionJournal,submissionSignature } from '../../agent/submission-journal'

export function registerChatHandlers(context: Pick<IpcContext, 'getMainWindow' | 'store' | 'providerRegistry' | 'agentLoop' | 'acpManager' | 'codexAcpManager' | 'getAcpManager'> & Partial<Pick<IpcContext,'dataDir'>>): void {
  const { getMainWindow, store, providerRegistry, agentLoop, acpManager, codexAcpManager, getAcpManager } = context

  const running = new Set<string>()
  const activeRunIds = new Map<string, string>()
  const journal=context.dataDir?new SubmissionJournal(path.join(context.dataDir,'submissions.json')):null
  const submissions=new Map<string,Promise<{turnId:string}>>()
  const cancelled=new Set<string>()
  ipcMain.handle(IPC_CHANNELS.CHAT_SUBMISSIONS,(_,sid:string)=>journal?.list(sid).filter(r=>r.stage!=='completed'&&r.stage!=='dismissed')??[])
  ipcMain.handle(IPC_CHANNELS.CHAT_DISMISS_SUBMISSION,(_,sid:string,id:string)=>{const record=journal?.get(id);if(!record||record.payload.sessionId!==sid||running.has(sid))throw new Error('批次不存在或仍在执行');journal?.save({...record,stage:'dismissed'})})
  ipcMain.handle(IPC_CHANNELS.CHAT_RECOVER_SUBMISSION,(_,sid:string,id:string)=>{const record=journal?.get(id);if(!record||record.payload.sessionId!==sid||record.stage!=='command_done')throw new Error('只有已确认指令成功且正文未发送的批次可以继续');return {...record.payload,turnId:undefined}})

  const getEngine = (sessionId: string): AcpEngineType | 'third-party-api' => {
    const session = store.getSession(sessionId)
    if (!session) throw new Error('会话不存在')
    return session.engineType ?? 'third-party-api'
  }

  const resolveTurnId = (value?: string): string =>
    typeof value === 'string' && /^[a-f0-9-]{36}$/i.test(value) ? value : randomUUID()

  const startRun = (sessionId: string, engine: SessionEngineType, turnId: string, execute: () => Promise<unknown>): void => {
    if (store.hasRun?.(sessionId, turnId)) return
    if (running.has(sessionId)) throw new Error('这条对话仍在执行，请等待当前操作完成')
    store.recordRun?.(sessionId, turnId, 'running')
    running.add(sessionId)
    activeRunIds.set(sessionId, turnId)
    void (async () => {
      try {
        await execute()
        const status = store.getSession(sessionId)?.status
        store.recordRun?.(sessionId, turnId, status === 'error' ? 'failed' : status === 'aborted' ? 'interrupted' : 'completed')
      } catch (error) {
        store.recordRun?.(sessionId, turnId, 'failed', error instanceof Error ? error.message : String(error))
        emitRunCrash(sessionId, engine, turnId, error)
      } finally {
        running.delete(sessionId)
        activeRunIds.delete(sessionId)
      }
    })()
  }

  const emitRunCrash = (sessionId: string, engineType: SessionEngineType, turnId: string, err: unknown): void => {
    const gErr = normalizeToGoogleRpcError(err, engineType)
    store.setSessionStatus(sessionId, 'error')
    const win = getMainWindow()
    if (win && !win.isDestroyed()) {
      win.webContents.send(IPC_CHANNELS.CHAT_STREAM_EVENT, {
        type: 'error',
        sessionId,
        turnId,
        message: gErr.message,
        googleError: gErr
      })
      win.webContents.send(IPC_CHANNELS.CHAT_STREAM_EVENT, {
        type: 'turn_complete',
        sessionId,
        turnId,
        aborted: false
      })
    }
  }

  ipcMain.handle(IPC_CHANNELS.CHAT_SEND, async (_, payload: SendMessagePayload) => {
    if(typeof payload?.sessionId!=='string'||typeof payload.text!=='string')throw new Error('发送内容无效')
    if(!payload.command&&getEngine(payload.sessionId)!=='third-party-api') {
      const plan=/^\/plan(?:\s+([\s\S]*)|([^\x00-\x7f][\s\S]*))?$/i.exec(payload.text.trim())
      if(plan)payload={...payload,command:'/plan',text:(plan[1]??plan[2]??'').trim()}
    }
    // Argument-taking native commands otherwise drop skill/file blocks in ACP adapters.
    if(!payload.command && getEngine(payload.sessionId)!=='third-party-api' && /^\/[a-zA-Z][\w-]*(?:\s|$)/.test(payload.text) && (payload.attachments?.files.length||payload.attachments?.images.length||payload.attachments?.skills?.length)) {
      payload={...payload,command:payload.text,text:''}
    }
    const { sessionId, text } = payload
    const attachments=payload.attachments||payload.confirmedSkills?.length?{files:payload.attachments?.files??[],images:payload.attachments?.images??[],skills:payload.confirmedSkills??payload.attachments?.skills}:undefined
    const engine = getEngine(sessionId)
    const turnId = resolveTurnId(payload.turnId)
    if(payload.command) {
      if(!/^\/[a-zA-Z][\w-]*(?:\s[\s\S]*)?$/.test(payload.command)||payload.command.length>16000) throw new Error('指令格式无效')
      if(/^\/plan\s+\S/i.test(payload.command))throw new Error('/plan 不接受参数，请将需求放在正文中')
      if(engine==='third-party-api') throw new Error('此引擎不支持 ACP 控制指令')
      const existing=journal?.get(turnId)??journal?.pending(payload)
      if(existing && existing.payload.sessionId!==sessionId) throw new Error('提交 ID 不属于当前会话')
      if(existing?.signature&&existing.signature!==submissionSignature(payload))throw new Error('相同提交 ID 的内容不可改变')
      if(submissions.has(turnId)) return submissions.get(turnId)
      if(existing?.stage==='completed') return {turnId}
      if(existing?.stage==='dismissed')throw new Error('此提交已归档，请创建新提交')
      if(existing?.stage==='uncertain') throw new Error('上次提交结果不明确，请检查历史；不会自动重放指令')
      if(running.has(sessionId)) throw new Error('会话仍在执行')
      const batch=(async()=>{
        running.add(sessionId);activeRunIds.set(sessionId,turnId)
        cancelled.delete(sessionId)
        store.recordRun?.(sessionId,turnId,'running')
        const record={...(existing??{}),id:turnId,payload:structuredClone(payload),stage:existing?.stage??'command_running',at:Date.now()}
        try {
          if(record.stage!=='command_done') {
            journal?.save({...record,stage:'command_running'})
            await getAcpManager(engine).runPrompt({sessionId,turnId:turnId+':command',userText:payload.command!,controlOnly:true})
            if(['error','aborted'].includes(store.getSession(sessionId)?.status??'')) throw new Error('指令未成功，正文和附件尚未发送')
            journal?.save({...record,stage:'command_done'})
          }
          if(cancelled.has(sessionId)||!store.getSession(sessionId))throw new Error('操作已停止，正文尚未发送')
          if(text.trim() || attachments?.files.length || attachments?.images.length || attachments?.skills?.length) {
            journal?.save({...record,stage:'message_running'})
            await getAcpManager(engine).runPrompt({sessionId,turnId,userText:text||'请处理所选附件与技能',commandLabel:payload.command,attachments:{files:attachments?.files??[],images:attachments?.images??[],skills:payload.confirmedSkills??attachments?.skills}})
            if(['error','aborted'].includes(store.getSession(sessionId)?.status??'')) {journal?.save({...record,stage:'uncertain'});throw new Error('正文执行中断，请检查历史后继续，避免重复提交')}
          } else {
            store.appendMessage({id:randomUUID(),sessionId,turnId,role:'user',blocks:[{type:'text',text:payload.command!}],createdAt:Date.now()})
            store.recordRun?.(sessionId,turnId,'completed')
            getMainWindow()?.webContents.send(IPC_CHANNELS.CHAT_STREAM_EVENT,{type:'turn_complete',sessionId,turnId,aborted:false})
          }
          journal?.save({...record,stage:'completed'});if(existing&&existing.id!==turnId)journal?.save({...existing,stage:'completed'});return {turnId}
        } catch(error) {
          store.recordRun?.(sessionId,turnId,'interrupted',String(error))
          if(['command_running','message_running'].includes(journal?.get(turnId)?.stage??'')) journal?.save({...record,stage:'uncertain',error:String(error)})
          throw error
        } finally {running.delete(sessionId);activeRunIds.delete(sessionId);submissions.delete(turnId);cancelled.delete(sessionId)}
      })()
      submissions.set(turnId,batch);return batch
    }
    const params = { sessionId, turnId, userText: text, attachments }
    startRun(sessionId, engine, turnId, () =>
      engine === 'third-party-api' ? agentLoop.runTurn(params) : getAcpManager(engine).runPrompt(params)
    )
    return { turnId }
  })
  ipcMain.handle(
    IPC_CHANNELS.CHAT_RETRY,
    async (_, sessionId: string, assistantMessageId: string, requestedTurnId?: string) => {
      const engine = getEngine(sessionId)
      const turnId = resolveTurnId(requestedTurnId)
      startRun(sessionId, engine, turnId, () => {
        if (engine === 'third-party-api') return agentLoop.retryTurn(sessionId, assistantMessageId, turnId)
        if (assistantMessageId) {
          store.truncateFromMessage(sessionId, assistantMessageId)
        }
        return getAcpManager(engine).runPrompt({ sessionId, turnId, userText: '', skipAppendUserMessage: true })
      })
      return { turnId }
    }
  )
  ipcMain.handle(IPC_CHANNELS.CHAT_ABORT, (_, sessionId: string) => {
    cancelled.add(sessionId)
    const runId = activeRunIds.get(sessionId)
    if (runId) store.recordRun?.(sessionId, runId, 'cancelling')
    agentLoop.abortSession(sessionId)
    acpManager.abortSession(sessionId)
    codexAcpManager?.abortSession(sessionId)
  })
  ipcMain.handle(
    IPC_CHANNELS.CHAT_APPROVE,
    (_, approvalId: string, decision: ApprovalDecision, customPrefix?: string) => {
      if (
        !acpManager.resolveApproval(approvalId, decision) &&
        !(codexAcpManager?.resolveApproval(approvalId, decision) ?? false)
      ) {
        agentLoop.resolveApproval(approvalId, decision, customPrefix)
      }
    }
  )
  ipcMain.handle(IPC_CHANNELS.CHAT_COMPACT, async (_, sessionId: string) => {
    const detail = store.getSession(sessionId)
    if (!detail) throw new Error('会话不存在')
    if (detail.engineType === 'antigravity-acp' || detail.engineType === 'codex-acp') {
      const targetEngine = detail.engineType
      const turnId = resolveTurnId()
      startRun(sessionId, targetEngine, turnId, () =>
        getAcpManager(targetEngine).runPrompt({
          sessionId,
          turnId,
          userText: '/compact'
        })
      )
      return {
        summary:
          targetEngine === 'codex-acp'
            ? '已向 Codex ACP 引擎发送 /compact 压缩指令'
            : '已向 Google 反重力引擎发送 /compact 压缩指令',
        beforeTokens: detail.estimatedTokens,
        afterTokens: detail.estimatedTokens
      }
    }
    if (running.has(sessionId)) throw new Error('请等待当前会话执行完成后再精简上下文')
    running.add(sessionId)
    try {
      let adapter: ReturnType<typeof providerRegistry.getAdapter>['adapter'] | undefined
      try {
        adapter = providerRegistry.getAdapter(detail.providerId).adapter
      } catch {
        adapter = undefined
      }
      const res = await compactConversation({
        sessionId,
        messages: detail.messages,
        adapter,
        modelId: detail.modelId,
        keepRecentTurns: 2,
        manual: true,
        previousCheckpoint: store.getContextCheckpoint(sessionId),
        taskPlan: detail.taskPlan,
        modifiedFiles: detail.changes.filter((change) => !change.undone).map((change) => change.relativePath)
      })
      if (res.checkpoint && store.saveContextCheckpoint(sessionId, res.checkpoint)) {
        store.updateSession(sessionId, { estimatedTokens: res.afterTokens })
      }
      return { summary: res.summary, beforeTokens: res.beforeTokens, afterTokens: res.afterTokens }
    } finally {
      running.delete(sessionId)
    }
  })

}
