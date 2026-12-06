import { dialog, ipcMain } from 'electron';
import crypto from 'node:crypto';
import { IPC_CHANNELS } from '../../../shared/ipc-channels';
import type { IpcContext } from '../context';
export function registerDevelopmentHandlers(context: IpcContext): void {
    ipcMain.handle(IPC_CHANNELS.WORKFLOW_INSPECT,(_,sid:string)=>{if(!context.workflowService)throw new Error('工作流服务未初始化');return context.workflowService.inspect(sid)})
    ipcMain.handle(IPC_CHANNELS.WORKFLOW_RECOVERY,async(_,sid:string,reset?:boolean)=>{if(!context.workflowService)throw new Error('工作流服务未初始化');if(reset){const status=context.store.getSession(sid)?.status;if(status&&['streaming','executing_tools','awaiting_approval'].includes(status))throw new Error('请先停止当前执行');await context.workflowService.resetBudget(sid)}return context.workflowService.recovery(sid)})
    ipcMain.handle(IPC_CHANNELS.DEVELOPMENT_WATCH,async(_,sid:string)=>(await context.developmentService?.list(sid)??[]).map(job=>({id:job.id,active:job.status==='generating'||job.checks.some(check=>check.exitCode===null),version:JSON.stringify([job.status,job.tasks.map(t=>t.status),job.patches.length,job.conflicts.length,job.checks.map(c=>[c.at,c.exitCode])])})));
    const service = () => { if (!context.developmentService)
        throw new Error('开发服务未初始化'); return context.developmentService; };
    ipcMain.handle(IPC_CHANNELS.DEVELOPMENT_ROLLBACK, (_, sid: string, id: string) => service().rollback(sid, id));
    ipcMain.handle(IPC_CHANNELS.DEVELOPMENT_REMOVE, (_, sid: string, id: string) => service().remove(sid, id));
    ipcMain.handle(IPC_CHANNELS.DEVELOPMENT_LIST, (_, sid: string) => service().list(sid));
    ipcMain.handle(IPC_CHANNELS.DEVELOPMENT_CREATE, (_, sid: string, tasks: string[], files: string[]) => service().create(sid, tasks, files, {
        sessionId: sid, turnId: 'development', toolCallId: crypto.randomUUID(), workspaceRoot: context.store.getWorkspace(context.store.getSession(sid)?.workspaceId ?? '')?.rootPath ?? null,
        signal: new AbortController().signal, emitOutput: () => { }, emitWebPreview: () => { }
    }));
    ipcMain.handle(IPC_CHANNELS.DEVELOPMENT_CANCEL, async (_, sid: string, id: string) => {
        if (!(await service().list(sid)).some(j => j.id === id))
            throw new Error('任务不存在');
        service().cancel(id);
    });
    ipcMain.handle(IPC_CHANNELS.DEVELOPMENT_VERIFY, (_, sid: string, command: string, id?: string, index?: number) => service().verify(sid, command, id, index));
    ipcMain.handle(IPC_CHANNELS.DEVELOPMENT_APPLY, async (_, sid: string, id: string) => {
        const job = (await service().list(sid)).find(j => j.id === id);
        if (!job)
            throw new Error('任务不存在');
        const options: Electron.MessageBoxOptions = { type: 'question', buttons: ['取消', '应用到工作区'], defaultId: 0, cancelId: 0, message: '确认应用已审阅的候选补丁？', detail: job.patches.map(p => p.path).join('\n') + '\n将保留文件快照，可按轮次回滚。' };
        const win = context.getMainWindow(), answer = win ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options);
        if (answer.response !== 1)
            return false;
        await service().apply(sid, id);
        return true;
    });
    ipcMain.handle(IPC_CHANNELS.DEVELOPMENT_VISUAL, async (_, sid: string, url: string, id: string) => {
        if (!(await service().list(sid)).some(j => j.id === id))
            throw new Error('任务不存在');
        const tool = context.toolRegistry.get('review_local_page');
        if (!tool)
            throw new Error('视觉验收工具不可用');
        return service().visual(sid,id,url,signal=>tool.execute({ url, viewport: 'desktop' }, { sessionId: sid, turnId: id, toolCallId: crypto.randomUUID(), workspaceRoot: null, signal, emitOutput: () => { }, emitWebPreview: () => { } }));
    });
}
