"""Record actual current host/worker audio checks as scoped functional evidence."""
import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASE = Path(sys.argv[1]).resolve()
GATE = Path(sys.argv[2]).resolve()
def read(p): return json.loads((ROOT/p).read_text(encoding='utf8'))
def sha(p):
    with (ROOT/p).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()
def ref(p): return dict(path=str(p), sha256=sha(p))
def verify(bindings):
    for p, h in bindings.items(): assert sha(p) == h, p
spec = read(BASE/'contract.json'); binding = read(BASE/'build-binding.json')
assert binding['status'] == 'PASS_CURRENT_PRIVATE_HOST_BINARIES'
assert binding['sourceHashes'] == spec['sourceHashes']
verify({**binding['sourceHashes'], **binding['binaries'], **binding['protectedHashes']})
assert read(BASE/'build-outcome.json')['exitCode'] == 0
rows = [json.loads(line) for line in (BASE/'cargo.jsonl').read_text(encoding='utf8').splitlines()]
assert [r['success'] for r in rows if r['reason'] == 'build-finished'] == [True]
for name in ['game-runtime', 'ui-runtime-v2']:
    items = [r for r in rows if r['reason'] == 'compiler-artifact' and r.get('executable') and r['target']['name'] == name]
    assert len(items) == 1 and not items[0]['fresh'] and not items[0]['profile']['test']
gate = read(GATE)
assert gate['status'] == 'PASS' and len(gate['cases']) == 4
assert gate['failures'] == gate['skips'] == gate['changedInputs'] == []
assert all(c['status'] == 'PASS' for c in gate['cases'])
verify({**gate['hashes'], **gate['artifactHashes']})
verification_path = BASE/'verification-c8votu/method-verification.json'
method = read(verification_path)
assert method['status'] == 'PASS' and method['diagnostics'] == method['lintExitCode'] == 0
assert method['originalCaseBodiesByteIdentical'] and method['originalCleanupUnchanged'] and method['rejectedAssertionCorruptions'] == 2
verify({**method['hashes'], **method['artifactHashes']})
direct_path = BASE/'direct-host-regression/current/result.json'
direct = read(direct_path)
assert direct['status'] == 'PASS' and direct.get('failure') is None and len(direct['cases']) == 4
assert all(c['status'] == 'PASS' for c in direct['cases'])
assert direct['cases'][1]['details']['pairs'] == 5000 and direct['cases'][1]['details']['deepCloneCalls'] == 0
verify(read(BASE/'direct-host-regression/bindings.json'))
record = dict(identity='r16-current-studio-audio/1', status='CURRENT_CONTROL_WORKER_AND_NATIVE_LIFECYCLE_VERIFIED',
              build=ref(BASE/'build-binding.json'), buildContract=ref(BASE/'contract.json'), buildOutcome=ref(BASE/'build-outcome.json'), compilerMessages=ref(BASE/'cargo.jsonl'),
              studioPublication=ref(GATE), methodVerification=ref(verification_path), directHost=ref(direct_path), directBindings=ref(BASE/'direct-host-regression/bindings.json'),
              currentSourceBindings=len(binding['sourceHashes']), originalCases=8, rejectedMethodCorruptions=2,
              coverage=['Current compiler/SDK -> ordinary bundled Studio control -> fixed Worker -> real current Release native process publishes 32 voices, four resources and two buses.', 'Pause/resume preserves committed clock/session/source; UI/audio/mixed scene replacement publishes only the selected current family; stop retires publication.', 'Direct current host preserves immutable reusable payloads and public mutation isolation, ordered ticks, checkpoint restoration and confirmed native PID termination; 5000 snapshot pairs perform zero deep clones.'],
              inheritedMetadata='The unchanged original direct-host checker emits productChanged:true relative to its historical header optimization. It is retained verbatim; source hashes before/after this execution prove this continuation introduced no product edits.',
              scope='Actual Node control, Worker and native processes, with current private runtime/Player/UI executables. This does not start or validate the Electron renderer, physical audio device or window.',
              nativeOriginalRustSuite='NOT_RUN', physicalSecondOutput='DEFERRED_NOT_RUN', performanceQualification='NOT_RUN', productSourceChanged=False, qualification='NOT_RUN', formalAdmission=False,
              formalProgress=dict(accepted=33,total=48),
              next=['Current headless public SDK and control/worker functional slices are refreshed; separately admit affected actual renderer/device/window paths.', 'Implement v2 performance and memory profile evaluation with complete presented-frame GPU association and calibrated bounded retention.', 'Preserve second physical audio output deferral and all original failures/ignores.'])
record_path = BASE/'current-functional-record.json'
assert not record_path.exists()
record_path.write_text(json.dumps(record, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
status_path = ROOT/'docs/testing/R16-ACCEPTANCE-V2-STATUS.json'
before = status_path.read_bytes(); (BASE/'v2-status-before.json').write_bytes(before)
status = json.loads(before)
status['receipts']['currentStudioAudio'] = ref(record_path)
status['verification']['currentStudioAudioCases'] = 8
status['next'][1] = 'Current public compiler/SDK/package, source/MCP authoring, internal output and actual control/Worker/native process slices now have scoped evidence in currentPublicAudio/currentStudioAudio. Refresh remaining affected real renderer/device/window paths separately; these headless slices never qualify audible playback or whole tasks.'
status_path.write_text(json.dumps(status, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
verify(spec['protectedHashes'])
print(json.dumps(dict(record=str(record_path), cases=8, qualification='NOT_RUN', formalProgress='33/48')))
