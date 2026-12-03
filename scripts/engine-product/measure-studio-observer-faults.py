"""Reuse the independent native collector for two explicit Studio observer faults."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
candidate_path = Path(sys.argv[1]).resolve(); candidate = read(candidate_path)
collector_path = ROOT/'scripts/engine/measure-r17-mcp-output-native.py'
actor = ROOT/'scripts/engine-product/check-studio-observer-faults.mjs'
out = Path(tempfile.mkdtemp(prefix='studio-observer-faults-', dir=ROOT/'artifacts/engine-product/N08'))
profile_path = out/'profile.json'
profile_path.write_text(json.dumps(dict(identity='engine-studio-observer-faults/1',
    cases=['worker-error-with-active-session','cdp-close-with-active-session'],
    processSamplingMs=100,retirementObservationMs=15000,qualification='NOT_RUN'), indent=2), encoding='utf8')
inputs = [Path(__file__).resolve(), collector_path, actor, profile_path, candidate_path,
    ROOT/'scripts/engine-product/prepare-studio-isolated-observer.mjs', ROOT/'scripts/engine-product/studio-observer-isolate-main.mjs',
    ROOT/'scripts/engine-product/studio-observer-isolate-client.mjs', ROOT/'docs/development/contracts/N08-STUDIO-OBSERVER-ISOLATE.md',
    ROOT/'docs/development/contracts/N08-STUDIO-OBSERVER-FAULT-CARDINALITY.md',
    ROOT/'artifacts/engine-functional/r17-mcp-output-native/run-c8g0eh9a/result.json',
    ROOT/'artifacts/engine-product/N08/studio-observer-faults-lmk4nr1h/actor-before.mjs',
    ROOT/'artifacts/engine-product/N08/studio-observer-faults-lmk4nr1h/measure-before.py']
hashes = {**candidate['sources'],**candidate['binaries'],**candidate['fixture'],**{str(p):sha(p) for p in inputs}}
for p,h in hashes.items(): assert sha(p)==h,p
prepared = out/'prepared.json'; prepared.write_text(json.dumps(dict(sources=hashes,profile=str(profile_path),candidate=str(candidate_path)),indent=2),encoding='utf8')
source = collector_path.read_text(encoding='utf8'); edits=[]
for before, after in [
    ('ROOT = Path(__file__).resolve().parents[2]',f'ROOT = Path({str(ROOT)!r})'),
    ("PROFILE = ROOT / 'docs/testing/R17-MCP-OUTPUT-NATIVE-v1.json'",f'PROFILE = Path({str(profile_path)!r})'),
    ("ACTOR = ROOT / 'scripts/engine/check-r17-mcp-output-native.mjs'",f'ACTOR = Path({str(actor)!r})'),
    ("e['kind'] == 'mcp-spawn'","e['kind'] == 'studio-spawn'"),
    ('assert len(roots) == len(electron_roots) == 4, (roots, electron_roots)',
     "assert len(roots) == len(electron_roots) == 2, (roots, electron_roots)\n    for case in receipt['cases']:\n        assert all(any(p['pid']==pid and p['name'].lower() in ('game-runtime.exe','ui-runtime-v2.exe') for p in owners.values()) for pid in case['details']['nativePids']), 'Active native owners missing from OS capture'"),
]:
    assert source.count(before)==1,before
    source=source.replace(before,after);edits.append(dict(before=before,after=after))
collector=out/'collector.py';collector.write_text(source,encoding='utf8')
(out/'method.json').write_text(json.dumps(dict(identity='engine-studio-observer-fault-observation/1',edits=edits,
    originalCollectorSha256=sha(collector_path),collectorSha256=sha(collector), productSourcesUnchanged=True,
    scope='Two live Studio UI200/audio32 observer transport faults; all observed owners must retire. No performance qualification.'),indent=2),encoding='utf8')
print(json.dumps(dict(method=str(out/'method.json'))),flush=True)
sys.exit(subprocess.run([sys.executable,'-X','utf8',str(collector),str(prepared)],cwd=ROOT).returncode)
