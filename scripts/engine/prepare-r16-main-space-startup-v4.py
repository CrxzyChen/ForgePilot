"""Inspect Node Worker isolation before calling the1MiB setting main-only."""
import hashlib,json,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
before=ROOT/'artifacts/engine-functional/r16-ui-main-allocation-pair/startup-v3-3he8yrvn'
assert json.loads((before/'result.json').read_text(encoding='utf8'))['status']=='PASS_MAIN_CAP_AND_UNCAPPED_RENDERER_OBSERVED'
out=Path(tempfile.mkdtemp(prefix='startup-v4-',dir=before.parent))
text=(before/'probe.mjs').read_text(encoding='utf8')
text=text.replace("import {getHeapSpaceStatistics} from 'node:v8';", "import {getHeapSpaceStatistics} from 'node:v8';\nimport {Worker} from 'node:worker_threads';")
old='result.main=churn();'
new="""result.main=churn();
 const workerCode=\"const{parentPort}=require('node:worker_threads'),{getHeapSpaceStatistics}=require('node:v8');parentPort.postMessage((\"+churn.toString()+\")());\";
 result.workerLimits={maxYoungGenerationSizeMb:8,maxOldGenerationSizeMb:512,stackSizeMb:8};
 result.worker=await new Promise((yes,no)=>{const worker=new Worker(workerCode,{eval:true,execArgv:[],resourceLimits:result.workerLimits});let value;worker.on('message',v=>value=v);worker.on('error',no);worker.on('exit',code=>code===0&&value?yes(value):no(Error('Worker exit '+code)));});"""
assert text.count(old)==1;text=text.replace(old,new)
(out/'probe.mjs').write_bytes(text.encode('utf8'))
runner=(before/'run.mjs').read_text(encoding='utf8')
runner=runner.replace('r16-main-v8-semi-space-startup-preflight/3','r16-main-v8-semi-space-startup-preflight/4')
runner=runner.replace('rendererMaximumNewSpaceBytes:value.renderer?.maximumNewSpaceBytes,','rendererMaximumNewSpaceBytes:value.renderer?.maximumNewSpaceBytes,workerMaximumNewSpaceBytes:value.worker?.maximumNewSpaceBytes,')
runner=runner.replace('const result={status:success?',"const distribution=rows[0].workerMaximumNewSpaceBytes===rows[1].workerMaximumNewSpaceBytes?'WORKER_NURSERY_UNCHANGED_IN_PREFLIGHT':'WORKER_NURSERY_CHANGED_BY_PROCESS_FLAG';const result={distribution,status:success?")
(out/'run.mjs').write_bytes(runner.encode('utf8'))
(out/'method-change.json').write_text(json.dumps(dict(identity='r16-main-nursery-node-worker-distribution-preflight/1',before=str(before/'probe.mjs'),beforeSha256=hashlib.sha256((before/'probe.mjs').read_bytes()).hexdigest(),afterSha256=hashlib.sha256(text.encode('utf8')).hexdigest(),workerLimits=dict(maxYoungGenerationSizeMb=8,maxOldGenerationSizeMb=512,stackSizeMb=8),purpose='Additional Node Worker with same NativeSessionHost resourceLimits. Classify whether process V8 flag changes worker nursery; never infer main-only from renderer-only proof.',productChanged=False,qualification='NOT_RUN'),indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(out=str(out))))
