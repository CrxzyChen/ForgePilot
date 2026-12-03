"""Actual GPU publication/lifetime cases; diagnostic waits are not timing evidence."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys

root=Path(__file__).resolve().parents[2]
base=Path(sys.argv[1]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
binding=read(base/'after/build-binding.json')
out=base/'late-publication-gpu';out.mkdir()
package=read(base/'after/baseline.json')['package']['path']
hashes={**binding['sourceHashes'],binding['executable']:binding['executableSha256'],package:sha(package),str(Path(__file__).resolve()):sha(__file__)}
report=dict(status='RUNNING',hashes=hashes,build=str(base/'after/build-binding.json'),cases=[],failures=[],skips=[])
try:
    for p,h in hashes.items():assert sha(p)==h,p
    request=out/'request.json';request.write_text(json.dumps({'version':'engine-player-late-publication/1'}),encoding='utf8')
    command=[binding['executable'],'--package',package,'--observe-controller-lifecycle',str(out/'observed.json'),'--request',str(request)]
    with (out/'stdout.txt').open('xb') as so,(out/'stderr.txt').open('xb') as se:
        child=subprocess.run(command,cwd=root,stdout=so,stderr=se,timeout=120,creationflags=subprocess.CREATE_NO_WINDOW)
    report.update(command=command,exit=child.returncode)
    assert child.returncode==0,'GPU_PROBE_FAILED'
    observed=read(out/'observed.json')
    expected=['completed-candidate-publishes-without-resubmission-or-culling','already-published-poll-is-idempotent',
        'stale-prepared-tick-rejected-before-poll','other-session-rejected-without-mutation',
        'post-submit-collection-keeps-single-submission-and-is-idempotent',
        'detach-revokes-demand-and-late-map-publication','expired-candidate-keeps-failed-session',
        'failed-owner-closes-with-no-worker-or-controller-output']
    assert observed['version']=='engine-player-late-publication/1' and observed['status']=='PASS'
    assert [c['id'] for c in observed['cases']]==expected and all(c['status']=='PASS' for c in observed['cases'])
    report['cases']=observed['cases'];report['adapter']=observed['adapter']
    for p,h in hashes.items():assert sha(p)==h,p
    report['status']='PASS_ACTUAL_GPU_PUBLICATION_AND_FAILURE_RETIREMENT'
except Exception as error:
    report.update(status='FAIL',error=str(error));report['failures'].append(str(error))
finally:
    report['evidence']=[dict(path=str(p),sha256=sha(p)) for p in out.iterdir() if p.is_file()]
    (out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8')
    print(json.dumps(dict(out=str(out),status=report['status'],cases=len(report['cases']),error=report.get('error'))),flush=True)
if report['status']=='FAIL':sys.exit(1)
