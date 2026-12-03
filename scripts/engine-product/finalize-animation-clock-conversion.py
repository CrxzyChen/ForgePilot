"""Read the original completed test log; do not repeat the paired measurement."""
from pathlib import Path
import collections,hashlib,json,re,sys
root=Path.cwd();out=Path(sys.argv[1]).resolve()
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8'))
method=read(out/'method.json');sources=method['sources']
for p,h in sources.items():assert sha(p)==h,p
log=out/'cargo.log';text=log.read_text(encoding='utf-8')
blocks=re.findall(r'^test (\S+) \.\.\. ([\s\S]*?)(?=^test \S+ \.\.\. |\Z)',text,re.M)
cases=[]
for name,body in blocks:
    statuses=re.findall(r'^(ok|FAILED|ignored)\r?$',body,re.M)
    assert len(statuses)==1 and statuses[0]=='ok',(name,statuses)
    cases.append(name)
expected=[n for p in(root/'crates/animation/src').rglob('*.rs')for n in re.findall(r'#\[test\]\s+fn (\w+)\(',p.read_text(encoding='utf-8'))]
actual=[n.split('::')[-1]for n in cases if'n08_clock_conversion_probe::'not in n]
assert len(expected)==64 and collections.Counter(expected)==collections.Counter(actual)
assert len(cases)==66 and 'test result: ok. 66 passed; 0 failed; 0 ignored;'in text
assert {n.split('::')[-1]for n in cases if'n08_clock_conversion_probe::'in n}=={
    'conversion_boundaries_preserve_errors_and_bits','conversion_alternating_microprobe'}
failed_log=root/'artifacts/engine-product/N08/animation-clock-conversion-probe.log'
failed_text=failed_log.read_text(encoding='utf-8-sig')
assert 'collections.Counter(original_names)==collections.Counter(observed_names)'in failed_text
assert failed_text.rstrip().endswith('AssertionError')
match=re.search(r'N08_CLOCK_CONVERSION:(\{[^\n]+\})',text);assert match
data=json.loads(match[1]);assert data['comparisons']==15360 and len(data['samples'])==120
assert all(len(s)==2 and all(isinstance(x,(int,float))and x>0 for x in s)for s in data['samples'])
totals=[sum(s[i]for s in data['samples'])for i in [0,1]];improvement=1-totals[1]/totals[0]
files=[log,out/'method.json',out/'workspace/Cargo.lock',Path(method['runtimeCandidate']),failed_log,Path(__file__)]
result=dict(identity='n08-animation-clock-conversion-result/1',status='LOCAL_EQUIVALENCE_VERIFIED',
    productionChanged=False,qualification='NOT_RUN',tests=66,boundaryComparisons=84,data=data,totalsMs=totals,
    conversionImprovementFraction=improvement,decision='JUSTIFIES_RUNTIME_CANDIDATE'if improvement>=.25 else'REJECT_LOCAL_GAIN',
    runtimeCandidateCompiled=False,method=str(out/'method.json'),cases=cases,
    processEvidence='Original builder explicitly verified Cargo returncode0 and all66 passed before failing the single-line coverage parser. Wrapper exit1 retained. This finalizer reads the same log; no Cargo command or timing rerun.',
    retainedFailure=str(failed_log),hashes={**sources,**{str(p.resolve()):sha(p)for p in files}})
target=out/'result.json'
with target.open('x',encoding='utf-8')as f:json.dump(result,f,indent=2);f.write('\n')
print(json.dumps(dict(path=str(target),tests=66,totalsMs=totals,improvement=improvement,decision=result['decision'])))
