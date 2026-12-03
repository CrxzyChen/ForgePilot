"""Record current public audio slices without reclassifying historical/device cases."""
import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASE = Path(sys.argv[1]).resolve()
DELIVERY = Path(sys.argv[2]).resolve()
def read(p): return json.loads((ROOT / p).read_text(encoding='utf8'))
def sha(p):
    with (ROOT / p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()
def ref(p): return dict(path=str(p), sha256=sha(p))
def verify(data):
    for key in ['hashes', 'artifactHashes']:
        for p, h in data.get(key, {}).items(): assert sha(p) == h, p
def gate(p, count):
    d = read(p)
    assert d['status'] == 'PASS' and len(d['cases']) == count
    assert all(c['status'] == 'PASS' for c in d['cases'])
    assert d['failures'] == d['skips'] == d['changedInputs'] == []
    verify(d)
    return dict(**ref(p), scope=d['scope'], cases=[dict(id=c['id'], status=c['status']) for c in d['cases']])

spec = read(BASE / 'contract.json')
binding = read(BASE / 'build-binding.json')
outcome = read(BASE / 'build-outcome.json')
assert outcome['status'] == 'TERMINAL' and outcome['exitCode'] == 0
assert binding['sourceHashes'] == spec['sourceHashes']
for p, h in {**binding['sourceHashes'], **spec['protectedHashes']}.items(): assert sha(p) == h, p
assert sha(binding['executable']) == binding['executableSha256']
rows = [json.loads(line) for line in (BASE / 'cargo.jsonl').read_text(encoding='utf8').splitlines()]
assert [r['success'] for r in rows if r['reason'] == 'build-finished'] == [True]
players = [r for r in rows if r['reason'] == 'compiler-artifact' and r.get('executable') and r['target']['name'] == 'ai-game-player']
assert len(players) == 1 and players[0]['fresh'] is False and players[0]['profile'] == binding['compilerProfile']
method = BASE / 'verification-dKHqf9/method-verification.json'
validation = read(method)
assert validation['status'] == 'PASS' and validation['diagnostics'] == validation['lintExitCode'] == 0
assert validation['originalCaseBodiesByteIdentical'] and validation['rejectedAssertionCorruptions'] == 2
verify(validation)
support = dict(
    publicDelivery=gate(DELIVERY, 6),
    output=gate('artifacts/engine-functional/R16/audio2-output/run-rWxz6K/result.json', 11),
    authoring=gate('artifacts/engine-functional/R16/public-audio2-authoring/run-UEBntF/result.json', 3),
    method=ref(method))
delivery = read(DELIVERY)
negative_counts = {c['id']: len(c['details'].get('attempts', c['details'].get('cases', []))) for c in delivery['cases'] if 'negative' in c['id']}
assert negative_counts['ordinary-source-negative-selection-and-binding-matrix'] == 6
record = dict(identity='r16-current-public-audio/1', status='CURRENT_SCOPED_FUNCTIONAL_EVIDENCE_RECORDED',
              build=ref(BASE / 'build-binding.json'), buildContract=ref(BASE / 'contract.json'), buildOutcome=ref(BASE / 'build-outcome.json'), compilerOutput=ref(BASE / 'cargo.jsonl'),
              sourceBindings=len(binding['sourceHashes']), verification=support, negativeCounts=negative_counts,
              preservedMethodFailures=[ref(BASE / 'method-verification.json'), ref(BASE / 'verification-bTQCxm/method-verification.json')],
              methodCorrection='Generated artifact collector passed the TypeScript program check. Oxlint automatic project discovery did not include that directory; a private adjacent tsconfig extends the unchanged repository settings. Original failure logs are retained, original test assertions are byte-identical, and both assertion corruption controls reject.',
              mapsTo=['P85-02-C1', 'P85-02-C2', 'P86-01-C1'],
              scope='Twenty executed original cases across current compiler/installed SDK/Release package verification, guest ticks, internal output with injected device, real source/MCP approval and checkpoint restoration. Public package tests cover audio-only, UI-only, mixed and inactive scene catalogs.',
              limits=['No physical playback or distinct second output; injected-device semantics do not establish audible output.', 'No live Studio/Player window, complete GPU timing, numeric observer neutrality, current v2 performance or memory qualification.', 'Private Release compilation is not the original Rust regression suite; old Rust ignores and original failed receipts remain unaccepted.'],
              productSourceChanged=False, windowsOrDevicesStarted=False, publicBinariesReplaced=False, qualification='NOT_RUN', formalAdmission=False,
              formalProgress=dict(accepted=33, total=48), next=['Connect these current scoped receipts to a v2 functional coverage profile without inheriting whole-task PASS.', 'Refresh remaining genuinely affected live host paths and collect missing performance/retention/GPU dimensions under frozen profiles.', 'Keep distinct physical second output DEFERRED_NOT_RUN.'])
path = BASE / 'current-functional-record.json'
assert not path.exists(), 'Already recorded'
path.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
status_path = ROOT / 'docs/testing/R16-ACCEPTANCE-V2-STATUS.json'
before = status_path.read_bytes(); (BASE / 'v2-status-before.json').write_bytes(before)
status = json.loads(before)
status['receipts']['currentPublicAudio'] = ref(path)
status['verification']['currentPublicAudioCases'] = 20
status['next'][1] = 'Current audio compiler, six original public Release SDK/package cases, eleven internal output cases and three actual source/MCP authoring/restore cases now have refreshed scoped evidence. See currentPublicAudio; retain historical failures and refresh remaining actually affected live host paths without inferring device or full task qualification.'
status_path.write_text(json.dumps(status, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
assert all(sha(p) == h for p, h in spec['protectedHashes'].items())
print(json.dumps(dict(record=str(path), originalCases=20, negativeCounts=negative_counts, qualification='NOT_RUN', formalProgress='33/48')))
