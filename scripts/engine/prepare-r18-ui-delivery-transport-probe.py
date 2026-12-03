"""Reuse recorded bundles, add bounded paired diagnostic traffic only."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
def read(p): return json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p): return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def write(p,v): p.write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
def replace(code,a,b):
    assert code.count(a)==1,a
    return code.replace(a,b)

prior=ROOT/'artifacts/engine-functional/r18-post-port-studio-phases/prepared-Wp8pyx'
policy_path=ROOT/'docs/testing/R18-UI-DELIVERY-TRANSPORT-PROBE-v1.json'
policy=read(policy_path)
assert read(prior/'renderer-review.json')['status']=='VERIFIED_DIAGNOSTIC_ONLY'
profile=read(prior/'profile.json')
delivery=read(profile['preparedDelivery']['path'])
bindings={**delivery['sources'],**delivery['copied'],**delivery['hashes']}
for p,h in bindings.items(): assert sha(p)==h,p
base=ROOT/'artifacts/engine-functional/r18-ui-delivery-transport-probe';base.mkdir(exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='prepared-',dir=base))
preload=out/'probe.cjs'
preload.write_text(r'''
const {contextBridge,ipcRenderer}=require('electron');
let callback;
contextBridge.executeInMainWorld({func:register=>{
 register(value=>{if(!value||typeof value.key!=='string'||value.value.version!=='native-ui-publication/2')throw Error('PROBE_PAYLOAD');});
 window.addEventListener('message',event=>{
  if(event.source!==window||event.data?.version!=='r18-ui-probe/1')return;
  if(event.ports.length!==1)throw Error('PROBE_PORT');
  const port=event.ports[0];port.onmessage=({data})=>{
   if(!data||typeof data.key!=='string'||data.value.version!=='native-ui-publication/2')throw Error('PROBE_PAYLOAD');
   port.postMessage({kind:'ack',key:data.key});
  };port.start();port.postMessage({kind:'ready'});
  window.addEventListener('pagehide',()=>port.close(),{once:true});
 });
},args:[receive=>{callback=receive;}]});
ipcRenderer.on('r18:ui-probe-port',(event)=>window.postMessage({version:'r18-ui-probe/1'},'*',event.ports));
ipcRenderer.on('r18:ui-probe-ipc',(_event,value)=>{
 callback(value);void ipcRenderer.invoke('r18:ui-probe-ack',value.key);
});
''',encoding='utf8')
instrument=r'''
import {session,ipcMain,MessageChannelMain} from 'electron';
const probeRows=[],probeErrors=[],probeOwners=[];let probeCounter=0,probePort,probeSender,probeReady=false;
const probePending=new Map();
function probeAck(kind,key){const row=probePending.get(key);if(!row||row[kind+'Ack']!==undefined){probeErrors.push('ACK:'+kind+':'+key);return;}row[kind+'Ack']=performance.now();if(row.ipcAck!==undefined&&row.portAck!==undefined)probePending.delete(key);}
ipcMain.handle('r18:ui-probe-ack',(event,key)=>{if(event.sender!==probeSender||event.senderFrame!==event.sender.mainFrame)throw Error('PROBE_SENDER');probeAck('ipc',key);return null;});
app.whenReady().then(()=>session.defaultSession.registerPreloadScript({type:'frame',filePath:PRELOAD}));
app.on('browser-window-created',(_event,win)=>{
 const wc=win.webContents,send=wc.send.bind(wc);
 const close=()=>{if(probeSender===wc){probeReady=false;probePort?.close();probePort=undefined;} };
 wc.on('destroyed',close);wc.on('render-process-gone',close);
 wc.once('did-finish-load',()=>{
  if(probeSender)return;probeSender=wc;
  const {port1,port2}=new MessageChannelMain();probePort=port1;
  const owner={created:true,closed:false};probeOwners.push(owner);port1.on('close',()=>{owner.closed=true;probeReady=false;});
  port1.on('message',({data})=>{if(data.kind==='ready'){probeReady=true;return;}if(data.kind!=='ack')throw Error('PROBE_MESSAGE');probeAck('port',data.key);});port1.start();wc.postMessage('r18:ui-probe-port',null,[port2]);
 });
 wc.send=(channel,...args)=>{
  const value=args[0]?.value;
  if(channel==='studio:workspace:native-ui-state'&&value?.version==='native-ui-publication/2'&&!value.reset&&probeReady&&probeCounter<512){
   const index=probeCounter++,key=value.token+':'+value.sequence,row={index,key,token:value.token,sequence:value.sequence,order:index%2===0?'ipc-first':'port-first'};
   probeRows.push(row);probePending.set(key,row);const payload={key,value};
   const ipc=()=>{row.ipcSent=performance.now();send('r18:ui-probe-ipc',payload);};
   const port=()=>{row.portSent=performance.now();probePort.postMessage(payload);};
   if(index%2===0){ipc();port();}else{port();ipc();}
  }
  return send(channel,...args);
 };
});
app.on('before-quit',()=>{probeReady=false;probePort?.close();});
app.on('will-quit',()=>writeFileSync(PROBE_OUTPUT,JSON.stringify({identity:'r18-ui-delivery-transport-probe/1',rows:probeRows,errors:probeErrors,pending:[...probePending.keys()],owners:probeOwners,qualification:'NOT_RUN'})));
'''.replace('PRELOAD',json.dumps(str(preload))).replace('PROBE_OUTPUT',json.dumps(str(out/'probe.json')))
wrapper=(prior/'main.mjs').read_text(encoding='utf8')
wrapper=replace(wrapper,"app.on('browser-window-created'",instrument+"\napp.on('browser-window-created'")
wrapper=replace(wrapper,json.dumps(str(prior/'phases.json')),json.dumps(str(out/'phases.json')))
(out/'main.mjs').write_text(wrapper,encoding='utf8')
actor=(prior/'actor.mjs').read_text(encoding='utf8')
actor=replace(actor,"'r18-post-port-studio-phase-diagnostic/1'","'r18-ui-delivery-transport-probe/1'")
actor=replace(actor,"resolve('artifacts/engine-functional/r18-post-port-studio-phases')","resolve('artifacts/engine-functional/r18-ui-delivery-transport-probe')")
actor=replace(actor,json.dumps(str(prior/'main.mjs')),json.dumps(str(out/'main.mjs')))
actor=replace(actor,"const inputs=new Set([process.argv[1],profilePath,entry,processProbe,process.execPath,",'const inputs=new Set(['+json.dumps(str(preload))+','+json.dumps(str(policy_path))+',process.argv[1],profilePath,entry,processProbe,process.execPath,')
(out/'actor.mjs').write_text(actor,encoding='utf8')
profile['identity']=policy['identity'];profile['transportProbe']={'path':str(policy_path),'sha256':sha(policy_path)}
write(out/'profile.json',profile)
for p in [Path(__file__).resolve(),policy_path,prior/'main.mjs',prior/'actor.mjs',prior/'renderer-review.json',*out.iterdir()]:bindings[str(p)]=sha(p)
write(out/'prepared.json',dict(identity=policy['identity'],status='PREPARED_NOT_EXECUTED',bindings=bindings,actor=str(out/'actor.mjs'),profile=str(out/'profile.json'),sourceApplicability=policy['candidate'],scope=policy['limits'],qualification='NOT_RUN',formalAdmission=False))
print(json.dumps(dict(prepared=str(out/'prepared.json'),actor=str(out/'actor.mjs'),profile=str(out/'profile.json'))),flush=True)
