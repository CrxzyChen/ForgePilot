"""Admit the complete ordinary Player loopback slice without task promotion."""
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
assert gate['status'] == 'PASS' and len(gate['cases']) == 5
assert gate['failures'] == gate['skips'] == gate['changedInputs'] == []
assert all(c['status'] == 'PASS' for c in gate['cases'])
verify({**gate['hashes'], **gate['artifactHashes']})
method_files = list(BASE.glob('verification-*/result.json'))
assert len(method_files) == 1
method = read(method_files[0])
assert method['status'] == 'PASS' and method['originalCaseAssertionsUnchanged'] and method['originalHelpersUnchanged']
assert method['diagnostics'] == method['lintExitCode'] == 0 and method['rejectedAssertionCorruptions'] == 2
verify({**method['hashes'], **method['artifactHashes']})
reports = []
for case in gate['cases']:
    report_path = Path(case['details']['report'])
    raw = read(report_path)
    assert raw['status'] == 'PASS' and len(raw['cases']) == 6
    assert raw['failures'] == raw['skips'] == []
    assert all(c['status'] == 'PASS' for c in raw['cases'])
    assert len(raw['loopback']['stages']) == 5
    assert raw['loopback']['ready']['endpointCount'] == 1
    reports.append(ref(report_path))
record = dict(identity='r16-current-player-loopback-record/1', status='CURRENT_RELEASE_PUBLIC_PLAYER_AND_DEFAULT_ENDPOINT_LOOPBACK_VERIFIED',
              gate=ref(GATE), methodVerification=ref(method_files[0]), rawReports=reports,
              originalGateCases=5, originalInnerCases=30, endpointStages=25,
              coverage=['Current private Release Player loads the original public audio/UI/mixed Project10 Player15 packages and mixed-family Player16 package.', 'Owned real windows and strict native-audio-device JSONL framing reject stale requests without changing generation; same-endpoint selection/recovery succeeds.', 'Explicit audio close preserves the running window; control EOF preserves playing audio until ordinary window shutdown; shutdown retires the owned windows.', 'Independent WASAPI endpoint observer captures five stages per case with unchanged four-tone gain and silence assertions. UI-only stays silent.'],
              dimensions=dict(functional='PASS_SCOPED', capacity='NOT_RUN', performance='NOT_RUN', diagnostic='CURRENT_DEFAULT_ENDPOINT_SIGNAL_OBSERVED'),
              scope='Current ordinary Player functional delivery only. Single default OS endpoint mix is not acoustic evidence, physical unplug, a second output, three-DPI combined load or memory/performance qualification.',
              productSourceChanged=False, qualification='NOT_RUN', physicalSecondOutput='DEFERRED_NOT_RUN', formalAdmission=False, formalProgress=dict(accepted=33, total=48))
record_path = BASE/'current-functional-record.json'
assert not record_path.exists()
record_path.write_text(json.dumps(record, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
status_path = ROOT/'docs/testing/R16-ACCEPTANCE-V2-STATUS.json'
before = status_path.read_bytes()
(BASE/'v2-status-before.json').write_bytes(before)
status = json.loads(before)
status['receipts']['currentPlayerLoopback'] = ref(record_path)
status['verification']['currentPlayerLoopbackGateCases'] = 5
status['verification']['currentPlayerLoopbackInnerCases'] = 30
status['verification']['currentPlayerLoopbackEndpointStages'] = 25
status['next'][1] = 'Current compiler/public SDK, control/Worker/native, real Electron Hook/default WebAudio, full ordinary Workbench and standalone Release Player/default endpoint loopback have scoped functional evidence. Reuse these unchanged slices; prioritize v2 retention/trend calibration, complete GPU frame association and capacity/performance qualification. They do not promote whole tasks.'
status_path.write_text(json.dumps(status, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(record=str(record_path), originalGateCases=5, innerCases=30, endpointStages=25, qualification='NOT_RUN', formalProgress='33/48')))
