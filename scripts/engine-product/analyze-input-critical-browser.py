"""Reuse64RAF native/browser analysis with the actual120-input capture contract."""
from pathlib import Path
import hashlib,json,tempfile
root=Path.cwd();source=root/'scripts/engine-product/analyze-layout-invalidation-scopes.py'
code=source.read_text(encoding='utf-8')
anchor="    out=derived/name;out.write_text(code,encoding='utf-8');hashes[str(out)]=sha(out)"
replacement="""    if index==0:
        first=code.index('    draws=[]')
        last=code.index('    def bracket(',first)
        assert first>0 and last>first
        before=code[first:last]
        after="    assert not any(r[0]in ['draw-begin','draw-success','draw-pending','draw-failed']for r in rows), 'unexpected4200drawobserver'\\n    draws=[];gaps=[]  # NOT_ENABLED_INPUT_HARNESS: no inferred draw intervals.\\n"
        code=code[:first]+after+code[last:];edits.append([before,after])
    if index==1:
        before="assert raw['measurement']['drawCallbacks']==4200 and len(raw['negativeControls'])==12"
        after="assert raw['inputSummary']['samples']==120 and len(raw['inputs'])==len(raw['inputRendererTimes'])==120 and raw['warmup']['tick']>=600 and raw['warmup']['drained']"
        assert code.count(before)==1
        code=code.replace(before,after);edits.append([before,after])
"""+anchor
assert code.count(anchor)==1;code=code.replace(anchor,replacement)
anchor="cacheWaitUnion=base['cacheWaitUnion'],fenceAssociation="
assert code.count(anchor)==1
code=code.replace(anchor,"drawObservation='NOT_ENABLED_INPUT_HARNESS',cacheWaitUnion=base['cacheWaitUnion'],cacheSegments=base['segments'],cacheFences=base['fences'],cacheByRole=base['byRole'],fenceAssociation=")
out=Path(tempfile.mkdtemp(prefix='input-critical-browser-method-',dir=root/'artifacts/engine-product/N08'))
generated=out/'analyze.py';generated.write_text(code,encoding='utf-8')
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
(out/'derivation.json').write_text(json.dumps(dict(source=str(source),sourceSha256=sha(source),generated=str(generated),generatedSha256=sha(generated),captureContractReplacement=replacement),indent=2)+'\n',encoding='utf-8')
exec(compile(code,str(generated),'exec'),dict(__file__=str(generated),__name__='__main__'))
