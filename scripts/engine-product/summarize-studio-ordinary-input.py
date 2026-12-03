"""Three ordinary Studio toolbar repetitions, with source and owned retirement checks."""
import hashlib
import json
from pathlib import Path

root = Path(__file__).resolve().parents[2]
base = root/'artifacts/engine-product/N08/studio-ordinary-input-cfPib7'
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
prepared_path = base/'prepared.json'
prepared = read(prepared_path)
for path, expected in prepared['hashes'].items():
    assert sha(path) == expected, path
binding = read(root/'artifacts/engine-product/N08/host-services-verification-2k39l4lc/after/build-binding.json')
assert prepared['hashes'][str(root/'target/release/ai-game-player.exe')] == binding['executableSha256']
for path, expected in binding['sourceHashes'].items():
    assert sha(path) == expected, path
repetitions = []
for name in ['ldhqw6', '8ivAXp', 'djV5vF']:
    path = base/('capture-'+name)/'result.json'
    r = read(path)
    assert r['status'] == 'PASS_ORDINARY_STUDIO_POSTED_PIXEL'
    assert r['qualification'] == 'PASS_POSTED_COMPOSED_PIXEL'
    assert sha(r['prepared']) == r['preparedSha256'] == sha(prepared_path)
    assert sha(r['harness']['path']) == r['harness']['sha256']
    assert r['beforeInput']['tick'] >= 720 and not r['beforeInput']['overloadObserved']
    assert len(r['cases']) == 1 and r['cases'][0]['status'] == 'PASS'
    assert not r.get('forcedCleanup') and r['exit'] == dict(code=0, signal=None)
    assert r['retirement']['alive'] == []
    assert r['stopped']['processRetired'] and not r['stopped']['forced'] and not r['stopped']['error']
    for key in ['workerReleased','audioReleased','rendererReleased','windowReleased']:
        assert r['stopped']['terminal'][key]
    i = r['input']; assert sha(i['path']) == i['sha256']
    detail = read(i['path'])
    assert detail['status'] == 'PASS' and not detail['failures'] and not detail['skips']
    assert len(detail['samples']) == i['samples'] == 120 and i['inputP95Ms'] <= 100
    repetitions.append(dict(capturePath=str(path), captureSha256=sha(path), warmupTick=r['beforeInput']['tick'], **i))
report = dict(identity='studio-ordinary-input-summary/1', status='PASS_ORDINARY_STUDIO_POSTED_PIXEL',
              sourceBinding=str(root/'artifacts/engine-product/N08/host-services-verification-2k39l4lc/after/build-binding.json'),
              prepared=str(prepared_path), preparedSha256=sha(prepared_path), repetitions=repetitions,
              samples=360, failures=[], skips=[],
              qualification=dict(ordinaryStudioMaterialInput='PASS', ordinaryStudioFullCpuFrame='NOT_RUN',
                                 dedicatedPoseInput='NOT_RUN', physicalInputToPhoton='NOT_RUN', sustained60Hz='NOT_COMPLETE'),
              scope='Same mixed scene/load via ordinary Studio Run Game toolbar. Posted keys to owned native child and composed pixels; retained normal Studio status polling. No runtime instrumentation or forbidden native CLI switches.')
(base/'summary.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(base/'summary.json'),status=report['status'],inputP95Ms=[r['inputP95Ms'] for r in repetitions],samples=360)))
