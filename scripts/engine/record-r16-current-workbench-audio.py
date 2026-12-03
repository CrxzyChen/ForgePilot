"""Keep current ordinary Workbench evidence and the failed isolation baseline."""
import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASE, GATE = (Path(p).resolve() for p in sys.argv[1:3])
def read(p): return json.loads((ROOT/p).read_text(encoding='utf8'))
def sha(p):
    with (ROOT/p).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()
def ref(p): return dict(path=str(p), sha256=sha(p))
def verify(bindings):
    for p, h in bindings.items(): assert sha(p) == h, p

gate = read(GATE)
assert gate['status'] == 'PASS' and len(gate['cases']) == 2
assert gate['failures'] == gate['skips'] == gate['changedInputs'] == []
assert all(c['status'] == 'PASS' for c in gate['cases'])
verify({**gate['hashes'], **gate['artifactHashes']})
method_files = list(BASE.glob('verification-*/result.json'))
assert len(method_files) == 1
method = read(method_files[0])
assert method['status'] == 'PASS' and method['originalCaseBodiesUnchanged']
assert method['diagnostics'] == method['lintExitCode'] == 0
assert method['rejectedAssertionCorruptions'] == 2
verify({**method['hashes'], **method['artifactHashes']})
journey_path = Path(gate['cases'][0]['details']['result'])
journey = read(journey_path)
assert journey['status'] == 'PASS' and len(journey['cases']) == 5
assert journey['errors'] == [] and not journey.get('failure')
assert len(journey['stages']) == 12
assert all(c['state']['contexts'][-1]['state'] == 'closed' for c in journey['cases'][-1:])
analysis_path = Path(gate['cases'][1]['details']['analysis'])
signal = read(analysis_path)
assert len(signal['bands']) == 12
prior = ROOT/'artifacts/engine-functional/r16-current-workbench-audio/prepared-t_r6yr6x'
failure_path = ROOT/'artifacts/engine-functional/R16/current-ordinary-studio-audio2-window/run-TPxMoo/result.json'
assert read(failure_path)['status'] == 'FAIL'
trace_path = prior/'diagnostic/failure-trace.json'
assert any(d['message'] == 'NATIVE_HOST_CLOCK_SPAWN_FAILED' for d in read(trace_path)['diagnostics'])
clock_path = prior/'clock-build/binding.json'
clock = read(clock_path)
assert clock['status'] == 'PASS_CURRENT_PRIVATE_CLOCK_BUILD'
verify(clock['hashes'])
record = dict(identity='r16-current-workbench-audio-record/1', status='CURRENT_ORDINARY_WORKBENCH_AND_DEFAULT_ENDPOINT_LOOPBACK_VERIFIED',
              gate=ref(GATE), methodVerification=ref(method_files[0]), journey=ref(journey_path), signal=ref(analysis_path),
              preservedFailure=ref(failure_path), diagnosticTrace=ref(trace_path), clockBuild=ref(clock_path),
              originalGateCases=2, originalJourneyCases=5, endpointStages=12,
              failureResolution='The first isolated test root omitted studio-host-clock.exe and correctly failed at Tick 1 with NATIVE_HOST_CLOCK_SPAWN_FAILED. A current private Release clock build completes that root; both original gate case bodies, original probe and signal thresholds are unchanged. No product edit.',
              coverage=['Current public mixed Project10 -> actual App/Workbench -> bundled Worker/current Release runtime -> Hook/default WebAudio.', 'Original toolbar pause/resume, observed context suspension and recovery, UI/audio/mixed scene replacement, stop/reopen/final close.', 'Independent unchanged WASAPI observer captures twelve OS endpoint stages; four tone amplitudes and silent stages satisfy unchanged limits.'],
              scope='Functional current ordinary development build. OS endpoint mix is not acoustic evidence; modeled context suspension is not physical unplug. One default output only, no full scale/load/retention or performance qualification.',
              productSourceChanged=False, qualification='NOT_RUN', physicalSecondOutput='DEFERRED_NOT_RUN', formalAdmission=False, formalProgress=dict(accepted=33, total=48))
record_path = BASE/'current-functional-record.json'
assert not record_path.exists()
record_path.write_text(json.dumps(record, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
status_path = ROOT/'docs/testing/R16-ACCEPTANCE-V2-STATUS.json'
before = status_path.read_bytes()
(BASE/'v2-status-before.json').write_bytes(before)
status = json.loads(before)
status['receipts']['currentWorkbenchAudio'] = ref(record_path)
status['verification']['currentWorkbenchAudioGateCases'] = 2
status['verification']['currentWorkbenchAudioJourneyCases'] = 5
status['verification']['currentWorkbenchAudioEndpointStages'] = 12
status['next'][1] = 'Current compiler/public SDK, control/Worker/native, real Electron Hook/default WebAudio and full ordinary Workbench/default endpoint loopback have scoped functional evidence. Current standalone Player endpoint-loopback admission and remaining v2 qualification profiles must be assessed separately; these slices do not promote whole tasks.'
status_path.write_text(json.dumps(status, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(record=str(record_path), originalGateCases=2, journeyCases=5, endpointStages=12, qualification='NOT_RUN', formalProgress='33/48')))
