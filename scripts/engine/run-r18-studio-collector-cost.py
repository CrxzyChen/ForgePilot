"""Frozen sequential collector-cost matrix using the ordinary Workbench driver."""
import hashlib
import json
import pathlib
import subprocess
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[2]
prepared = pathlib.Path(sys.argv[1]).resolve()
phase = sys.argv[2]
assert phase in ('preflight', 'matrix')
out = pathlib.Path(tempfile.mkdtemp(prefix=phase+'-', dir=prepared.parent))
source = ROOT/'scripts/engine/check-r18-studio-continuous-collection.mjs'
code = source.read_text(encoding='utf-8')
edits = []


def replace(before, after):
    global code
    assert code.count(before) == 1, before
    code = code.replace(before, after)
    edits.append({'before': before, 'after': after})


replace("from './evidence.ts'", "from " + json.dumps((ROOT/'scripts/engine/evidence.ts').as_uri()))
replace("const preparedPath=resolve(process.argv[2]),p=readJson(preparedPath);", "const preparedPath=resolve(process.argv[2]),shared=readJson(preparedPath),preset=process.argv[3],mode=process.argv[4],phase=process.argv[5],repetition=Number(process.argv[6]);assert(['2d','3d','mixed'].includes(preset));assert(['off','on'].includes(mode));assert(['matrix','preflight'].includes(phase));const selected=mode==='on',targetDraws=phase==='matrix'?4200:120,warmupDraws=phase==='matrix'?600:20,p={...shared,...shared.projects[preset]};")
replace("join(dirname(preparedPath),'capture-')", "join(dirname(preparedPath),phase+'-'+preset+'-'+repetition+'-'+mode+'-')")
replace("const geometryPath=join(out,'geometry.json')", "const advancePath=join(out,'advances.json'),gpuPath=join(out,'gpu.json');const geometryPath=join(out,'geometry.json')")
replace("const state={status:'NOT_STARTED',", "const state={preset,mode,phase,repetition,targetDraws,warmupDraws,status:'NOT_STARTED',")
replace("'studio-continuous-collection','ORDINARY_WORKBENCH_DRAW_LEDGER_COLLECTION_NOT_PRESENTATION_QUALIFICATION',[{id:'actual-workbench-4200-draws-contiguous-ledger-normal-retirement'", "'studio-collector-cost','CONDITIONAL_COLLECTOR_COST_NOT_FULLFRAME_QUALIFICATION',[{id:phase+'/'+preset+'/'+repetition+'/'+mode")
replace("R18_LEDGER:ledgerPath,R18_GEOMETRY:geometryPath", "R18_LEDGER:ledgerPath,R18_GEOMETRY:geometryPath,R18_COLLECT:selected?'1':'0',R18_ADVANCES:advancePath,R18_GPU:gpuPath")
replace(" assert(await evaluate('window.__r18BeginDraws()'));\n await command('runtime.resume',{ticks:1,continuous:true});", " state.initialRead=await command('runtime.read_state');assert.equal(!!state.initialRead.renderSnapshot.commitObservation,selected);state.canvas=await evaluate('window.__r18CanvasIdentity()');\n await command('runtime.resume',{ticks:1,continuous:true});assert(await evaluate(`window.__r18CostStart(${selected},${targetDraws})`));")
replace("'(()=>{const r=window.__r18Draws.report();return{status:r.status,frames:r.frames.length,attempts:r.attempts,failure:r.failure};})()'", "'window.__r18CostStatus()'")
replace("assert(captured,'4200_DRAW_CAPTURE_TIMEOUT')", "assert(captured,'DRAW_CAPTURE_TIMEOUT')")
replace(" state.draws=await evaluate('window.__r18Draws.report()');state.finalPaused=await command('runtime.pause');", " state.common=await evaluate('window.__r18CostReport()');if(selected)state.draws=await evaluate('window.__r18Draws.report()');state.finalPaused=await command('runtime.pause');assert.equal(state.common.rows.length,targetDraws);")
replace("assert.equal(state.ledger.finalCount,1);assert.equal(state.ledger.report.status,'COMPLETE');", "assert.equal(state.ledger.finalCount,selected?1:0);if(selected)assert.equal(state.ledger.report.status,'COMPLETE');else assert.equal(state.ledger.report,null);")
replace(" const ids=join(out,'owned.json');", " state.advances=readJson(advancePath);state.gpu=readJson(gpuPath);artifacts.push(advancePath,gpuPath);assert.equal(state.advances.status,'COMPLETE');assert.equal(state.gpu.status,'MEASURED');\n const ids=join(out,'owned.json');")
replace("draws:state.draws.frames.length,commits:state.ledger.report.commits.length", "draws:state.common.rows.length,commits:state.ledger.report?.commits.length??0")
replace("'docs/testing/R18-STUDIO-CONTINUOUS-COLLECTION-v1.json',p.electron", "'docs/testing/R18-STUDIO-COLLECTOR-COST-v1.json',p.electron")
actor = out/'actor.mjs'
actor.write_text(code, encoding='utf-8')
def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()
binding = {'source': str(source), 'sourceSha256': digest(source), 'actor': str(actor),
           'actorSha256': digest(actor), 'generator': str(pathlib.Path(__file__).resolve()),
           'generatorSha256': digest(pathlib.Path(__file__)), 'edits': edits}
(out/'generation.json').write_text(json.dumps(binding, indent=2), encoding='utf-8')
reference_script = out/'reference.mjs'
reference_script.write_text("import {referenceMachine} from "+json.dumps((ROOT/'scripts/engine/reference-machine.ts').as_uri())+";console.log(JSON.stringify(referenceMachine()));", encoding='utf-8')
def reference():
    return json.loads(subprocess.check_output(['node',str(reference_script)],cwd=ROOT,text=True,encoding='utf-8',timeout=45))
record={'phase':phase,'rows':[],'referenceBefore':reference(),'qualification':'NOT_RUN','formalAdmission':False}
def save():
    (out/'result.json').write_text(json.dumps(record,indent=2),encoding='utf-8')
save()
schedule=[('mixed',0,mode) for mode in ('off','on')] if phase=='preflight' else [(preset,rep,mode) for preset in ('2d','3d','mixed') for rep,order in enumerate((('off','on'),('on','off'),('off','on')),1) for mode in order]
for preset,rep,mode in schedule:
    log=out/(preset+'-'+str(rep)+'-'+mode+'.log')
    with log.open('w',encoding='utf-8') as stream:
        result=subprocess.run(['node',str(actor),str(prepared),preset,mode,phase,str(rep)],cwd=ROOT,stdout=stream,stderr=subprocess.STDOUT,timeout=300)
    record['rows'].append({'preset':preset,'repetition':rep,'mode':mode,'exitCode':result.returncode,'log':str(log)})
    save();print(json.dumps(record['rows'][-1]),flush=True)
    assert result.returncode==0,log
record['referenceAfter']=reference();save()
print(json.dumps({'matrix':str(out/'result.json')}),flush=True)
