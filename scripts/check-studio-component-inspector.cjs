const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {readFileSync, writeFileSync} = require('node:fs');
const {join, resolve} = require('node:path');
const {pathToFileURL} = require('node:url');
const {app} = require('electron');

// Exercise the real Workbench on an isolated project containing the three review components.
const [bundle, project, session, phase, output] = process.argv.slice(2);
assert(['before', 'save', 'reopen'].includes(phase));
process.env.AIGAME_STUDIO_BUILD_OUTPUT = bundle;
process.env.AIGAME_STUDIO_ROOT = resolve('.');
process.env.AIGAME_STUDIO_USER_DATA = join(session, 'profile');
process.env.AIGAME_STUDIO_UI2_GATE_PROJECT = project;
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(session, 'service');
const scene = JSON.parse(readFileSync(join(project,'project.aigame.json'))).entry.scene;
const components = () => JSON.parse(readFileSync(join(project, scene))).objects[0].components;
const component = type => components().find(c => c.type === type);
const counter = 'example:counter', catalog = 'example:catalog-entry', category = 'example:classification';
const ids = Object.fromEntries([counter,catalog,category].map(type=>[type,component(type).id]));
const report = {phase, project, scene, pid:process.pid, ids, edits:[], retries:[]};
const sceneHash=()=>createHash('sha256').update(readFileSync(join(project,scene))).digest('hex');
const sleep = ms => new Promise(done=>setTimeout(done,ms));
async function wait(check,label) {
  const end = Date.now()+20000;
  while (!await check()) {
    if(Date.now()>end) throw Error(label);
    await sleep(65);
  }
}
const finish = error => {
  if(error) report.error=String(error.stack??error);
  writeFileSync(output, JSON.stringify(report,null,2)+'\n');
  app.exit(error?1:0);
};
setTimeout(()=>finish(Error('Electron test deadline')),80000).unref();
app.on('browser-window-created',(_,win)=>{
  win.webContents.once('did-finish-load',async()=>{
    try {
      const js = code=>win.webContents.executeJavaScript(code);
      const query = sel=>'document.querySelector('+JSON.stringify(sel)+')';
      const click = async selector=>{
        await wait(()=>js('Boolean('+query(selector)+')'),selector);
        await js(query(selector)+'.click()');
      };
      const field = (id,name)=>`.generic-component[data-inspector-component="${id}"] [data-component-field="${name}"] input[aria-label="${name}"]`;
      async function input(id,name,value) {
        const node=query(field(id,name));
        await wait(()=>js(node+' && !'+node+'.disabled'),name);
        await js('(()=>{const e='+node+';e.focus();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(e,'+JSON.stringify(String(value))+');e.dispatchEvent(new Event("input",{bubbles:true}))})()');
        await wait(()=>js(node+'?.value === '+JSON.stringify(String(value))), 'entered '+name);
        const submit='input.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true}));';
        if(phase==='before'){
          await js('(()=>{const input='+node+';'+submit+'})()');
          return;
        }
        // A changed input can already display its local draft while the previous
        // workspace command is refreshing the scene. Observe this field's own
        // pending cycle so the next command uses the refreshed component data.
        await js(`new Promise((done,fail)=>{
          const input=${node}, field=input.closest('[data-component-field]');
          let started=false;
          const observer=new MutationObserver(records=>{
            started ||= field.getAttribute('aria-busy')==='true' ||
              records.some(change=>change.attributeName==='aria-busy'&&change.oldValue==='true');
            if(!started||field.getAttribute('aria-busy')!=='false')return;
            observer.disconnect();clearTimeout(timer);
            const alert=field.querySelector('[role=alert]')?.textContent;
            if(alert)fail(Error(alert));else done();
          });
          observer.observe(field,{attributes:true,attributeFilter:['aria-busy'],attributeOldValue:true});
          const timer=setTimeout(()=>{observer.disconnect();fail(Error('field did not complete: '+input.getAttribute('aria-label')+' '+field.innerText));},15000);
          ${submit}
        })`);
      }
      await click(`button.document-tab-select[title="${scene}"]`);
      await click('.outline-object-select');
      await wait(()=>js('Boolean('+query(field(ids[counter],'amount'))+')'),'counter');
      if (phase==='before') {
        await input('entry-01','price',9);
        await wait(()=>js('document.body.innerText.includes("组件源数据不可用")'),'original price error');
        const hasRank=await js('Boolean('+query(field(ids[category],'rank'))+')');
        assert.equal(hasRank,false);
        assert.equal(component(catalog).data.price,3);
        report.reproduced=['price rejected','rank field absent'];
      } else {
        const edits=[[catalog,'id','entry-02'],[catalog,'price',9],[category,'type','premium'],[category,'rank',8],[counter,'amount',18]];
        for(const [type,name,value] of edits){
          if(phase==='save'){
            const previous=component(type).data[name];
            assert.notEqual(previous,value,'fresh review fixture '+name);
            const priorHash=sceneHash();
            try {await input(ids[type],name,value);}
            catch(error){
              if(!/EPERM: operation not permitted, rename/u.test(String(error)))throw error;
              assert.equal(sceneHash(),priorHash,'failed rename must preserve the entire scene');
              report.retries.push({id:ids[type],name,value,initialError:String(error),unchangedHash:priorHash});
              await sleep(650);
              await input(ids[type],name,value);
            }
            await wait(()=>component(type).data[name]===value,'save '+name);
            report.edits.push({id:ids[type],name,previous,value,settled:true});
          }
          await wait(()=>js(query(field(ids[type],name))+'?.value === '+JSON.stringify(String(value))),'display '+name);
          assert.equal(component(type).id,ids[type]);
          assert.equal(component(type).data[name],value);
        }
        report.attachedOptions=await js('[...document.querySelectorAll(".add-component option")].map(o=>o.value)');
        assert([catalog,counter,category].every(type=>!report.attachedOptions.includes(type)));
        report.values=components().map(({id,type,data})=>({id,type,data}));
      }
      assert((await js('window.aiGameStudio.projects.close()')).ok);
      report.closed=true;
      finish();
    } catch(error) {finish(error);}
  });
});
import(pathToFileURL(join(bundle,'main/main.js')).href).catch(finish);
