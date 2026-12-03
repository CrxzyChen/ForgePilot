"""Specialize the verified private-window driver; preserve its retirement checks."""
import hashlib
import json
import pathlib
import subprocess
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[2]
prepared = pathlib.Path(sys.argv[1]).resolve()
out = pathlib.Path(tempfile.mkdtemp(prefix='matrix-', dir=prepared.parent))
source = ROOT/'scripts/engine/check-r18-studio-continuous-collection.mjs'
code = source.read_text(encoding='utf-8')
edits = []


def replace(before, after):
    global code
    assert code.count(before) == 1, before
    code = code.replace(before, after)
    edits.append({'before': before, 'after': after})


replace("from './evidence.ts'", "from " + json.dumps((ROOT/'scripts/engine/evidence.ts').as_uri()))
replace("const preparedPath=resolve(process.argv[2]),p=readJson(preparedPath);", "const preparedPath=resolve(process.argv[2]),shared=readJson(preparedPath),preset=process.argv[3],mode=process.argv[4];assert(['2d','3d','mixed'].includes(preset));assert(['off','on'].includes(mode));const selected=mode==='on',p={...shared,...shared.projects[preset]};")
replace("join(dirname(preparedPath),'capture-')", "join(dirname(preparedPath),preset+'-'+mode+'-')")
replace("const geometryPath=join(out,'geometry.json')", "const savePath=join(out,'save-complete.json');const geometryPath=join(out,'geometry.json')")
replace("const state={status:'NOT_STARTED',", "const state={preset,mode,status:'NOT_STARTED',")
replace("'studio-continuous-collection','ORDINARY_WORKBENCH_DRAW_LEDGER_COLLECTION_NOT_PRESENTATION_QUALIFICATION',[{id:'actual-workbench-4200-draws-contiguous-ledger-normal-retirement'", "'studio-collector-parity','ACTUAL_WORKBENCH_COLLECTOR_FUNCTIONAL_PARITY_NOT_NUMERIC_OVERHEAD',[{id:preset+'/'+mode")
replace("R18_LEDGER:ledgerPath,R18_GEOMETRY:geometryPath", "R18_LEDGER:ledgerPath,R18_GEOMETRY:geometryPath,R18_COLLECT:selected?'1':'0',R18_SAVE:savePath,R18_SAVE_REQUEST:join(out,'save-request.json')")
replace("stdio:['ignore','pipe','pipe']", "stdio:['pipe','pipe','pipe']")
start = code.index(" assert(await evaluate('window.__r18BeginDraws()'));")
end = code.index(" const picture=await cdp.call", start)
replace(code[start:end], """ if(selected)assert(await evaluate('window.__r18BeginDraws()'));
 state.inputs=[];state.boundaries=[];let current=state.initial;
 for(let first=1;first<144;first+=8){
  const count=Math.min(8,144-first);
  for(let tick=first;tick<first+count;tick++){
   const args={action:'input:neutral',value:tick%5,source:'automation',tick};
   const accepted=await command('runtime.input',args);assert.equal(accepted.tick,tick);state.inputs.push({args,accepted});
  }
  current=await command('runtime.advance_ticks',{sessionId:current.sessionId,generation:current.generation,expectedTick:current.tick,ticks:count});
  assert.equal(current.tick,first+count);assert.equal(current.status,'paused');state.boundaries.push(current.tick);save();
 }
 await wait('Number(document.querySelector(".game-runtime-editor .engine-viewport-webgl")?.dataset.renderTick)===144&&!document.querySelector(".engine-model-resource-status")');
 state.finalState=await command('runtime.read_state');
 assert.equal(!!state.finalState.renderSnapshot.commitObservation,selected);
 if(selected){state.draws=await evaluate('(()=>{window.__r18Draws.stop();return window.__r18Draws.report();})()');assert.equal(state.draws.status,'STOPPED');assert(state.draws.frames.length>0);assert.equal(state.draws.frames.at(-1).tick,144);}
 writeFileSync(join(out,'save-request.json'),JSON.stringify({op:'save'}));
 const saveDeadline=performance.now()+20000;while(!existsSync(savePath)&&performance.now()<saveDeadline)await delay(100);
 assert(existsSync(savePath),'SAVE_INSPECTION_TIMEOUT');state.save=readJson(savePath);artifacts.push(savePath);assert.equal(state.save.status,'PASS',JSON.stringify(state.save));assert.equal(state.save.receipt.tick,144);
 const saveFile=join(p.project,'.aigame/local/player-saves/observer.json');state.fullSave=readJson(saveFile);assert.equal(state.fullSave.dataVersion,3);const frozenSave=join(out,'full-save.json');writeFileSync(frozenSave,JSON.stringify(state.fullSave));artifacts.push(frozenSave);
 const clip=await evaluate('(()=>{const r=document.querySelector(".game-runtime-editor .engine-viewport").getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height,scale:1};})()');state.viewport=clip;
""")
replace("cdp.call('Page.captureScreenshot',{format:'png'})", "cdp.call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false,clip})")
replace("assert.equal(state.ledger.finalCount,1);assert.equal(state.ledger.report.status,'COMPLETE');", "assert.equal(state.ledger.finalCount,selected?1:0);if(selected){assert.equal(state.ledger.report.status,'COMPLETE');assert.equal(state.ledger.report.afterTick,144);assert.equal(state.ledger.report.commits.length,144);}else assert.equal(state.ledger.report,null);")
replace("draws:state.draws.frames.length,commits:state.ledger.report.commits.length", "draws:state.draws?.frames.length??0,commits:state.ledger.report?.commits.length??0")
replace("'docs/testing/R18-STUDIO-CONTINUOUS-COLLECTION-v1.json',p.electron", "'docs/testing/R18-STUDIO-COLLECTOR-PARITY-v1.json','docs/testing/R18-STUDIO-COLLECTOR-PARITY-v2.json',p.electron")
actor = out/'actor.mjs'
actor.write_text(code, encoding='utf-8')
binding = {'source':str(source),'sourceSha256':hashlib.sha256(source.read_bytes()).hexdigest(),
           'actor':str(actor),'actorSha256':hashlib.sha256(actor.read_bytes()).hexdigest(),
           'generator':str(pathlib.Path(__file__).resolve()),'edits':edits}
(out/'generation.json').write_text(json.dumps(binding,indent=2),encoding='utf-8')
rows=[]
for preset in ['2d','3d','mixed']:
    for mode in ['off','on']:
        log=out/(preset+'-'+mode+'.log')
        with log.open('w',encoding='utf-8') as stream:
            result=subprocess.run(['node',str(actor),str(prepared),preset,mode],cwd=ROOT,stdout=stream,stderr=subprocess.STDOUT,timeout=240)
        rows.append({'preset':preset,'mode':mode,'exitCode':result.returncode,'log':str(log)})
        (out/'result.json').write_text(json.dumps({'rows':rows,'qualification':'NOT_RUN','formalAdmission':False},indent=2),encoding='utf-8')
        print(json.dumps(rows[-1]),flush=True)
        assert result.returncode==0, log
print(json.dumps({'matrix':str(out/'result.json')}),flush=True)
