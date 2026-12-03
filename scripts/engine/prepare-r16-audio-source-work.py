"""Freeze reversible source-only observation and generate isolated commands."""
import hashlib
import json
from pathlib import Path
import re
import tempfile

ROOT = Path(__file__).resolve().parents[2]
CONTRACT = ROOT/'docs/testing/R16-STUDIO-AUDIO-SOURCE-WORK-OBSERVATION.json'
SOURCE = ROOT/'studio/electron/renderer/native-audio-output-v2.ts'
OBSERVER = ROOT/'scripts/engine/r16-audio-source-work-observer.mjs'
BASE = ROOT/'artifacts/engine-functional/r16-audio-source-work'

def sha(p):
    with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def write(p,v):Path(p).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
def read(p):return json.loads(Path(p).read_text(encoding='utf8'))
def relocate(code,path):
    edits=[]
    def replace(m):
        value=m.group(3)
        if not value.startswith('.'):return m.group(0)
        target=(path.parent/value).resolve().as_uri()
        edits.append(dict(original=m.group(0),replacement=m.group(1)+m.group(2)+target+m.group(2)))
        return edits[-1]['replacement']
    return re.sub(r"(from\s*)(['\"])([^'\"]+)\2",replace,code),edits

def main():
    contract=read(CONTRACT)
    assert contract['status']=='FROZEN_BEFORE_INSTRUMENTATION'
    for path,h in contract['frozenSources'].items():assert sha(ROOT/path)==h,path
    BASE.mkdir(parents=True,exist_ok=True)
    out=Path(tempfile.mkdtemp(prefix='prepared-',dir=BASE))
    original=SOURCE.read_text(encoding='utf8');measured=original;patches=[]
    def edit(old,new):
        nonlocal measured
        assert measured.count(old)==1,old
        measured=measured.replace(old,new)
        patches.append(dict(original=old,replacement=new,occurrences=1))
    identity='tick: this.#snapshot?.tick ?? null, session: this.#snapshot?.session ?? null, generation: this.#generation'
    edit('      live?.cursor.stop();',
         "      if (live) __r16RecordAudio(this, { op: 'source-stop', voice: id, "+identity+" });\n      live?.cursor.stop();")
    edit('          const cursor = this.#device.start(',
         "          __r16RecordAudio(this, { op: 'source-start', voice: voice.voiceId, clip: clip.id, seconds: position.units / (60 * clip.sample_rate), loop: voice.loop, gain: row.gain, frames: clip.frames, rate: clip.sample_rate, "+identity+" });\n          const cursor = this.#device.start(")
    edit('          const loaded = await this.#load(entry.resource);',
         "          __r16RecordAudio(this, { op: 'load-begin', clip: entry.clip.id, "+identity+" });\n          const loaded = await this.#load(entry.resource);\n          __r16RecordAudio(this, { op: 'load-return', clip: entry.clip.id, "+identity+" });")
    edit('          const pcm = await this.#decode(bytes, c.sample_rate, current);',
         "          __r16RecordAudio(this, { op: 'decode-begin', clip: c.id, "+identity+" });\n          const pcm = await this.#decode(bytes, c.sample_rate, current);\n          __r16RecordAudio(this, { op: 'decode-return', clip: c.id, "+identity+" });")
    edit('    this.#device = undefined;',
         "    this.#device = undefined;\n    __r16RecordAudio(this, { op: 'retired', disposed: this.#disposed, "+identity+" });")
    edit('    this.#reconcile();\n  }\n\n  #plan(',
         "    this.#reconcile();\n    __r16RecordAudio(this, { op: 'snapshot-updated', "+identity+" });\n  }\n\n  #plan(")
    recovered=measured
    for p in reversed(patches):
        assert recovered.count(p['replacement'])==1
        recovered=recovered.replace(p['replacement'],p['original'])
    assert recovered==original
    append=OBSERVER.read_text(encoding='utf8')
    (out/'audio-output-original.ts').write_bytes(SOURCE.read_bytes())
    (out/'audio-output-measured.ts').write_text(measured+'\n'+append,encoding='utf8')
    relocated,relocations=relocate(measured+'\n'+append,SOURCE)
    (out/'audio-output-node.ts').write_text(relocated,encoding='utf8')
    original_test=ROOT/'scripts/engine/check-r16-audio2-output.ts'
    test=original_test.read_text(encoding='utf8')
    test,imports=relocate(test,original_test)
    target=SOURCE.as_uri()
    assert test.count(target)==1
    test=test.replace(target,(out/'audio-output-node.ts').as_uri())
    deps_old='entryPoints: [process.argv[1]!],'
    assert test.count(deps_old)==1
    test=test.replace(deps_old,'entryPoints: ['+json.dumps(str(original_test))+'],')
    anchor='    ...Object.keys(deps.metafile!.inputs),'
    assert test.count(anchor)==1
    added=[str(out/'audio-output-node.ts'),str(out/'output-original-cases.ts'),str(out/'method.json'),str(OBSERVER),str(CONTRACT),str(Path(__file__).resolve())]
    test=test.replace(anchor,anchor+'\n'+''.join('    '+json.dumps(p)+',\n' for p in added))
    boundary='  ],\n  [\n    ...Object.keys(deps.metafile!.inputs),'
    assert test.count(boundary)==1
    test=test.replace(boundary,"  ].map(item => ({ ...item, async run() {\n    try { return await item.run(); }\n    finally { raw('observer-' + item.id, globalThis.__r16AudioSourceWork.drain()); }\n  }})),\n  [\n    ...Object.keys(deps.metafile!.inputs),")
    (out/'output-original-cases.ts').write_text(test,encoding='utf8')
    build_path=ROOT/'scripts/build-electron.mjs';builder=build_path.read_text(encoding='utf8');build_edits=[]
    for name in ['mikktspace-bundle-plugin.mjs','copy-installed-authoring-fixtures.mjs']:
        old="'./"+name+"'";new=json.dumps((ROOT/'scripts'/name).as_uri())
        assert builder.count(old)==1
        builder=builder.replace(old,new);build_edits.append(dict(original=old,replacement=new))
    plugin="{name:'r16-audio-source-work',enforce:'pre',transform(code,id){const p=id.replaceAll("+json.dumps('\\')+",'/').split('?')[0];if(p!=="+json.dumps(SOURCE.as_posix())+")return;code=code.replaceAll("+json.dumps('\r\n')+","+json.dumps('\n')+");for(const e of "+json.dumps(patches)+"){if(code.split(e.original).length!==2)throw Error('MEASUREMENT_SOURCE_CHANGED');code=code.replace(e.original,e.replacement);}return{code:code+"+json.dumps('\n'+append)+",map:null};}}"
    anchor='plugins: [mikktspaceBundlePlugin(), ...(options.plugins ?? [])],'
    replacement='plugins: ['+plugin+', mikktspaceBundlePlugin(), ...(options.plugins ?? [])],'
    assert builder.count(anchor)==1
    builder=builder.replace(anchor,replacement);build_edits.append(dict(original=anchor,replacement=replacement))
    (out/'build-measured.mjs').write_text(builder,encoding='utf8')
    manifest=dict(identity=contract['identity'],status='PREPARED_NOT_EXECUTED',qualification='NOT_RUN',productChange=False,
        source=str(SOURCE),sourceSha256=sha(SOURCE),observer=str(OBSERVER),observerSha256=sha(OBSERVER),
        patches=patches,relocations=relocations,testImports=imports,
        testAdmissionMetadataOnly=[deps_old,'    ...Object.keys(deps.metafile!.inputs),'],
        testDiagnosticWrapper='Original run invoked once; original result/error preserved; entire bounded ledger persisted per case including finally/retirement.',buildPatches=build_edits,
        hashes={str(p):sha(p) for p in [CONTRACT,SOURCE,OBSERVER,original_test,build_path,Path(__file__).resolve()]},
        generatedHashes={str(p):sha(p) for p in out.iterdir() if p.is_file()},
        buildOutput=str(out/'app/dist/electron'),originalOutputCases=11,
        controlsBeforeCaptureRequired=True,actualEndpointSwitch='NOT_RUN')
    write(out/'method.json',manifest)
    write(BASE/'latest-prepared.json',dict(out=str(out),method=str(out/'method.json')))
    print(json.dumps(dict(out=str(out),status=manifest['status'],patches=len(patches))))
if __name__=='__main__':main()
