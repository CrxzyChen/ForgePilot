"""Specialize the current fixed matrix only after actual transport/fault preflight."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):
    with Path(p).open('rb') as f: return hashlib.file_digest(f,'sha256').hexdigest()

candidate_path, original_method_path = [Path(p).resolve() for p in sys.argv[1:3]]
assert len(sys.argv) == 3
out = Path(tempfile.mkdtemp(prefix='studio-isolated-matrix-method-',dir=ROOT/'artifacts/engine-product/N08'))
hashes={}
def current(path):
    hashes[str(path)]=sha(path);r=read(path)
    for p,h in {**r.get('hashes',{}),**r.get('artifactHashes',{})}.items(): assert sha(p)==h,p;hashes[p]=h
    return r

functional_path=ROOT/'artifacts/engine-functional/N08/studio-observer-isolate-preflight/run-kPchv9/result.json'
functional=current(functional_path)
assert functional['status']=='PASS' and len(functional['cases'])==1 and functional['cases'][0]['status']=='PASS'
for k in ['failures','skips','changedInputs']: assert functional[k]==[]
details=functional['cases'][0]['details'];assert details['cycles']==3 and details['frames']==360 and details['staticPixelPairs']==6
fault_path=ROOT/'artifacts/engine-functional/r17-mcp-output-native/run-zmm0hnku/result.json'
fault=current(fault_path)
assert fault['status']=='PASS_SCOPED_DELIVERY' and fault['changedInputs']==[]
assert fault['coverage']['status']=='COMPLETE_SAMPLED_WINDOW' and not fault['coverage']['unavailable'] and not fault['coverage']['late']
assert fault['retirement']['status']=='OBSERVED_OWNERS_RETIRED' and len(fault['roots'])==2
actor=current(fault['actorReceipt']);assert actor['status']=='PASS' and len(actor['cases'])==2
for k in ['failures','skips','changedInputs']: assert actor[k]==[]
assert all(c['status']=='PASS' and c['details']['forced'] is False for c in actor['cases'])
original_path=ROOT/'scripts/engine-product/measure-studio-memory-candidate.py'
helper=ROOT/'scripts/engine-product/prepare-studio-isolated-observer.mjs'
for p in [Path(__file__).resolve(),original_path,helper,candidate_path,original_method_path,
    ROOT/'scripts/engine-product/studio-observer-isolate-client.mjs',ROOT/'scripts/engine-product/studio-observer-isolate-main.mjs',
    ROOT/'docs/development/contracts/N08-STUDIO-OBSERVER-ISOLATE.md']:
    hashes[str(p)]=sha(p)
proof_path=out/'preflight.json';proof_path.write_text(json.dumps(dict(identity='studio-isolated-observer-preflight/1',
    hashes=hashes,functional=str(functional_path),faults=str(fault_path),scope='Transport/function/failure checks only; no numeric qualification'),indent=2),encoding='utf8')
original=original_path.read_text(encoding='utf8');source=original;edits=[]
def change(before,after):
    global source
    assert source.count(before)==1,before
    source=source.replace(before,after);edits.append(dict(before=before,after=after))
change('ROOT = Path(__file__).resolve().parents[2]',f'ROOT = Path({str(ROOT)!r})')
change("hashes = {**candidate['sources'], **candidate['binaries'], **candidate['fixture']}",
       f"preflight = read({str(proof_path)!r})\nhashes = {{**candidate['sources'], **candidate['binaries'], **candidate['fixture'], **preflight['hashes'], {str(proof_path)!r}:sha({str(proof_path)!r})}}")
start=source.index("    root = directory/'project'; shutil.copytree(candidate['root'], root)")
end=source.index("    method_path = directory/'method.json';",start)
before=source[start:end]
change(before,f"""    subprocess.run([candidate['node'],{str(helper)!r},str(candidate_path),str(directory)],check=True)
    isolated = read(directory/'specialization.json');assert isolated['cycles']==39 and isolated['assertionsPreservedAfterAwaitNormalization']
    assert isolated['originalSha256']==sha(candidate['entry'])
    root = Path(isolated['root']);entry=Path(isolated['entry']);hashes.update(isolated['hashes'])
    for script in [entry,directory/'worker.mjs']:
        subprocess.run([candidate['node'],'--check',str(script)],check=True,capture_output=True)
""")
change("    edit_path = directory/'specialization.json'; put(edit_path, dict(original=candidate['entry'], originalSha256=sha(candidate['entry']), edits=edits, assertionsChanged=False))",
       "    edit_path = directory/'specialization.json'; assert edit_path.is_file()")
change("boundedCompletedRecords=bool(bounded), parity=policy.reference(parity_path) if bounded else None,\n        specialization=policy.reference(specialization) if bounded else None)),",
       f"boundedCompletedRecords=True, isolatedObserver=True, workerMemoryIncludedInRoot=True,\n        preflight=policy.reference(Path({str(proof_path)!r})),\n        specializations=[policy.reference(Path(w['directory'])/'specialization.json') for w in windows])),")
reverse=source
for edit in reversed(edits):reverse=reverse.replace(edit['after'],edit['before'])
assert reverse==original
entry=out/'measure.py';entry.write_text(source,encoding='utf8')
(out/'original-measure.py').write_text(original,encoding='utf8')
(out/'method.json').write_text(json.dumps(dict(identity='engine-studio-isolated-observer-matrix/1',original=str(original_path),
    originalSha256=sha(original_path),candidate=str(entry),candidateSha256=sha(entry),edits=edits,preflight=str(proof_path),
    workload='Unchanged39-cycle9warm30measured;three parents;120 changing captures and32 voices per cycle',
    failureRule='FIRST_FUNCTIONAL_COVERAGE_OR_NUMERIC_FAILURE',qualified=False),indent=2),encoding='utf8')
print(json.dumps(dict(method=str(out/'method.json'))),flush=True)
sys.exit(subprocess.run([sys.executable,'-X','utf8',str(entry),str(candidate_path),str(original_method_path)],cwd=ROOT).returncode)
