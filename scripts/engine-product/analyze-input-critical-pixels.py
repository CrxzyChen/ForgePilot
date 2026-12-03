"""Keep every original pixel control with measured traced-process ownership."""
from pathlib import Path
import hashlib,json,tempfile
root=Path.cwd();source=root/'scripts/engine-product/analyze-input-latency.py'
code=source.read_text(encoding='utf-8')
a=" assert raw['retirement']['checked']==13 and raw['retirement']['alive']==[]"
b=""" census=raw['runningProcesses']['processes']
 identities={(p['pid'],p['birth'])for p in census}
 assert len(identities)==len(census)>=13 and all(p['status']=='MEASURED'for p in census)
 assert raw['retirement']==dict(checked=len(identities),alive=[])"""
assert code.count(a)==1;code=code.replace(a,b)
a="'NARROW_120_SAMPLE_MIXED_DPI1_UPPER_BOUND_ONLY' if raw['inputSummary']['budget']=='PASS' else 'FAILED_100MS_INPUT_UPPER_BOUND'"
assert code.count(a)==1;code=code.replace(a,"'NOT_RUN_DIAGNOSTIC_TRACE'")
out=Path(tempfile.mkdtemp(prefix='input-critical-pixel-method-',dir=root/'artifacts/engine-product/N08'))
generated=out/'analyze.py';generated.write_text(code,encoding='utf-8')
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
(out/'derivation.json').write_text(json.dumps(dict(source=str(source),sourceSha256=sha(source),generated=str(generated),generatedSha256=sha(generated),retirementProof=b,qualification='NOT_RUN_DIAGNOSTIC_TRACE'),indent=2)+'\n',encoding='utf-8')
exec(compile(code,str(generated),'exec'),dict(__file__=str(generated),__name__='__main__'))
