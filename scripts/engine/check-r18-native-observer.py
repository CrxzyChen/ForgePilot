"""Run original native-reader and writer assertions against the R18 duration adapter."""
import importlib.util
import json
from pathlib import Path
import tempfile
import traceback
import os
from memory_acceptance_policy import ROOT, reference

def module(name,path):
    spec=importlib.util.spec_from_file_location(name,ROOT/path)
    value=importlib.util.module_from_spec(spec);spec.loader.exec_module(value);return value

checks=module('r18_reused_writer_checks','scripts/engine/check-r16-timeline-writer.py')
observer=module('r18_actual_observer','scripts/engine/observe-r18-owned-memory-timeline.py')
checks.v4=observer;checks.original_checks.timeline=observer
out=Path(tempfile.mkdtemp(prefix='r18-native-check-',dir=ROOT/'artifacts/engine-functional/memory-v3-adoption'))
cases=[]
def exact_retirement():
    identities=module('r18_exact_owner','scripts/engine/r18-native-owner.py')
    current=identities.identity(os.getpid());reused=dict(pid=current['pid'],birth=str(int(current['birth'])-1))
    reader=identities.retirement_reader([current,reused])
    sample=reader.read();assert sample['status']=='MEASURED',sample
    alive=[dict(pid=p['pid'],birth=p['birthFileTime100ns']) for p in sample['observation']['processes']]
    assert alive==[current],alive
    missing=identities.retirement_reader([reused]).read()
    assert missing['status']=='MEASURED' and missing['observation']['processes']==[]
    return dict(liveIdentityPreserved=True,reusedPidNotOldOwner=True,rootNotRequired=True)
for name,action in [
 ('blocked-flush-preserves-publication-and-exact-drain',checks.blocked_publication),
 ('record-and-byte-capacity-includes-inflight',checks.capacity),
 ('writer-io-failures-reject',checks.io_failures),
 ('close-timeout-never-promoted-after-late-drain',checks.close_timeout),
 ('original-summary-sampling-ast-and-rejection-cases-preserved',checks.unchanged_decisions),
 ('actual-main-unsealed-file-rejected',lambda:checks.main_close_failure(out)),
 ('real-mid-window-allocation-and-child-retirement',lambda:checks.original_checks.real_peak(out)),
 ('real-wrong-filetime-birth-rejected',lambda:checks.original_checks.wrong_birth(out)),
 ('native-byte-units-match-independent-psapi',lambda:checks.original_checks.psapi_units(out)),
 ('native-retirement-exact-live-and-reused-pid-identities',exact_retirement),
]:
    try:cases.append(dict(id=name,status='PASS',details=action()))
    except Exception:cases.append(dict(id=name,status='FAIL',error=traceback.format_exc()))
result=dict(identity='r18-native-observer-checks/1',status='PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL',
 cases=cases,failures=[c for c in cases if c['status']=='FAIL'],skips=[],qualification='NOT_RUN',formalAdmission=False,
 scope='Native correctness, original cadence/ownership decisions and bounded writer; workload disturbance qualification remains separate',
 inputs=[reference(p) for p in [Path(__file__),Path(checks.__file__),Path(checks.original_checks.__file__),
 Path(observer.__file__),observer.V4,observer.V3,observer.ORIGINAL,observer.READER,observer.WRITER,observer.CONTRACT,
 ROOT/'scripts/engine/r18-native-owner.py']])
result['artifactHashes']={str(p):reference(p)['sha256'] for p in out.rglob('*') if p.is_file()}
target=out/'result.json';target.write_text(json.dumps(result,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(target),status=result['status'],failures=result['failures'])))
raise SystemExit(int(result['status']!='PASS'))
