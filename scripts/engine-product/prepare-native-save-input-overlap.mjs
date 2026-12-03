import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createNativePlayerPackagePreparer } from '../../studio/workspace/player-build-service.ts';
import { hashFile } from '../engine/evidence.ts';
const out=mkdtempSync(resolve('artifacts/engine-product/N08/native-save-input-')),root=join(out,'project');
const base=JSON.parse(readFileSync('artifacts/engine-product/N08/studio-engine-profile-prepared-yFn6AX/prepared.json','utf8'));
for(const [path,hash]of Object.entries(base.projectHashes)){assert.equal(hashFile(path),hash);const target=join(root,path.slice(base.project.length+1));mkdirSync(dirname(target),{recursive:true});copyFileSync(path,target);}
const read=p=>JSON.parse(readFileSync(join(root,p),'utf8')),put=(p,v)=>writeFileSync(join(root,p),typeof v==='string'?v:JSON.stringify(v));
const manifest=read('scripts/runtime.json'),scene=read(manifest.scene),marker=scene.objects.find(o=>o.id==='static:mesh-496');
assert.equal(scene.objects.length,1198);assert.equal(manifest.version,'game-project/10');
assert.deepEqual(marker.components.find(c=>c.type==='core:transform3d').data.position,{x:1,y:0,z:15});
assert.deepEqual(scene.objects.find(o=>o.id==='render:camera').components.find(c=>c.type==='core:transform3d').data.position,{x:0,y:25,z:40});
marker.components.find(c=>c.type==='render:material').data.color='#e7b85d';
manifest.input_actions['render:marker']='number';manifest.systems.find(s=>s.id==='render:system').writable.push({object:marker.id,component:'instance:material'});
const script=readFileSync(join(root,'scripts/render-animation.ts'),'utf8'),anchor='onFixedUpdate(ctx){';assert.equal(script.split(anchor).length,2);
put('scripts/render-animation.ts',script.replace(anchor,anchor+"\nconst marker=ctx.readInput('render:marker')?'#23a1e7':'#e7b85d';if(ctx.readField('static:mesh-496','instance:material','/color')!==marker)ctx.writeField('static:mesh-496','instance:material','/color',marker);"));
const input=read('input/actions.json');input.actions.push({id:'render:marker',bindings:['KeyD']});put('input/actions.json',input);put(manifest.scene,scene);put('scripts/runtime.json',manifest);
// Same mixed scene and pixel marker, with ordinary SDK writes every 30 Ticks.
manifest.persistence='native-persistence-mailbox/2';put('scripts/runtime.json',manifest);
let combined=readFileSync(join(root,'scripts/combined.ts'),'utf8');
assert.equal(combined.split(anchor).length,2);
combined=combined.replace(anchor,anchor+`
const __previous=(ctx.getState() as {pendingSave?:string|null}|null)?.pendingSave;
const __result=__previous?ctx.takePersistenceResult(__previous):null;
if(__result&&__result.outcome.status!=='saved')throw Error('OVERLAP_SAVE_FAILED');
const __next=__previous&&!__result?__previous:(ctx.tick>=120&&ctx.tick%30===0?ctx.requestSave('overlap'):null);
`);
assert.equal(combined.split('ctx.setState({tick:').length,2);
combined=combined.replace('ctx.setState({tick:','ctx.setState({pendingSave:__next,tick:');put('scripts/combined.ts',combined);
const project=read('project.aigame.json'),binary=resolve('target/release/ai-game-player.exe');
const compiled=createNativePlayerPackagePreparer({imageInspectorExecutable:binary,uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')})(root,{id:project.id,name:project.name,version:'development'},manifest.scene,project.engine.version);
const packagePath=join(root,'input.player.json');put('input.player.json',compiled.payload);
const sin=.5,cos=Math.sqrt(3)/2,dy=-25,dz=15.5-40,viewY=cos*dy-sin*dz,depth=-(sin*dy+cos*dz),cot=Math.sqrt(3);
const configuration=join(out,'configuration.json');writeFileSync(configuration,JSON.stringify({title:project.name,pixelAnchor:[(1+cot/depth/(1280/720))*640,(1-viewY*cot/depth)*360]}));
const method=resolve('scripts/engine/check-controller-input-pixel-window.py'),source=readFileSync(method,'utf8');
const old='        owned(hwnd)\n        assert user.SetWindowPos';let normalized=source.replaceAll('\r\n','\n');assert.equal(normalized.split(old).length,2);
const match="if config['title'] in title.value: matches.append(handle)";assert.equal(normalized.split(match).length,2);
normalized=normalized.replace(match,"if title.value == config['title'] and user.IsWindowVisible(handle): matches.append(handle)");
normalized=normalized.replace('child = None; hwnd = None;', 'user.IsWindowVisible.argtypes=[wintypes.HWND];user.IsWindowVisible.restype=wintypes.BOOL\nchild = None; hwnd = None;');
const ready="        wait(lambda:any(r.get('stage')=='present-submitted' for r in trace()),10)";assert.equal(normalized.split(ready).length,2);
normalized=normalized.replace(ready,ready+"\n        user.GetDpiForWindow.argtypes=[wintypes.HWND];user.GetDpiForWindow.restype=wintypes.UINT\n        assert user.GetDpiForWindow(hwnd)==96, 'DPI_REQUIRED_96'\n        rect=wintypes.RECT();assert user.GetClientRect(hwnd,ctypes.byref(rect));assert (rect.right,rect.bottom)==(1280,720), ('SURFACE_DIMENSIONS',rect.right,rect.bottom)");
const spawnAnchor="child=subprocess.Popen([binary,'--package',package,'--native-window-input-trace'],stdout=stdout,stderr=stderr,cwd=root)";
assert.equal(normalized.split(spawnAnchor).length,2);
normalized=normalized.replace(spawnAnchor,"child=subprocess.Popen([binary,'--package',package,'--save-root',str(root/'saves'),'--native-host-stdio','native-game-host/1','--native-host-owner','preview:save-input-overlap'],stdin=subprocess.PIPE,stdout=stdout,stderr=stderr,cwd=root)");
const closeAnchor='        close=time.perf_counter(); owned(hwnd); assert user.PostMessageW(hwnd,0x10,0,0)';
assert.equal(normalized.split(closeAnchor).length,2);
const hostHelpers=String.raw`
host_sequence=0
def host_replies():
    rows=[json.loads(line) for line in (root/'stdout.txt').read_text(encoding='utf-8').split('\n')[:-1] if line.startswith('{')]
    assert all(r['protocol']=='native-game-host/1' and r['owner']=='preview:save-input-overlap' for r in rows)
    return rows
def host_state():
    global host_sequence
    host_sequence+=1
    child.stdin.write((json.dumps({'protocol':'native-game-host/1','owner':'preview:save-input-overlap','sequence':host_sequence,'operation':{'op':'read-state'}})+'\n').encode());child.stdin.flush()
    return wait(lambda:next((r['state'] for r in host_replies() if r.get('sequence')==host_sequence and r['status']=='STATE'),None),5)
def warm_host():
    state=host_state();assert not state['failed'] and not state['overloaded']
    if state['tick']<720:time.sleep(.1)
    return state['tick']>=720
`;
normalized=normalized.replace("\ntry:\n    with (root/'stdout.txt')",hostHelpers+"\ntry:\n    with (root/'stdout.txt')");
normalized=normalized.replace(ready,"        wait(lambda:bool(host_replies()),10)");
normalized=normalized.replace("        wait(lambda:any(r.get('stage')=='present-submitted' and r.get('tick',0)>=720 for r in trace()),90)","        wait(warm_host,90)");
normalized=normalized.replace(closeAnchor,`        state=host_state();assert not state['failed'] and not state['overloaded']
        report['asyncSave']=state['asyncSave'];assert report['asyncSave']['completedIo']>=20
        assert report['asyncSave']['acceptedInputsDuringIo']>0,'NO_INPUT_DURING_PENDING_SAVE'
        assert (root/'saves/overlap.json').is_file()
`+closeAnchor);
const originalChecks=`    result=json.loads((root/'stdout.txt').read_text(encoding='utf-8'))
    assert result['kind']=='ai-game-player/native-close-probe' and result['ok']
    assert result['close']['status']=='completed' and result['close']['tick']>=720
    construction=result['controllerWindowConstruction']; assert construction['residentOutputsAfterClose']==0
    assert construction['presentation']['cadence']['lastFrameActors']==32
    assert construction['presentation']['outputs']==128`;
assert.equal(normalized.split(originalChecks).length,2);
normalized=normalized.replace(originalChecks,`    replies=[json.loads(line) for line in (root/'stdout.txt').read_text(encoding='utf-8').splitlines() if line.startswith('{')]
    assert all(r['protocol']=='native-game-host/1' and r['owner']=='preview:save-input-overlap' for r in replies)
    assert replies[0]['status']=='READY' and replies[-1]['status']=='CLOSED'
    terminal=replies[-1]['state'];assert terminal['tick']>=720
    assert all(terminal[key] is True for key in ['workerReleased','audioReleased','rendererReleased','windowReleased'])
    report['terminal']=terminal`);
normalized=normalized.replace("report['actualSourceTicks']=result['close']['tick'];", "report['actualSourceTicks']=terminal['tick'];");
normalized=normalized.replace("    assert max(r['tick'] for r in presents)>=720","    assert terminal['tick']>=720");
normalized=normalized.replace("report['actualPresentations']=len(presents)","report['actualPresentations']=None;report['presentationTrace']='NOT_COLLECTED_ORDINARY_HOST'");
normalized=normalized.replace('NORMAL_SOURCE7_PARENT_INPUT_COMPANION_POSTED_KEYD_VERIFIED_COMPOSED_OWN_CLIENT_PIXEL','ORDINARY_HOST_PERIODIC_SAVE_POSTED_KEYD_COMPOSED_OWN_CLIENT_PIXEL');
const collector=join(out,'collect.py');writeFileSync(collector,normalized);
const binding={identity:'native-save-input-companion/1',binary,package:packagePath,configuration,collector,hashes:Object.fromEntries([binary,packagePath,configuration,collector,method,import.meta.filename,'docs/development/contracts/N08-NATIVE-INPUT-COMPANION.json','docs/development/contracts/N08-ASYNC-SAVE-INPUT-OVERLAP.json'].map(p=>[resolve(p),hashFile(p)])),sourceFiles:base.projectHashes,modifiedSourceFiles:['scripts/combined.ts','scripts/runtime.json','scripts/render-animation.ts','input/actions.json',manifest.scene],qualification:'NOT_RUN',mode:'ordinary-host-periodic-save-input',saveEveryTicks:30,observationScope:'acceptedInputsDuringIo counts the pending async operation including completion admission, not exclusively disk syscalls; original normal-input fixture keeps its separate resource construction assertions'};
for(const entry of readdirSync(root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile())){const path=join(entry.parentPath,entry.name);binding.hashes[path]=hashFile(path);}
writeFileSync(join(out,'prepared.json'),JSON.stringify(binding,null,2));console.log(JSON.stringify({prepared:join(out,'prepared.json')}));
