import type { BrowserWindow } from 'electron';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import type { engineMcpLaunch } from './engine-mcp-launch.ts';
import { nativeMcpClient } from '../../scripts/r10/native-mcp-client.ts';

/** Development gate: real file tree, Workbench, preload, main IPC and UI host. */
export async function verifyNativeUiWorkbench(
  window: BrowserWindow,
  output: string,
  nativeMcp?: () => {
    projectRoot: string;
    config: ReturnType<typeof engineMcpLaunch>;
  },
) {
  window.showInactive();
  const result = await window.webContents.executeJavaScript(`(async()=>{
    const delay=()=>new Promise(r=>setTimeout(r,20));
    const assert=(v,m)=>{if(!v)throw Error(m);};
    const wait=async(fn,label)=>{for(let i=0;i<750;i++){if(fn())return;await delay();}throw Error(label);};
    const stages=[];
    try {
      await wait(()=>document.querySelector('.status-bar'),'Workbench missing');
      const api=window.aiGameStudio.workspace;
      const command=async(name,args={})=>{const r=await api.execute(name,args);assert(r.ok,JSON.stringify(r));};
      const open=async(path)=>{
        const row=document.querySelector('.tree-row[title="'+path+'"]');assert(row,'File missing: '+path);row.click();
        await wait(()=>document.querySelector('.document-tab.active')?.textContent.includes(path.split('/').pop()),'Tab missing: '+path);
      };
      const button=()=>document.querySelector('.native-ui-document-toolbar button');
      await open('menu.ui.json');await wait(()=>button(),'UI preview entry missing');
      assert(button().disabled,'Preview enabled before runtime start');stages.push('file-tree-entry');
      await command('runtime.start',{ticks:1,continuous:false});await wait(()=>button()&&!button().disabled,'Runtime publication missing');
      button().click();await wait(()=>document.querySelector('.native-ui-document-toolbar output')?.textContent==='预览已就绪','UI source did not mount');
      assert(document.querySelectorAll('.native-ui-document-surface [data-ui-id]').length===4,'UI nodes missing');
      const source=document.querySelector('.source-editor').getBoundingClientRect();
      const preview=document.querySelector('.native-ui-document-preview').getBoundingClientRect();
      assert(source.top>=preview.bottom-1,'Source editor overlaps preview');
      assert(source.height>0,'Source editor has no height');stages.push('real-workbench-mount');
      await open('project.aigame.json');await wait(()=>!document.querySelector('.native-ui-document-preview'),'Old document view retained');stages.push('switch-document-clears-view');
      await open('menu.ui.json');await wait(()=>button(),'UI return missing');
      assert(button().getAttribute('aria-expanded')==='false','Returning file reopened UI without request');
      button().click();await wait(()=>document.querySelector('.native-ui-document-toolbar output')?.textContent==='预览已就绪','Reopen failed');
      await command('runtime.stop');await wait(()=>button()?.disabled&&!document.querySelector('[data-ui-id]'),'Stopped game retained UI');stages.push('stop-clears-view');
      await command('runtime.start',{ticks:1,continuous:false});await wait(()=>button()&&!button().disabled,'Restart missing');
      assert(button().getAttribute('aria-expanded')==='false','New game auto-opened old UI');
      button().click();await wait(()=>document.querySelector('.native-ui-document-toolbar output')?.textContent==='预览已就绪','New game UI failed');
      stages.push('new-session-opens-ui');
      return {status:'PASS',stages,source:{top:source.top,height:source.height},preview:{bottom:preview.bottom},realWorkbench:true};
    }catch(e){return {status:'FAIL',stages,error:String(e),body:document.body.innerText.slice(-5000)};}
  })()`);
  if (result.status === 'PASS') {
    const point = await window.webContents.executeJavaScript(`(()=>{
      const r=Array.from(document.querySelectorAll('[data-ui-id]')).find(e=>e.dataset.uiId==='menu:start').getBoundingClientRect();
      return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)};
    })()`);
    window.webContents.sendInputEvent({
      type: 'mouseDown',
      ...point,
      button: 'left',
      clickCount: 1,
    });
    window.webContents.sendInputEvent({
      type: 'mouseUp',
      ...point,
      button: 'left',
      clickCount: 1,
    });
    const activated = await window.webContents.executeJavaScript(`(async()=>{
      for(let i=0;i<300;i++){
        if(document.querySelector('.native-ui-document-toolbar output')?.textContent==='已激活：menu:start')return true;
        await new Promise(r=>setTimeout(r,10));
      } return false;
    })()`);
    if (!activated) {
      result.status = 'FAIL';
      result.error = 'Workbench pointer activation failed';
    } else result.stages.push('electron-pointer-activates-semantic-button');
  }
  if (result.status === 'PASS') {
    const mounted = await window.webContents.executeJavaScript(`(async()=>{
      document.querySelector('.titlebar-run button').click();
      for(let i=0;i<500;i++) {
        if(document.querySelector('[data-game-ui="ready"]')) {
          const paused=await window.aiGameStudio.workspace.execute('runtime.pause');
          if(!paused.ok)throw Error(JSON.stringify(paused));
          return true;
        }
        await new Promise(r=>setTimeout(r,20));
      } return false;
    })()`);
    if (!mounted) {
      result.status = 'FAIL';
      result.error = 'Game UI did not auto mount';
    } else {
      await window.webContents.executeJavaScript(
        'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))',
      );
      writeFileSync(
        join(output, 'game-before-input.png'),
        (await window.webContents.capturePage()).toPNG(),
      );
      writeFileSync(
        join(output, 'game-geometry.json'),
        JSON.stringify(
          await window.webContents.executeJavaScript(
            `Array.from(document.querySelectorAll('.native-game-ui, .native-game-ui [data-ui-id]')).map(e=>({id:e.dataset.uiId,rect:e.getBoundingClientRect().toJSON(),clip:getComputedStyle(e).clipPath}))`,
          ),
          null,
          2,
        ),
      );
      const point = await window.webContents.executeJavaScript(`(()=>{
        const r=Array.from(document.querySelectorAll('.native-game-ui [data-ui-id]')).find(e=>e.dataset.uiId==='menu:start').getBoundingClientRect();
        return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)};
      })()`);
      window.webContents.sendInputEvent({
        type: 'mouseDown',
        ...point,
        button: 'left',
        clickCount: 1,
      });
      window.webContents.sendInputEvent({
        type: 'mouseUp',
        ...point,
        button: 'left',
        clickCount: 1,
      });
      const gameplay = await window.webContents.executeJavaScript(`(async()=>{
        const api=window.aiGameStudio.workspace;
        const read=async()=>{const r=await api.execute('runtime.read_trace',{components:[{object:'fixture:actor',component:'instance:position'}]});if(!r.ok)throw Error(JSON.stringify(r));return r.value.data;};
        let trace;
        for(let i=0;i<200;i++){trace=await read();if(trace.pendingInputs)break;await new Promise(r=>setTimeout(r,10));}
        if(trace.pendingInputs!==1)throw Error('Expected exactly one bound input: '+JSON.stringify(trace));
        const x=trace.observation.components[0].component.value.x;
        await api.execute('runtime.step_tick',{});
        trace=await read();if(trace.observation.components[0].component.value.x!==x+1)throw Error('UI did not reach game script');
        await api.execute('runtime.step_tick',{});
        trace=await read();if(trace.observation.components[0].component.value.x!==x+1)throw Error('UI event repeated');
        return {pending:trace.pendingInputs,x:trace.observation.components[0].component.value.x};
      })()`);
      result.gameplay = gameplay;
      result.stages.push('game-view-startup-ui-and-single-script-activation');
      result.publication = await window.webContents
        .executeJavaScript(`(async()=>{
        const api=window.aiGameStudio.workspace;
        const current=await api.execute('runtime.ui.current',{});
        if(!current.ok||!current.value.data?.token)throw Error('Missing live UI token');
        const nodes=Array.from(document.querySelectorAll('.native-game-ui [data-ui-id]'));
        const title=nodes.find(e=>e.dataset.uiId==='menu:title');
        const patched=await api.execute('runtime.ui.patch',{token:current.value.data.token,node:'menu:title',fields:{text:'外部补丁已送达'}});
        if(!patched.ok)throw Error(JSON.stringify(patched));
        for(let i=0;i<200&&title.textContent!=='外部补丁已送达';i++)await new Promise(r=>setTimeout(r,10));
        if(title.textContent!=='外部补丁已送达'||!nodes.every(e=>e.isConnected))throw Error('External patch not delivered in place');
        return {text:title.textContent,nodesPreserved:true};
      })()`);
      result.stages.push('external-state-publication-updates-mounted-game');
    }
  }
  if (result.status === 'PASS' && nativeMcp) {
    const launch=nativeMcp();
    const mcp = nativeMcpClient(
      launch.projectRoot,
      undefined,
      process.execPath,
      launch.config,
    );
    try {
      const local = await window.webContents.executeJavaScript(`(async()=>{
        const read=async name=>{const r=await window.aiGameStudio.workspace.execute(name,{});if(!r.ok)throw Error(JSON.stringify(r));return r.value.data;};
        window.__nativeBridgeNodes=Array.from(document.querySelectorAll('.native-game-ui [data-ui-id]'));
        return {state:await read('runtime.read_state'),ui:await read('runtime.ui.current')};
      })()`);
      const state = await mcp.call<{ sessionId: string }>(
        'runtime.read_state',
        {},
      );
      assert(state.sessionId);
      assert.equal(state.sessionId, local.state.sessionId);
      const ui = await mcp.call<{ token: string }>('runtime.ui.current', {});
      assert(ui.token);
      assert.equal(ui.token, local.ui.token);
      await mcp.call('runtime.ui.patch', {
        token: ui.token,
        node: 'menu:title',
        fields: { text: 'MCP 已连接当前游戏' },
      });
      const visible = await window.webContents.executeJavaScript(`(async()=>{
        const nodes=window.__nativeBridgeNodes;delete window.__nativeBridgeNodes;
        const title=nodes.find(e=>e.dataset.uiId==='menu:title');
        for(let i=0;i<200&&title.textContent!=='MCP 已连接当前游戏';i++)await new Promise(r=>setTimeout(r,10));
        if(title.textContent!=='MCP 已连接当前游戏'||!nodes.every(e=>e.isConnected))throw Error('Product MCP patch not displayed in place');
        return {text:title.textContent,nodesPreserved:true};
      })()`);
      const query = {
        components: [
          { object: 'fixture:actor', component: 'instance:position' },
        ],
      };
      type Trace = {
        pendingInputs: number;
        observation: {
          components: Array<{ component: { value: { x: number } } }>;
        };
      };
      const before = await mcp.call<Trace>('runtime.read_trace', query);
      assert.equal(before.pendingInputs, 0);
      for (const event of [
        { type: 'blur' },
        { type: 'key_down', key: 'tab', shift: false },
        { type: 'key_up', key: 'tab' },
        { type: 'key_down', key: 'enter', shift: false },
        { type: 'key_up', key: 'enter' },
      ])
        await mcp.call('runtime.ui.input', { token: ui.token, event });
      assert.equal(
        (await mcp.call<Trace>('runtime.read_trace', query)).pendingInputs,
        1,
      );
      await mcp.call('runtime.step_tick', {});
      const once = await mcp.call<Trace>('runtime.read_trace', query);
      const x = before.observation.components[0].component.value.x;
      assert.equal(once.observation.components[0].component.value.x, x + 1);
      await mcp.call('runtime.step_tick', {});
      const twice = await mcp.call<Trace>('runtime.read_trace', query);
      assert.equal(twice.observation.components[0].component.value.x, x + 1);
      const localTrace = await window.webContents.executeJavaScript(
        `(async()=>{const r=await window.aiGameStudio.workspace.execute('runtime.read_trace',${JSON.stringify(query)});if(!r.ok)throw Error(JSON.stringify(r));return r.value.data;})()`,
      );
      assert.deepEqual(localTrace.observation, twice.observation);
      result.liveMcp = {
        sessionId: state.sessionId,
        tokenMatched: true,
        visible,
        xBefore: x,
        xAfter: x + 1,
        nativeLauncher: true,
        bundledServer: true,
        realModelTurn: false,
      };
      result.stages.push('product-native-launcher-mcp-shares-displayed-world');
    } catch (error) {
      result.status = 'FAIL';
      result.error = String(error);
    } finally {
      await mcp.close();
      if(result.liveMcp)result.liveMcp.childExited=true;
    }
  }
  await window.webContents.executeJavaScript(
    'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
  );
  writeFileSync(
    join(output, 'workbench.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  result.cleanup=await window.webContents.executeJavaScript(`(async()=>{
    const api=window.aiGameStudio.workspace;
    const stopped=await api.execute('runtime.stop');if(!stopped.ok)throw Error(JSON.stringify(stopped));
    const state=await api.execute('runtime.read_state');if(!state.ok||state.value.data.status!=='stopped')throw Error('Runtime did not stop');
    return {runtimeStopped:true};
  })()`);
  writeFileSync(join(output,'workbench.json'),JSON.stringify(result,null,2));
  assert.equal(result.status, 'PASS', JSON.stringify(result));
}
