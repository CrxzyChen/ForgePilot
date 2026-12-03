"""Prepare an isolated common-deadline candidate; never edit product sources."""
import hashlib
import json
from pathlib import Path
import tempfile
from importlib.util import spec_from_file_location,module_from_spec

ROOT=Path(__file__).resolve().parents[2]
CONTRACT=ROOT/'docs/testing/R16-STUDIO-AUDIO-SCHEDULED-COHORT-CANDIDATE.json'
BASE=ROOT/'artifacts/engine-functional/r16-scheduled-audio-cohort'
CONTROL=ROOT/'artifacts/engine-functional/r16-audio-cohort-control/pair-67n96gmo'
OUTPUT=ROOT/'studio/electron/renderer/native-audio-output-v2.ts'
DEVICE=ROOT/'studio/electron/renderer/native-audio-web-device-v2.ts'
spec=spec_from_file_location('original_prepare',ROOT/'scripts/engine/prepare-r16-audio-source-work.py')
prepare=module_from_spec(spec);spec.loader.exec_module(prepare)
def sha(p):
    with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def read(p):return json.loads(Path(p).read_text(encoding='utf8'))
def write(p,v):Path(p).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
def changed(source,edits):
    for e in edits:
        assert source.count(e['original'])==1,e['original']
        source=source.replace(e['original'],e['replacement'])
    return source

def main():
    contract=read(CONTRACT);assert contract['status']=='FROZEN_BEFORE_CANDIDATE_IMPLEMENTATION'
    assert contract['method']['leadSeconds']==0.02
    for p,h in contract['frozenSources'].items():assert sha(ROOT/p)==h,p
    output_edits=[
        dict(original='    gain: number,\n  ): AudioCursor;',replacement='    gain: number,\n    cohort?: object,\n  ): AudioCursor;'),
        dict(original='    const tick = this.#snapshot!.tick;\n    const wanted',replacement='    const tick = this.#snapshot!.tick;\n    const startCohort = {};\n    const wanted'),
        dict(original='            row.gain,\n          );',replacement='            row.gain,\n            startCohort,\n          );')]
    device_edits=[
        dict(original='      const cursors = new Set<AudioCursor>();',replacement='      let cohortOwner: object | undefined;\n      let cohortWhen = 0;\n      const cursors = new Set<AudioCursor>();'),
        dict(original='        start(_id, pcm, seconds, loop, volume) {',replacement='        start(_id, pcm, seconds, loop, volume, cohort) {'),
        dict(original='          const source = context.createBufferSource(),',replacement='          let when = 0;\n          if (cohort) {\n            if (cohort !== cohortOwner) {\n              cohortOwner = cohort;\n              cohortWhen = context.currentTime + 0.02;\n            }\n            when = cohortWhen;\n          }\n          const source = context.createBufferSource(),'),
        dict(original='            source.start(0, seconds);',replacement="            if (cohort && context.currentTime >= when)\n              throw Error('NATIVE_AUDIO_SOURCE_COHORT_LATE');\n            source.start(when, seconds);")]
    output=changed(OUTPUT.read_text(encoding='utf8'),output_edits)
    device=changed(DEVICE.read_text(encoding='utf8'),device_edits)
    BASE.mkdir(parents=True,exist_ok=True);pair=Path(tempfile.mkdtemp(prefix='candidate-',dir=BASE))
    (pair/'audio-output-candidate.ts').write_text(output,encoding='utf8')
    (pair/'web-device-candidate.ts').write_text(device,encoding='utf8')
    for p,edits,generated in [(OUTPUT,output_edits,pair/'audio-output-candidate.ts'),(DEVICE,device_edits,pair/'web-device-candidate.ts')]:
        recovered=generated.read_text(encoding='utf8')
        for e in reversed(edits):
            assert recovered.count(e['replacement'])==1;recovered=recovered.replace(e['replacement'],e['original'])
        assert recovered==p.read_text(encoding='utf8')
    backend_node,_=prepare.relocate(device,DEVICE)
    (pair/'web-device-node.ts').write_text(backend_node,encoding='utf8')
    groups=[]
    for name in ['off','on']:
        old=CONTROL/name;out=pair/name;out.mkdir();prior=read(old/'method.json')
        for p,h in {**prior['hashes'],**prior['generatedHashes']}.items():assert sha(p)==h,p
        observer=(old/'observer.mjs').read_text(encoding='utf8')
        cohort_observer="\nconst __r16CohortIds=new WeakMap();let __r16NextCohort=0;\nfunction __r16CohortToken(marker){if(!__r16CohortIds.has(marker))__r16CohortIds.set(marker,'source-cohort:'+ ++__r16NextCohort);return __r16CohortIds.get(marker);}\n"
        observer+=cohort_observer
        (out/'observer.mjs').write_text(observer,encoding='utf8')
        instrumented=changed(output,prior['patches'])
        anchor="op: 'source-start', voice: voice.voiceId,"
        assert instrumented.count(anchor)==1
        instrumented=instrumented.replace(anchor,anchor+' cohort: __r16CohortToken(startCohort),')
        (out/'audio-output-original.ts').write_bytes(OUTPUT.read_bytes())
        (out/'audio-output-measured.ts').write_text(instrumented+'\n'+observer,encoding='utf8')
        node,_=prepare.relocate(instrumented+'\n'+observer,OUTPUT)
        (out/'audio-output-node.ts').write_text(node,encoding='utf8')
        test=(old/'output-original-cases.ts').read_text(encoding='utf8')
        test=test.replace(str(old).replace('\\','\\\\'),str(out).replace('\\','\\\\')).replace(old.as_uri(),out.as_uri())
        anchor='    ...Object.keys(deps.metafile!.inputs),';assert test.count(anchor)==1
        test=test.replace(anchor,anchor+'\n'+''.join('    '+json.dumps(str(p))+',\n' for p in [CONTRACT,Path(__file__).resolve(),pair/'candidate-method.json']))
        (out/'output-original-cases.ts').write_text(test,encoding='utf8')
        probe=(old/'probe.mjs').read_text(encoding='utf8')
        (out/'probe.mjs').write_text(probe,encoding='utf8')
        gate=(old/'capture.ts').read_text(encoding='utf8').replace(str(old).replace('\\','\\\\'),str(out).replace('\\','\\\\'))
        gate=gate.replace('r16-studio-audio-cohort-'+name,'r16-studio-scheduled-audio-'+name)
        gate=gate.replace("'studio-audio-cohort-"+name+"-capture'","'studio-scheduled-audio-"+name+"-capture'")
        (out/'capture.ts').write_text(gate,encoding='utf8')
        builder=(ROOT/'scripts/build-electron.mjs').read_text(encoding='utf8');build_edits=[]
        for filename in ['mikktspace-bundle-plugin.mjs','copy-installed-authoring-fixtures.mjs']:
            old_import="'./"+filename+"'";new_import=json.dumps((ROOT/'scripts'/filename).as_uri())
            assert builder.count(old_import)==1;builder=builder.replace(old_import,new_import);build_edits.append(dict(original=old_import,replacement=new_import))
        transforms={OUTPUT.as_posix():instrumented+'\n'+observer,DEVICE.as_posix():device}
        originals={OUTPUT.as_posix():OUTPUT.read_text(encoding='utf8'),DEVICE.as_posix():DEVICE.read_text(encoding='utf8')}
        plugin="{name:'r16-scheduled-audio-candidate',enforce:'pre',transform(code,id){const p=id.replaceAll("+json.dumps('\\')+",'/').split('?')[0];const originals="+json.dumps(originals)+",next="+json.dumps(transforms)+";if(!next[p])return;if(code.replaceAll("+json.dumps('\r\n')+","+json.dumps('\n')+")!==originals[p])throw Error('CANDIDATE_SOURCE_CHANGED');return{code:next[p],map:null};}}"
        anchor='plugins: [mikktspaceBundlePlugin(), ...(options.plugins ?? [])],'
        replacement='plugins: ['+plugin+', mikktspaceBundlePlugin(), ...(options.plugins ?? [])],'
        assert builder.count(anchor)==1;builder=builder.replace(anchor,replacement);build_edits.append(dict(original=anchor,replacement=replacement))
        (out/'build-measured.mjs').write_text(builder,encoding='utf8')
        # Reverse measurement edits first, then the candidate edits, to recover product.
        measured_patches=[]
        for e in prior['patches']:
            e=dict(e)
            if "op: 'source-start', voice: voice.voiceId," in e['replacement']:
                e['replacement']=e['replacement'].replace("op: 'source-start', voice: voice.voiceId,","op: 'source-start', voice: voice.voiceId, cohort: __r16CohortToken(startCohort),")
            measured_patches.append(e)
        method=dict(identity='r16-scheduled-audio-'+name+'/1',status='PREPARED_NOT_EXECUTED',qualification='NOT_RUN',richEnabled=name=='on',
            source=str(OUTPUT),sourceSha256=sha(OUTPUT),observer=str(out/'observer.mjs'),observerSha256=sha(out/'observer.mjs'),
            patches=output_edits+measured_patches,devicePatches=device_edits,buildPatches=build_edits,productChange=False,
            hashes={str(p):sha(p) for p in [CONTRACT,OUTPUT,DEVICE,Path(__file__).resolve(),CONTROL/name/'method.json',ROOT/'scripts/build-electron.mjs']},
            generatedHashes={str(p):sha(p) for p in out.iterdir() if p.is_file()},buildOutput=str(out/'app/dist/electron'),
            controlsBeforeCaptureRequired=True,originalClockZeroWhenAssumption='Retain actual FAIL; never normalize scheduled when to zero')
        write(out/'method.json',method);groups.append(dict(name=name,root=str(out),method=str(out/'method.json')))
    candidate=dict(identity=contract['identity'],status='FROZEN_BEFORE_EXECUTION',qualification='NOT_RUN',productChange=False,
        contract=str(CONTRACT),contractSha256=sha(CONTRACT),outputPatches=output_edits,devicePatches=device_edits,
        productSources={str(p):sha(p) for p in [OUTPUT,DEVICE]},candidateSources={str(p):sha(p) for p in [pair/'audio-output-candidate.ts',pair/'web-device-candidate.ts',pair/'web-device-node.ts']},groups=groups)
    write(pair/'candidate-method.json',candidate)
    write(BASE/'latest-candidate.json',dict(out=str(pair)))
    print(json.dumps(dict(out=str(pair),groups=groups,rootProductChanged=False)))
if __name__=='__main__':main()
