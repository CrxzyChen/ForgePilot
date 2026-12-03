"""Prepare one frozen off/on pair; shared minimal I/O flags on both sides."""
import hashlib
import json
from pathlib import Path
import tempfile
from importlib.util import spec_from_file_location, module_from_spec

ROOT=Path(__file__).resolve().parents[2]
spec=spec_from_file_location('source_prepare',ROOT/'scripts/engine/prepare-r16-audio-source-work.py')
prepare=module_from_spec(spec);spec.loader.exec_module(prepare)
BASE=ROOT/'artifacts/engine-functional/r16-audio-cohort-control'
CONTRACT=ROOT/'docs/testing/R16-STUDIO-AUDIO-COHORT-OBSERVER-CONTROL.json'
PRIOR=ROOT/'artifacts/engine-functional/r16-audio-source-work/prepared-1yb6pr2i'
SOURCE=ROOT/'studio/electron/renderer/native-audio-output-v2.ts'
def sha(p):
    with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def read(p):return json.loads(Path(p).read_text(encoding='utf8'))
def write(p,v):Path(p).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf8')

COMMON="""const __r16RichEnabled = __ENABLED__;
const __r16Io = { pending: 0, events: [], overflow: false, errors: [], elapsedMs: 0 };
function __r16RecordAudio(owner,data) {
  if(['load-begin','load-return','decode-begin','decode-return'].includes(data.op)) {
    const begin=performance.now();
    try {
      __r16Io.pending += data.op.endsWith('begin') ? 1 : -1;
      if(__r16Io.pending<0 && __r16Io.errors.length<8) __r16Io.errors.push('UNBALANCED_IO');
      if(__r16Io.events.length>=32) __r16Io.overflow=true;
      else __r16Io.events.push({index:__r16Io.events.length,op:data.op,clip:data.clip,
        tick:data.tick,session:data.session,generation:data.generation,atMs:begin});
    } catch(error) { if(__r16Io.errors.length<8) __r16Io.errors.push(String(error)); }
    finally { __r16Io.elapsedMs += performance.now()-begin; }
  }
  if(__r16RichEnabled) __r16RichRecordAudio(owner,data);
}
globalThis.__r16CommonAudioIo={inspect:()=>({pending:__r16Io.pending,events:__r16Io.events.slice(),
  overflow:__r16Io.overflow,errors:__r16Io.errors.slice(),elapsedMs:__r16Io.elapsedMs})};
"""

def group(pair,name,enabled,prior):
    out=pair/name;out.mkdir()
    rich=(ROOT/'scripts/engine/r16-audio-source-work-observer.mjs').read_text(encoding='utf8')
    assert rich.count('function __r16RecordAudio(owner, data) {')==1
    rich=rich.replace('function __r16RecordAudio(owner, data) {','function __r16RichRecordAudio(owner, data) {')
    assert rich.count("for (const name of ['update', 'unavailable', 'replaceDevice', 'dispose']) {")==1
    rich=rich.replace("for (const name of ['update', 'unavailable', 'replaceDevice', 'dispose']) {","if (__r16RichEnabled) for (const name of ['update', 'unavailable', 'replaceDevice', 'dispose']) {")
    append=COMMON.replace('__ENABLED__',str(enabled).lower())+rich
    observer=out/'observer.mjs';observer.write_text(append,encoding='utf8')
    original=SOURCE.read_text(encoding='utf8');measured=original
    for edit in prior['patches']:
        assert measured.count(edit['original'])==1;measured=measured.replace(edit['original'],edit['replacement'])
    (out/'audio-output-original.ts').write_bytes(SOURCE.read_bytes())
    (out/'audio-output-measured.ts').write_text(measured+'\n'+append,encoding='utf8')
    node,relocations=prepare.relocate(measured+'\n'+append,SOURCE)
    (out/'audio-output-node.ts').write_text(node,encoding='utf8')
    test=(PRIOR/'output-original-cases.ts').read_text(encoding='utf8')
    assert str(PRIOR).replace('\\','\\\\') in test
    test=test.replace(str(PRIOR).replace('\\','\\\\'),str(out).replace('\\','\\\\'))
    test=test.replace(PRIOR.as_uri(),out.as_uri())
    anchor='    ...Object.keys(deps.metafile!.inputs),';assert test.count(anchor)==1
    test=test.replace(anchor,anchor+'\n'+''.join('    '+json.dumps(str(p))+',\n' for p in [CONTRACT,Path(__file__).resolve(),observer]))
    (out/'output-original-cases.ts').write_text(test,encoding='utf8')
    build_path=ROOT/'scripts/build-electron.mjs';builder=build_path.read_text(encoding='utf8');build_edits=[]
    for name_import in ['mikktspace-bundle-plugin.mjs','copy-installed-authoring-fixtures.mjs']:
        old="'./"+name_import+"'";new=json.dumps((ROOT/'scripts'/name_import).as_uri())
        assert builder.count(old)==1;builder=builder.replace(old,new);build_edits.append(dict(original=old,replacement=new))
    plugin="{name:'r16-audio-cohort-control',enforce:'pre',transform(code,id){const p=id.replaceAll("+json.dumps('\\')+",'/').split('?')[0];if(p!=="+json.dumps(SOURCE.as_posix())+")return;code=code.replaceAll("+json.dumps('\r\n')+","+json.dumps('\n')+");for(const e of "+json.dumps(prior['patches'])+"){if(code.split(e.original).length!==2)throw Error('MEASUREMENT_SOURCE_CHANGED');code=code.replace(e.original,e.replacement);}return{code:code+"+json.dumps('\n'+append)+",map:null};}}"
    anchor='plugins: [mikktspaceBundlePlugin(), ...(options.plugins ?? [])],'
    replacement='plugins: ['+plugin+', mikktspaceBundlePlugin(), ...(options.plugins ?? [])],'
    assert builder.count(anchor)==1;builder=builder.replace(anchor,replacement)
    build_edits.append(dict(original=anchor,replacement=replacement))
    (out/'build-measured.mjs').write_text(builder,encoding='utf8')
    probe=(PRIOR/'probe.mjs').read_text(encoding='utf8');probe_edits=[]
    def edit(old,new,count=1):
        nonlocal probe
        assert probe.count(old)==count,(old,probe.count(old));probe=probe.replace(old,new)
        probe_edits.append(dict(original=old,replacement=new,occurrences=count))
    edit("globalThis.__r16AudioSourceWork.inspect().events.at(-1)?.work.decodeLanes===1","(globalThis.__r16CommonAudioIo.inspect().pending>0 || window.__journey.inspect().starts===32)")
    edit('work:globalThis.__r16AudioSourceWork.inspect().events.at(-1).work','io:globalThis.__r16CommonAudioIo.inspect()',2)
    edit("    assert(!report.sourceWork.overflow && report.sourceWork.errors.length===0);",
        "    report.commonIo = await js('globalThis.__r16CommonAudioIo.inspect()');\n    report.richEnabled = "+str(enabled).lower()+";\n    assert(!report.commonIo.overflow && report.commonIo.errors.length===0 && report.commonIo.pending===0);\n    assert(!report.sourceWork.overflow && report.sourceWork.errors.length===0);")
    (out/'probe.mjs').write_text(probe,encoding='utf8')
    gate=(PRIOR/'capture.ts').read_text(encoding='utf8')
    gate=gate.replace(str(PRIOR).replace('\\','\\\\'),str(out).replace('\\','\\\\'))
    gate=gate.replace('artifacts/engine-functional/r16-audio-source-work/prepared-1yb6pr2i/method.json',str(out/'method.json').replace('\\','\\\\'))
    gate=gate.replace('artifacts/engine-functional/r16-studio-audio-source-work','artifacts/engine-functional/r16-studio-audio-cohort-'+name)
    gate=gate.replace("'studio-audio-source-work-capture'","'studio-audio-cohort-"+name+"-capture'")
    # The prior capture helper is an immutable method source, not executed here.
    gate=gate.replace(str(out/'prepare-capture-v2.py').replace('\\','\\\\'),str(PRIOR/'prepare-capture-v2.py').replace('\\','\\\\'))
    gate=gate.replace(str(out/'capture-method.json').replace('\\','\\\\'),str(out/'method.json').replace('\\','\\\\'))
    (out/'capture.ts').write_text(gate,encoding='utf8')
    inputs=[CONTRACT,SOURCE,ROOT/'scripts/engine/r16-audio-source-work-observer.mjs',PRIOR/'method.json',PRIOR/'probe.mjs',PRIOR/'capture.ts',Path(__file__).resolve(),build_path]
    method=dict(identity='r16-audio-cohort-'+name+'/1',status='PREPARED_NOT_EXECUTED',qualification='NOT_RUN',richEnabled=enabled,
        source=str(SOURCE),sourceSha256=sha(SOURCE),observer=str(observer),observerSha256=sha(observer),patches=prior['patches'],
        relocations=relocations,probePatches=probe_edits,buildPatches=build_edits,productChange=False,
        hashes={str(p):sha(p) for p in inputs},generatedHashes={str(p):sha(p) for p in out.iterdir() if p.is_file()},
        buildOutput=str(out/'app/dist/electron'),controlsBeforeCaptureRequired=True,
        admission='Original11outputcases; onoriginal8controls/off8minimal-controls. No source-call/PCM/gain/SDK change.')
    write(out/'method.json',method)
    return dict(name=name,richEnabled=enabled,method=str(out/'method.json'),root=str(out))

def main():
    contract=read(CONTRACT);assert contract['status']=='FROZEN_BEFORE_INSTRUMENTATION_CONTROL'
    assert contract['method']['parents']==2 and contract['method']['order']==['rich-observer-off','rich-observer-on']
    prior=read(PRIOR/'method.json')
    for p,h in {**prior['hashes'],**prior['generatedHashes']}.items():assert sha(p)==h,p
    BASE.mkdir(parents=True,exist_ok=True);pair=Path(tempfile.mkdtemp(prefix='pair-',dir=BASE))
    groups=[group(pair,'off',False,prior),group(pair,'on',True,prior)]
    off=(Path(groups[0]['root'])/'observer.mjs').read_text(encoding='utf8')
    on=(Path(groups[1]['root'])/'observer.mjs').read_text(encoding='utf8')
    assert off.replace('const __r16RichEnabled = false;','const __r16RichEnabled = true;')==on
    write(pair/'pair-method.json',dict(identity=contract['identity'],status='FROZEN_BEFORE_EXECUTION',qualification='NOT_RUN',
        groups=groups,contract=str(CONTRACT),contractSha256=sha(CONTRACT),
        onlyIndependentVariable='RichEnabled constant; shared minimal I/O recording code byte-identical',
        originalJourneyUnchanged=True,productChange=False))
    write(BASE/'latest-pair.json',dict(out=str(pair)))
    print(json.dumps(dict(out=str(pair),groups=groups)))
if __name__=='__main__':main()
