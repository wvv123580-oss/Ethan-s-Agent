// Run against an isolated packaged application started with --remote-debugging-port=19353.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import http from 'node:http'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
const outputDir = path.resolve(process.env.SMOKE_DIR || 'dist/reliability-smoke')
fs.mkdirSync(outputDir, { recursive: true })
if(process.argv.includes('--seed-release')){
  const {DatabaseSync}=await import('node:sqlite')
  const data=path.join(outputDir,'release-profile','ethans-agent-data');fs.mkdirSync(data,{recursive:true})
  const db=new DatabaseSync(path.resolve('dist/motion-smoke/profile/ethans-agent-data/ethans-agent.sqlite'))
  try{assert(db.prepare("SELECT value FROM kv_store WHERE key='app_state'").get());db.prepare('VACUUM INTO ?').run(path.join(data,'ethans-agent.sqlite'))}finally{db.close()}
  console.log('Prepared legacy database fixture');process.exit(0)
}
const targets = await (await fetch('http://127.0.0.1:19353/json/list')).json()
const target = targets.find(t => t.type === 'page' && t.url.includes('/renderer/index.html'))
assert(target, 'Packaged renderer target exists')
const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise(resolve => ws.addEventListener('open', resolve, { once: true }))
let seq = 0
const pending = new Map()
const errors = []
ws.addEventListener('message', ({ data }) => {
  const message = JSON.parse(data)
  if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails)
  if (!message.id) return
  const task = pending.get(message.id)
  if (task) { pending.delete(message.id); message.error ? task.reject(message.error) : task.resolve(message.result) }
})
function call(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++seq
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params }))
  })
}
async function evaluate(expression) {
  const r = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails))
  return r.result.value
}
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
const checks = []
async function check(name, test) { await test(); checks.push(name); console.log('PASS', name) }
async function click(text, selector = 'button') {
  let result = false
  for (let i=0;i<40 && !result;i++) {
    result = await evaluate(`(() => { const b=[...document.querySelectorAll(${JSON.stringify(selector)})].find(b=>b.textContent.trim()===${JSON.stringify(text)}); if(!b || b.disabled) return false; b.click(); return true })()`)
    if(!result) await pause(150)
  }
  assert(result, `Button ${text} exists`)
  await pause(250)
}
async function screenshot(name) {
  const r = await call('Page.captureScreenshot', { format: 'png' })
  fs.writeFileSync(path.join(outputDir, name + '.png'), Buffer.from(r.data, 'base64'))
}
try {
  if(process.argv.includes('--drawer-style')){
    await click('会话','.spatial-nav-pill')
    await evaluate(`(()=>{if(document.querySelector('.workspace-drawer')?.dataset.open!=='true')document.querySelector('button[title^="打开文件、命令与预览器"]').click()})()`)
    await pause(250)
    for(const theme of ['light','dark']){
      await evaluate(`document.documentElement.dataset.theme=${JSON.stringify(theme)}`)
      for(const label of ['文件','命令','预览器']){
        await click(label,'.workspace-drawer [role=tab]')
        const styles=await evaluate(`(()=>{const p=document.querySelector('.workspace-drawer');return {tabs:[...p.querySelectorAll('[role=tab]')].map(e=>getComputedStyle(e).borderRadius),slider:getComputedStyle(p.querySelector('.lg-tab-pill')).boxShadow,background:getComputedStyle(p.querySelector('[role=tablist]')).backgroundColor,panel:getComputedStyle(document.documentElement).getPropertyValue('--work-panel').trim()}})()`)
        assert(styles.tabs.every(r=>r==='4px'));assert.equal(styles.slider,'none')
        assert.equal(styles.background,theme==='dark'?'rgb(29, 33, 39)':'rgb(246, 247, 249)')
        await screenshot('drawer-'+theme+'-'+label)
      }
    }
    console.log('PASS drawer three tabs in both themes: compact radii and no slider shadow');ws.close();process.exit(0)
  }
  if(process.argv.includes('--surfaces')) {
    await click('会话', '.spatial-nav-pill')
    for (const theme of ['light','dark']) {
      await evaluate(`document.documentElement.dataset.theme=${JSON.stringify(theme)}`)
      for (const label of ['反重力额度','Codex 额度','API 额度']) {
        assert(await evaluate(`(() => { const b=[...document.querySelectorAll('button')].find(b=>b.title==='查看当前引擎可用与已用额度' && b.textContent.includes(${JSON.stringify(label)}));if(!b)return false;b.click();return true })()`))
        await pause(250)
        const style=await evaluate(`(() => {const p=document.querySelector('[role="dialog"].lg-popover');if(!p)return null;const s=getComputedStyle(p);return {radius:s.borderRadius,shadow:s.boxShadow,bg:s.backgroundColor,portal:p.parentElement===document.body,circles:[...p.querySelectorAll('.rounded-full')].every(e=>getComputedStyle(e).borderRadius==='9999px'),controls:[...p.querySelectorAll('button')].every(e=>getComputedStyle(e).borderRadius==='4px')}})()`)
        assert(style?.portal);assert.equal(style.radius,'6px');assert(style.shadow.includes('16px'));assert(style.circles);assert(style.controls)
        await screenshot(`surface-${theme}-${label}`)
        await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27})
        await pause(100)
        assert.equal(await evaluate(`document.querySelector('[role="dialog"].lg-popover')===null`),true)
      }
    }
    console.log('PASS three quota portal surfaces in light/dark, control radii, circular indicators and Escape');ws.close();process.exit(0)
  }
  await call('Runtime.enable')
  if(process.argv.includes('--capabilities')){
    const root=path.join(outputDir,'capabilities-'+Date.now());fs.mkdirSync(root,{recursive:true});fs.writeFileSync(path.join(root,'a.js'),'export const answer = 42;\n');fs.writeFileSync(path.join(root,'package.json'),JSON.stringify({type:'module',scripts:{test:'node --check a.js'}}));await promisify(execFile)('git',['init'],{cwd:root,windowsHide:true})
    let step=0;const results=[];let steps=[]
    const server=http.createServer(async(req,res)=>{
      if(req.method==='GET'){res.writeHead(200,{'Content-Type':'text/html'});res.end(`<input id="name"><button id="greet" onclick="document.querySelector('h1').textContent='Hello '+document.querySelector('input').value;document.querySelector('h1').id='done';console.error('fixture-console')">Greet</button><h1>Ready</h1>`);return}
      let raw='';for await(const chunk of req)raw+=chunk;const request=JSON.parse(raw),last=request.messages.at(-1)
      let delta,finish='stop'
      if(Array.isArray(last.content))delta={content:'Screenshot verified: Hello Ada'}
      else {
        if(last.role==='tool')results.push(last.content)
        const task=steps[step++];if(task){delta={tool_calls:[{index:0,id:'cap-'+step,type:'function',function:{name:task[0],arguments:JSON.stringify(task[1])}}]};finish='tool_calls'}else delta={content:'Capabilities fixture completed'}
      }
      res.writeHead(200,{'Content-Type':'text/event-stream'});res.end('data: '+JSON.stringify({choices:[{index:0,delta,finish_reason:finish}],usage:{prompt_tokens:50,completion_tokens:30,total_tokens:80}})+'\n\ndata: [DONE]\n\n')
    });await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
    try {
      const port=server.address().port
      steps=[['task_checkpoint',{goal:'Capabilities fixture',acceptance:['Hello Ada','syntax passes'],steps:['pending browser and syntax checks'],blockers:[]}],['project_lookup',{action:'symbols',query:'answer'}],['browser_interact',{action:'open',url:`http://127.0.0.1:${port}/site`}],['browser_interact',{action:'fill',selector:'#name',text:'Ada'}],['browser_interact',{action:'click',selector:'#greet'}],['browser_interact',{action:'wait',selector:'#done'}],['browser_interact',{action:'inspect'}],['browser_interact',{action:'screenshot',focus:'Check Hello Ada'}],['verify_task',{command:process.platform==='win32'?`& '${process.execPath}' --check a.js`:`'${process.execPath}' --check a.js`}],['browser_interact',{action:'close'}]]
      await evaluate(`window.api.provider.save(${JSON.stringify({id:'capabilities-fixture',name:'Capabilities fixture',protocol:'openai-compatible',baseUrl:`http://127.0.0.1:${port}/v1`,requiresApiKey:false,enabled:true,isBuiltin:false,models:[{id:'fixture',name:'Fixture',contextWindow:64000,enabled:true,capabilities:{vision:true,thinking:false,tools:true,promptCache:false}}]})})`)
      const workspace=await evaluate(`window.api.workspace.create('Capabilities fixture',${JSON.stringify(root)})`)
      const session=await evaluate(`window.api.session.create(${JSON.stringify({workspaceId:workspace.id,title:'Capabilities fixture',engineType:'third-party-api',providerId:'capabilities-fixture',modelId:'fixture',permissionMode:'auto'})})`)
      const turnId=crypto.randomUUID();await evaluate(`window.api.chat.send(${JSON.stringify({sessionId:session.id,text:'Run local capability fixture',turnId})})`)
      let inspection;for(let i=0;i<300;i++){inspection=await evaluate(`window.api.session.inspect(${JSON.stringify(session.id)})`);if(inspection.runs[0]?.phase==='completed')break;await pause(150)}
      assert.equal(inspection.runs[0]?.phase,'completed');assert.equal(step,steps.length+1);assert(results.some(r=>r.includes('typescript-symbol')));assert(results.some(r=>r.includes('Hello Ada')&&r.includes('fixture-console')));assert(results.some(r=>r.includes('Screenshot verified')))
      let info=await evaluate(`window.api.workflow.inspect(${JSON.stringify(session.id)})`);assert.equal(info.task.evidence.length,1);assert.equal(info.task.evidence[0].exitCode,0);assert.equal(info.changed,false)
      fs.appendFileSync(path.join(root,'a.js'),'\n// external edit');info=await evaluate(`window.api.workflow.inspect(${JSON.stringify(session.id)})`);assert.equal(info.changed,true);assert((await evaluate(`window.api.workflow.recovery(${JSON.stringify(session.id)})`)).includes('不重放'))
      fs.writeFileSync(path.join(outputDir,'capabilities-report.json'),JSON.stringify({sessionId:session.id,steps:steps.length,symbols:true,browserInteraction:true,consoleErrors:true,visual:true,verification:true,staleEvidence:true,errors},null,2));console.log('PASS task checkpoints, semantic index, browser input/click/wait/console/screenshot, validation and stale evidence')
    }finally{server.close()}
    ws.close();process.exit(0)
  }
  if(process.argv.includes('--development')){
    const root=path.join(outputDir,'repo-'+Date.now());fs.mkdirSync(root,{recursive:true})
    fs.writeFileSync(path.join(root,'a.js'),'const a = 1;\n');fs.writeFileSync(path.join(root,'b.js'),'const b = 1;\n')
    const exec=promisify(execFile)
    for(const args of [['init'],['config','user.email','test@example.invalid'],['config','user.name','Smoke'],['add','.'],['commit','-m','fixture']])await exec('git',args,{cwd:root,windowsHide:true})
    let requests=0
    const server=http.createServer(async(req,res)=>{
      if(req.url==='/site'){res.writeHead(200,{'Content-Type':'text/html'});res.end('<html><body><h1>Local verification fixture</h1></body></html>');return}
      let body='';for await(const chunk of req)body+=chunk
      const request=JSON.parse(body);requests++
      let output='Main response'
      const input=request.messages.at(-1).content
      if(typeof input==='string'&&input.startsWith('{')){
        const task=JSON.parse(input).task
        if(task){const name=task==='fix-a'?'a':'b';output=JSON.stringify({patches:[{path:name+'.js',content:`const ${name} = 2;\n`}]})}
      }else if(Array.isArray(input)) output='Visual fixture reviewed; no overflow found.'
      res.writeHead(200,{'Content-Type':'text/event-stream'})
      res.end('data: '+JSON.stringify({id:'fixture',choices:[{index:0,delta:{content:output},finish_reason:'stop'}],usage:{prompt_tokens:20,completion_tokens:40,total_tokens:60}})+'\n\ndata: [DONE]\n\n')
    })
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
    try{
      const port=server.address().port
      await evaluate(`window.api.provider.save(${JSON.stringify({id:'development-fixture',name:'Development fixture',protocol:'openai-compatible',baseUrl:`http://127.0.0.1:${port}/v1`,requiresApiKey:false,customHeaders:{},enabled:true,isBuiltin:false,models:[{id:'fixture',name:'Fixture',contextWindow:64000,enabled:true,capabilities:{vision:true,thinking:false,tools:false,promptCache:false}}]})})`)
      const workspace=await evaluate(`window.api.workspace.create('Development fixture',${JSON.stringify(root)})`)
      const session=await evaluate(`window.api.session.create({workspaceId:${JSON.stringify(workspace.id)},title:'Development fixture',engineType:'third-party-api',providerId:'development-fixture',modelId:'fixture'})`)
      const turnId=crypto.randomUUID()
      await evaluate(`window.api.chat.send(${JSON.stringify({sessionId:session.id,text:'run hello',turnId})})`)
      await evaluate(`window.api.chat.send(${JSON.stringify({sessionId:session.id,text:'run hello',turnId})})`)
      let inspection
      for(let i=0;i<60;i++){inspection=await evaluate(`window.api.session.inspect(${JSON.stringify(session.id)})`);if(inspection.runs[0]?.phase==='completed')break;await pause(100)}
      assert.equal(inspection.runs[0].phase,'completed');assert.equal(inspection.context.storage,'sqlite-v2');assert(inspection.context.lastRequest.messageCount>0);assert.equal(requests,1)
      assert(inspection.context.lastRequest.recentMessages.some(message=>message.preview.includes('run hello')))
      const job=await evaluate(`window.api.development.create(${JSON.stringify(session.id)},['fix-a','fix-b'],['a.js','b.js'])`)
      assert.equal(job.status,'ready');assert.equal(job.patches.length,2);assert.equal(job.conflicts.length,0);assert.equal(requests,3)
      assert.equal(fs.readFileSync(path.join(root,'a.js'),'utf8'),'const a = 1;\n')
      const command=process.platform==='win32'?`& '${process.execPath}' --check a.js`:`'${process.execPath}' --check a.js`
      const checked=await evaluate(`window.api.development.verify(${JSON.stringify(session.id)},${JSON.stringify(command)},${JSON.stringify(job.id)},0)`)
      assert.equal(checked.checks.at(-1).exitCode,0)
      const visual=await evaluate(`window.api.development.visual(${JSON.stringify(session.id)},'http://127.0.0.1:${port}/site',${JSON.stringify(job.id)})`)
      assert.equal(visual.checks.at(-1).exitCode,0)
      await call('Page.reload');await pause(1200);await click('会话','.spatial-nav-pill')
      assert(await evaluate(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent.startsWith('run hello'));if(!b)return false;b.click();return true})()`));await pause(300)
      await evaluate(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent.startsWith('执行与开发'));b.click()})()`);await pause(300)
      await click('开发验证 / 协作');await pause(300)
      assert(await evaluate(`document.body.innerText.includes('Diff · a.js')`))
      assert(await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='确认应用').disabled`))
      await screenshot('development-workflow')
      await evaluate(`window.api.development.remove(${JSON.stringify(session.id)},${JSON.stringify(job.id)})`)
      fs.writeFileSync(path.join(outputDir,'development-report.json'),JSON.stringify({idempotentRun:true,contextInspection:true,sqliteV2:true,independentWorktrees:2,sourceUnchanged:true,candidateCheck:true,visualReview:true,reviewBeforeApply:true,requests,errors},null,2))
      console.log('PASS execution journal, normalized storage, isolated worktrees, candidate tests, visual review and review gate')
    }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve))}
    ws.close();process.exit(0)
  }
  if(process.argv.includes('--motion')){
    await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]})
    await click('会话','.spatial-nav-pill')
    const pageAnimation=await evaluate(`getComputedStyle(document.querySelector('.work-outlet:not([hidden])')).animationName`)
    assert.equal(pageAnimation,'flat-page-enter')
    const sideDuration=await evaluate(`getComputedStyle(document.querySelector('.conversation-sidebar')).transitionDuration`)
    assert(sideDuration.includes('0.17s'))
    await evaluate(`document.querySelector('[aria-label="会话列表"]').click()`)
    await pause(250)
    const sidebar=await evaluate(`(()=>{const e=document.querySelector('.conversation-sidebar');return {hidden:e.getAttribute('aria-hidden'),width:e.getBoundingClientRect().width,pointer:getComputedStyle(e).pointerEvents}})()`)
    assert.equal(sidebar.hidden,'true');assert.equal(sidebar.width,0);assert.equal(sidebar.pointer,'none')
    await evaluate(`document.querySelector('[aria-label="会话列表"]').click()`)
    await click('工作区')
    await pause(300)
    const drawerDuration=await evaluate(`getComputedStyle(document.querySelector('.workspace-drawer')).transitionDuration`)
    assert(drawerDuration.includes('0.17s'))
    await call('Emulation.setDeviceMetricsOverride',{width:960,height:680,deviceScaleFactor:1,mobile:false})
    const overlay=await evaluate(`(()=>{const e=document.querySelector('.workspace-drawer');const s=getComputedStyle(e);return {position:s.position,transition:s.transitionProperty}})()`)
    assert.equal(overlay.position,'absolute');assert(overlay.transition.includes('transform'))
    const resizeDuration=await evaluate(`(()=>{const e=document.querySelector('.workspace-drawer');e.dataset.resizing='true';const duration=getComputedStyle(e).transitionDuration;delete e.dataset.resizing;return duration})()`)
    assert.equal(resizeDuration,'0s')
    await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]})
    const reduced=await evaluate(`({page:getComputedStyle(document.querySelector('.work-outlet:not([hidden])')).animationName,side:getComputedStyle(document.querySelector('.conversation-sidebar')).transitionDuration,drawer:getComputedStyle(document.querySelector('.workspace-drawer')).transitionDuration})`)
    assert.equal(reduced.page,'none');assert.equal(reduced.side,'0s');assert.equal(reduced.drawer,'0s')
    await call('Emulation.setEmulatedMedia',{features:[]});await call('Emulation.clearDeviceMetricsOverride')
    fs.writeFileSync(path.join(outputDir,'motion-report.json'),JSON.stringify({pageAnimation,sideDuration,drawerDuration,overlay,resizeDuration,reduced},null,2))
    console.log('PASS page, panel, compact overlay, and reduced-motion behavior');ws.close();process.exit(0)
  }
  if(process.argv.includes('--responsive')){
    await call('Emulation.setDeviceMetricsOverride',{width:960,height:680,deviceScaleFactor:1,mobile:false})
    for(const label of ['工作台','项目','会话','设置']){
      await click(label,'.spatial-nav-pill')
      assert(await evaluate('document.body.scrollWidth <= window.innerWidth'))
      if(label==='会话'){
        const box=await evaluate(`(()=>{const b=document.querySelector('[aria-label="发送消息"]');const r=b.getBoundingClientRect();return {bottom:r.bottom,right:r.right,width:r.width}})()`)
        assert(box.width>0 && box.right<=960 && box.bottom<=680)
      }
      await screenshot('compact-'+label)
    }
    await call('Emulation.clearDeviceMetricsOverride')
    fs.writeFileSync(path.join(outputDir,'responsive-report.json'),JSON.stringify({width:960,height:680,pages:4,inputVisible:true}))
    console.log('PASS 960x680 navigation and composer bounds');ws.close();process.exit(0)
  }
  if (process.argv.includes('--slash')) {
    const logPath=path.join(outputDir,'strict-acp.jsonl')
    const mockPath=path.join(outputDir,'strict-acp.cjs')
    fs.writeFileSync(logPath,'')
    fs.writeFileSync(mockPath, `const fs=require('node:fs');const rl=require('node:readline').createInterface({input:process.stdin});let n=0;const send=m=>process.stdout.write(JSON.stringify(m)+'\\n');rl.on('line',line=>{const m=JSON.parse(line);if(!m.id)return;if(m.method==='initialize')send({jsonrpc:'2.0',id:m.id,result:{protocolVersion:1,agentInfo:{name:'Strict ACP',version:'1'}}});else if(m.method==='session/new'){const sessionId='strict-'+(++n);send({jsonrpc:'2.0',id:m.id,result:{sessionId}});send({jsonrpc:'2.0',method:'session/update',params:{sessionId,update:{sessionUpdate:'available_commands_update',availableCommands:[{name:'plan',description:'No arguments'},{name:'review',input:{hint:'target'}}]}}})}else if(m.method==='session/prompt'){fs.appendFileSync(${JSON.stringify(logPath)},JSON.stringify(m.params)+'\\n');const text=m.params.prompt.filter(p=>p.type==='text').map(p=>p.text).join('\\n');if(text.startsWith('/plan')&&(text!=='/plan'||m.params.prompt.length!==1)){send({jsonrpc:'2.0',id:m.id,error:{code:-32602,message:'Command "/plan" requires no arguments.'}});return}send({jsonrpc:'2.0',method:'session/update',params:{sessionId:m.params.sessionId,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'Strict command accepted'}}}});send({jsonrpc:'2.0',id:m.id,result:{stopReason:'end_turn'}})}else send({jsonrpc:'2.0',id:m.id,result:{}})});`)
    await evaluate(`window.api.acp.disconnect('antigravity-acp')`)
    await evaluate(`window.api.settings.update({acp:{command:${JSON.stringify(process.execPath)},args:[${JSON.stringify(mockPath)}],forwardMcpServers:false}})`)
    await evaluate(`window.api.acp.connect('ws-general','antigravity-acp')`)
    const cases=[['/plan',''],['/plan 重构扁平 UI','重构扁平 UI'],['/plan我希望重构 UI','我希望重构 UI'],['/plan\n第一行\n第二行','第一行\n第二行'],['菜单正文','菜单正文'],['规划按钮正文','规划按钮正文'],['/review target','']]
    let expectedCount=0
    for(let index=0;index<cases.length;index++){
      const [input,remaining]=cases[index]
      const title='Slash fixture '+Date.now()
      await evaluate(`window.api.session.create({workspaceId:'ws-general',engineType:'antigravity-acp',title:${JSON.stringify(title)}})`)
      await call('Page.reload');await pause(1200);await click('会话','.spatial-nav-pill')
      for(let i=0;i<30;i++){
        if(await evaluate(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent.startsWith(${JSON.stringify(title)}));if(!b)return false;b.click();return true})()`))break
        await pause(100)
      }
      await pause(350)
      await evaluate(`(()=>{const t=document.querySelector('textarea[aria-label="消息内容"]');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(t,${JSON.stringify(input)});t.dispatchEvent(new Event('input',{bubbles:true}))})()`)
      await pause(300)
      if(index===4){
        await evaluate(`document.querySelector('[aria-label="指令与技能"]').click()`)
        let picked=false
        for(let i=0;i<40 && !picked;i++){
          picked=await evaluate(`(()=>{const b=[...document.querySelectorAll('.lg-popover button')].find(b=>b.textContent.includes('/plan'));if(!b)return false;b.click();return true})()`)
          if(!picked)await pause(150)
        }
        assert(picked)
        await pause(200)
      }
      if(index===5) await click('规划')
      else await evaluate(`document.querySelector('[aria-label="发送消息"]').click()`)
      const start=expectedCount;expectedCount+=remaining?2:1
      for(let i=0;i<100 && fs.readFileSync(logPath,'utf8').trim().split('\n').filter(Boolean).length<expectedCount;i++)await pause(100)
      const entries=fs.readFileSync(logPath,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse)
      assert.equal(entries.length,expectedCount)
      assert.deepEqual(entries[start].prompt,[{type:'text',text:index===6?'/review target':'/plan'}])
      for(let i=0;i<30 && (await evaluate(`document.querySelector('textarea[aria-label="消息内容"]').value`))!=='';i++)await pause(100)
      assert.equal(await evaluate(`document.querySelector('textarea[aria-label="消息内容"]').value`),'')
    }
    await pause(400)
    assert(!(await evaluate(`document.body.innerText.includes('requires no arguments')`)))
    await screenshot('slash-command')
    fs.writeFileSync(path.join(outputDir,'slash-report.json'),JSON.stringify({cases:cases.length,strictTransport:true,batchBodySent:true,errors},null,2))
    console.log('PASS strict ACP /plan transport and automatic batch body',cases.length)
    ws.close();process.exit(0)
  }
  if (process.argv.includes('--postflight')) {
    const hits = await evaluate(`window.api.session.search('Completed fixture',10)`)
    assert(hits.length > 0)
    if (!(await evaluate(`!!document.querySelector('[aria-label="全局命令面板"]')`))) await evaluate(`document.querySelector('.spatial-cmd-pill').click()`)
    for(let i=0;i<40 && !(await evaluate(`!!document.querySelector('[aria-label="全局命令面板"] input')`));i++)await pause(150)
    assert(await evaluate(`(()=>{const i=document.querySelector('[aria-label="全局命令面板"] input');if(!i)return false;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'Completed fixture');i.dispatchEvent(new Event('input',{bubbles:true}));return true})()`))
    for(let i=0;i<40 && !(await evaluate(`document.querySelector('[aria-label="全局命令面板"]').textContent.includes('Completed fixture')`));i++)await pause(150)
    assert(await evaluate(`document.querySelector('[aria-label="全局命令面板"]').textContent.includes('Completed fixture')`))
    await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27})
    await pause(200)
    const workspace = await evaluate(`window.api.workspace.list().then(a=>a.find(w=>w.name==='Reliability fixture'))`)
    await evaluate(`window.__shutdownOutput='';window.__shutdownOff=window.api.workspace.onCommandOutput(e=>{if(e.runId==='quit-fixture'&&e.chunk)window.__shutdownOutput+=e.chunk});window.__quitCommand=window.api.workspace.execCommand(${JSON.stringify(workspace.id)},'Write-Output $PID; Start-Sleep -Seconds 30','quit-fixture');true`)
    for(let i=0;i<30 && !(await evaluate('window.__shutdownOutput.trim()'));i++)await pause(100)
    const childPid=Number((await evaluate('window.__shutdownOutput')).trim())
    assert(childPid>0)
    fs.writeFileSync(path.join(outputDir,'shutdown-child-pid.txt'),String(childPid))
    await evaluate(`window.api.settings.update({minimizeToTray:false})`)
    await evaluate(`setTimeout(()=>window.api.window.close(),100);true`)
    fs.writeFileSync(path.join(outputDir,'postflight.json'),JSON.stringify({search:true,commandPalette:true,gracefulQuitRequested:true,childPid},null,2))
    ws.close(); process.exit(0)
  }
  if (process.argv.includes('--inspect')) {
    console.log(await evaluate(`JSON.stringify({text:document.body.innerText,buttons:[...document.querySelectorAll('button')].map(b=>({text:b.textContent,aria:b.getAttribute('aria-label'),title:b.title})),drawer:document.querySelector('.workspace-drawer')?.outerHTML.slice(0,600)})`))
    ws.close(); process.exit(0)
  }
  await check('All four main views render', async () => {
    for (const label of ['工作台', '项目', '会话', '设置']) {
      await click(label, '.spatial-nav-pill')
      assert(await evaluate('document.body.innerText.length > 30'))
      await screenshot(label)
    }
  })
  await check('All fourteen settings sections render', async () => {
    for (const label of ['ACP 引擎', '自定义模型 API', '助手角色', '定时任务', '记忆', '技能', '语音输入', '终端', '扩展工具', '联网搜索', '安全与权限', '用量统计', '偏好设置', '系统诊断']) {
      await click(label, '.preferences-link')
      assert(await evaluate("document.querySelector('.preferences-sheet').textContent.trim().length > 20"), label)
    }
  })
  await check('Theme selection, Escape, and Tab close the dropdown', async () => {
    await click('偏好设置', '.preferences-link')
    assert(await evaluate(`(() => {const b=[...document.querySelectorAll('[role=combobox]')].find(b=>b.textContent.includes('浅色'));if(!b)return false;b.click();return true})()`))
    await pause(150)
    await click('深色模式', '[role=option]')
    await pause(250)
    assert.equal(await evaluate('document.documentElement.dataset.theme'), 'dark')
    await screenshot('dark-preferences')
    await evaluate(`document.querySelector('[role=combobox]').click()`)
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
    assert.equal(await evaluate(`document.querySelector('[role=combobox]').getAttribute('aria-expanded')`), 'false')
    await evaluate(`document.querySelector('[role=combobox]').click()`)
    await pause(150)
    await click('浅色（默认）', '[role=option]')
  })
  const fixtureDir = path.join(outputDir, 'workspace')
  fs.mkdirSync(fixtureDir, { recursive: true })
  fs.writeFileSync(path.join(fixtureDir, 'index.html'), '<html><head><link rel="stylesheet" href="style.css"></head><body><h1 id="probe">Preview fixture</h1><script>try{parent.api.settings.get();document.body.dataset.bridge="exposed"}catch{document.body.dataset.bridge="blocked"}</script></body></html>')
  fs.writeFileSync(path.join(fixtureDir, 'style.css'), '#probe { color: rgb(12, 34, 56); }')
  const workspace = await evaluate(`window.api.workspace.create('Reliability fixture', ${JSON.stringify(fixtureDir)})`)
  const session = await evaluate(`window.api.session.create({workspaceId:${JSON.stringify(workspace.id)},title:'Reliability fixture',engineType:'third-party-api'})`)
  await call('Page.reload')
  await pause(1200)
  await click('会话', '.spatial-nav-pill')
  console.log('SESSION', session.id)
  const selectResult = await evaluate(`(() => {const b=[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Reliability fixture'));if(!b)return false;b.click();return true})()`)
  assert(selectResult)
  await pause(500)
  await check('Draft survives page switches', async () => {
    assert(await evaluate(`(() => {const t=document.querySelector('textarea[aria-label="消息内容"]');if(!t)return false;Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(t,'draft survives navigation');t.dispatchEvent(new Event('input',{bubbles:true}));return true})()`))
    await click('项目', '.spatial-nav-pill')
    await click('会话', '.spatial-nav-pill')
    assert.equal(await evaluate(`document.querySelector('textarea[aria-label="消息内容"]').value`), 'draft survives navigation')
  })
  await check('Workspace command streams and duplicate IDs are rejected', async () => {
    await evaluate(`window.__commandEvents=[];window.__off=window.api.workspace.onCommandOutput(e=>window.__commandEvents.push(e));window.__command=window.api.workspace.execCommand(${JSON.stringify(workspace.id)},'Write-Output command-ready; Start-Sleep -Seconds 30','smoke-cmd');true`)
    await pause(500)
    const duplicate = await evaluate(`window.api.workspace.execCommand(${JSON.stringify(workspace.id)},'Write-Output duplicate','smoke-cmd')`)
    assert.equal(duplicate.ok, false)
    assert.equal((await evaluate(`window.api.workspace.stopCommand('smoke-cmd')`)).ok, true)
    const result = await evaluate('window.__command')
    assert.equal(result.aborted, true)
    assert(await evaluate('window.__commandEvents.some(e=>e.done && e.aborted)'))
  })
  await check('Drawer opens, local HTML stays isolated, and local styles load', async () => {
    if (!(await evaluate(`document.querySelector('.workspace-drawer')?.dataset.open === 'true'`))) await click('工作区')
    await pause(800)
    await click('文件')
    assert(await evaluate(`(() => {const b=[...document.querySelectorAll('button')].find(b=>b.title==='在预览器打开 index.html');if(!b)return false;b.click();return true})()`))
    await pause(800)
    const frames = await (await fetch('http://127.0.0.1:19353/json/list')).json()
    const frame = frames.find(t=>t.type==='iframe' && t.url.includes('127.0.0.1') && t.url.endsWith('/index.html'))
    assert(frame, 'Sandboxed preview runs in its own frame target')
    const frameWs = new WebSocket(frame.webSocketDebuggerUrl)
    await new Promise(resolve=>frameWs.addEventListener('open',resolve,{once:true}))
    const frameResult = new Promise(resolve=>frameWs.addEventListener('message',e=>resolve(JSON.parse(e.data)),{once:true}))
    frameWs.send(JSON.stringify({id:1,method:'Runtime.evaluate',params:{expression:`({bridge:document.body.dataset.bridge,color:getComputedStyle(document.querySelector('#probe')).color,api:typeof window.api})`,returnByValue:true}}))
    const result = (await frameResult).result.result.value
    frameWs.close()
    assert.equal(result.bridge, 'blocked')
    assert.equal(result.api, 'undefined')
    assert.equal(result.color, 'rgb(12, 34, 56)')
    await screenshot('preview-isolation')
  })
  await check('Long response streams without Markdown parsing and completes to formatted code', async () => {
    let requests=0
    const server=http.createServer(async (req,res)=>{
      for await(const _ of req) { /* consume request */ }
      requests++
      res.writeHead(200,{'Content-Type':'text/event-stream'})
      let index=0
      const timer=setInterval(()=>{
        if(index<60){
          const content=(index===0?'# Stream fixture\n\n```ts\n':'')+Array.from({length:12},(_,n)=>`const value_${index}_${n} = "stream fixture";`).join('\n')+'\n'
          res.write('data: '+JSON.stringify({id:'fixture',object:'chat.completion.chunk',choices:[{index:0,delta:{content},finish_reason:null}]})+'\n\n')
          index++
        }else{
          clearInterval(timer)
          res.end('data: '+JSON.stringify({id:'fixture',choices:[{index:0,delta:{content:'```\n\nCompleted fixture.'},finish_reason:'stop'}],usage:{prompt_tokens:20,completion_tokens:1200,total_tokens:1220}})+'\n\ndata: [DONE]\n\n')
        }
      },45)
      res.on('close',()=>clearInterval(timer))
    })
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
    try{
      const port=server.address().port
      const provider={id:'smoke-provider',name:'Smoke provider',protocol:'openai-compatible',baseUrl:`http://127.0.0.1:${port}/v1`,requiresApiKey:false,customHeaders:{},enabled:true,isBuiltin:false,models:[{id:'smoke',name:'Smoke',contextWindow:128000,enabled:true,capabilities:{vision:false,thinking:false,tools:false,promptCache:false}}]}
      await evaluate(`window.api.provider.save(${JSON.stringify(provider)})`)
      const streamed = await evaluate(`window.api.session.create({workspaceId:${JSON.stringify(workspace.id)},title:'Stream fixture',engineType:'third-party-api',providerId:'smoke-provider',modelId:'smoke'})`)
      await call('Page.reload'); await pause(1200)
      await click('会话','.spatial-nav-pill')
      assert(await evaluate(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent.startsWith('Stream fixture'));if(!b)return false;b.click();return true})()`))
      await pause(300)
      await evaluate(`window.__turnDone=false;window.__streamOff=window.api.chat.onStreamEvent(e=>{if(e.type==='turn_complete')window.__turnDone=true});window.__longTasks=[];window.__observer=new PerformanceObserver(list=>window.__longTasks.push(...list.getEntries().map(e=>e.duration)));window.__observer.observe({type:'longtask',buffered:false});const t=document.querySelector('textarea[aria-label="消息内容"]');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(t,'Render stream fixture');t.dispatchEvent(new Event('input',{bubbles:true}));true`)
      await pause(250)
      await evaluate(`document.querySelector('[aria-label="发送消息"]').click()`)
      for(let i=0;i<60 && !(await evaluate(`!!document.querySelector('.assistant-stream-preview')`));i++)await pause(150)
      assert(await evaluate(`!!document.querySelector('.assistant-stream-preview')`))
      assert.equal(await evaluate(`document.querySelectorAll('.assistant-stream-preview pre').length`),0)
      await click('项目','.spatial-nav-pill'); await click('会话','.spatial-nav-pill')
      for(let i=0;i<60 && !(await evaluate('window.__turnDone'));i++)await pause(150)
      assert(await evaluate('window.__turnDone'))
      await pause(350)
      assert(await evaluate(`!!document.querySelector('.assistant-markdown pre')`))
      const saved=await evaluate(`window.api.session.get(${JSON.stringify(streamed.id)})`)
      assert.equal(saved.status,'idle')
      assert(saved.messages.some(m=>m.role==='assistant' && m.blocks.some(b=>b.type==='text' && b.text.includes('Completed fixture.'))))
      assert.equal(requests,1,'No extra model request for naming')
      console.log('LONG_TASKS',await evaluate('JSON.stringify(window.__longTasks)'))
      await screenshot('completed-stream')
    }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve))}
  })
  assert.equal(errors.length, 0, JSON.stringify(errors))
} finally {
  fs.writeFileSync(path.join(outputDir, 'report.json'), JSON.stringify({ checks, errors }, null, 2))
  ws.close()
}

