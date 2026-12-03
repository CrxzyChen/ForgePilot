"""Apply only isolated candidate changes; preserve current publication epochs."""
import pathlib,json,hashlib,tempfile,difflib
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08'
spec=json.loads((root/'docs/development/contracts/N08-PENDING-INPUT-CUTOVER.json').read_text())
out=pathlib.Path(tempfile.mkdtemp(prefix='pending-input-cutover-candidate-',dir=base));rows=[]
for row in spec['sources']:
    current=pathlib.Path(row['path']);assert hashlib.sha256(current.read_bytes()).hexdigest()==row['sha256'];name=current.name
    texts=[(base/folder/name).read_text(encoding='utf-8') for folder in ('draw-ready-cutover-before-m838pvel','draw-ready-cutover-rejected-pt5lxwjb')]
    # Both historical files predate the accepted explicit publication epoch.
    texts=[s.replace("snapshot:pending.input.snapshot,regions:step.value", "snapshot:pending.input.snapshot,presentationEpoch:pending.input.presentationEpoch,regions:step.value") for s in texts]
    old,new=[s.splitlines(True) for s in texts]
    code=current.read_text(encoding='utf-8');edits=[]
    for op,i,j,k,l in reversed(difflib.SequenceMatcher(None,old,new,autojunk=False).get_opcodes()):
        if op=='equal':continue
        before=''.join(old[i:j]);after=''.join(new[k:l])
        if not before:
            for n in range(1,13):
                before=''.join(old[max(0,i-n):i])
                if code.count(before)==1:break
            else:raise AssertionError((name,i))
            after=before+after
        assert code.count(before)==1,(name,op,repr(before));code=code.replace(before,after);edits.append(dict(before=before,after=after))
    if name=='webgl3d-renderer.ts':
        code=code.replace('/** Never cancel GPU-pending work; one cutover cannot starve a whole frame. */','/** One newer committed-input cutover per unpublished candidate chain. */')
        code=code.replace('canvas:HTMLCanvasElement,revision:', 'canvas:WebGlSurface,revision:')
        code=code.replace("pending?.stage==='draw-ready'&&!pending.inputReplacement", "pending!==undefined&&!pending.inputReplacement")
        needle='      pending.scope!==scope||!samePresentationSources(pending.input,input))return undefined;'
        assert code.count(needle)==1
        code=code.replace(needle,'      input.snapshot.tick<=pending.input.snapshot.tick||input.snapshot.sequence<=pending.input.snapshot.sequence||\n'+needle)
    target=out/name;target.write_text(code,encoding='utf-8');rows.append(dict(path=str(current),candidate=str(target),sha256=hashlib.sha256(target.read_bytes()).hexdigest(),edits=edits))
record=dict(identity='n08-pending-input-cutover-candidate/1',contract=str(root/'docs/development/contracts/N08-PENDING-INPUT-CUTOVER.json'),sources=rows,productionChanged=False,generator=str(pathlib.Path(__file__).resolve()))
with (out/'candidate.json').open('x',encoding='utf-8') as f:json.dump(record,f,indent=2)
print(json.dumps(dict(candidate=str(out/'candidate.json'))))
