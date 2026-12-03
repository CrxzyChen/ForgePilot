"""Audit complete named-body outcomes; preserve strict failures rather than promote numeric subsets."""
import hashlib
import json
from pathlib import Path
import re
import sys
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
out = Path(sys.argv[1]).resolve(); assert out.is_relative_to(ROOT / 'artifacts/engine-functional/r16-color-candidate-native')
read = lambda p: json.loads(Path(p).read_text(encoding='utf8')); policy = read(out / 'contract.json'); receipt = read(out / 'result.json'); hashes = {}

def digest(p):
    with Path(p).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()

def bind(p, h=None):
    p = str(Path(p).resolve()); h = digest(p) if h is None else h; assert digest(p) == h, p
    assert p not in hashes or hashes[p] == h; hashes[p] = h

def compare(a, b, size):
    bind(a); bind(b); a, b = Image.open(a).convert('RGBA'), Image.open(b).convert('RGBA'); assert a.size == b.size == size
    a, b = a.tobytes(), b.tobytes(); delta = [abs(x - y) for x, y in zip(a, b)]
    return dict(differingPixels=sum(a[i:i + 4] != b[i:i + 4] for i in range(0, len(a), 4)), maximumByteDelta=max(delta), mean=sum(delta) / len(delta), fractionOverTwo=sum(d > 2 for d in delta) / len(delta))

for key in ['hashes', 'artifactHashes']:
    for p, h in receipt[key].items(): bind(p, h)
bind(out / 'result.json')
assert receipt['status'] == 'COMPLETE_PRIVATE_ORIGINAL_BODY_OUTCOMES_RECORDED' and not receipt['changedInputs']
assert receipt['candidateOriginalBodyExecutions'] == 4 and receipt['currentProductOriginalExecutions'] == 0
assert receipt['productSourceChanged'] is False and receipt['productCorrectionAdopted'] is False and receipt['originalOraclesTolerancesAndBudgetsChanged'] is False
compiler = read(Path(policy['reusedCompilerOutcome'])); assert compiler['exitCode'] == 0 and not compiler['timedOut']
proof = read(out / 'test-list-identity-proof.json'); assert proof['originalTestIdentities'] == 412 and proof['originalIgnoredIdentities'] == 110
assert proof['lists']['product-all'] == proof['lists']['candidate-all'] and proof['lists']['product-ignored'] == proof['lists']['candidate-ignored']
assert policy['compileEnvironment']=={'CARGO_MANIFEST_DIR':str(ROOT/'crates/player')}
for item in policy['privateCandidateCopies']: assert digest(item['source'])==digest(item['copy'])==item['sha256']
scope=read(out/'inventory-scope-correction.json');assert scope['status']=='FROZEN_BEFORE_NAMED_NATIVE_EXECUTION' and scope['namedNativeActorsBeforeCorrection']==0
for p,h in scope['hashes'].items():bind(p,h)
for item in policy['testSources'].values(): assert digest(item['source']) == digest(item['copy']) == item['sha256']
for item in policy['neutralCopies']: assert digest(item['source']) == digest(item['copy']) == item['sha256']
outcomes = []; contexts = 0
for actor, item in zip(receipt['actors'], policy['actors']):
    folder = Path(item['folder']); assert actor == read(folder / 'outcome.json')
    command = [policy['executable'], '--exact', item['id'], '--ignored', '--nocapture', '--test-threads=1']
    assert actor['command'] == command and read(folder / 'started.json') == dict(id=item['id'], pid=actor['pid'], command=command)
    assert actor['selectedEnvironment'] == item['environment'] and actor['selectedEnvironment']['R16_PRIVATE_COST'] == '0'
    assert actor['diagnosticOnly'] and actor['currentProductOriginalExecution'] is False and not actor['timedOut'] and actor['hardwareAdapterAccepted']
    text = (folder / 'stdout.txt').read_text(encoding='utf8'); stderr = (folder / 'stderr.txt').read_text(encoding='utf8')
    assert text.count('running 1 test') == text.count('test ' + item['id'] + ' ... ') == 1
    passed = actor['nativeHarnessStatus'] == 'PASS'; assert passed == (actor['exitCode'] == 0)
    summary = r'test result: ok\. 1 passed; 0 failed; 0 ignored; 0 measured; 411 filtered out;' if passed else r'test result: FAILED\. 0 passed; 1 failed; 0 ignored; 0 measured; 411 filtered out;'
    assert re.search(summary, text)
    actual = [s for s in stderr.splitlines() if s.startswith('animation-profile-adapter ')]
    assert actual == actor['actualAdapterRaw'] and all(item['expectedAdapter'] in s and 'backend: Vulkan' in s for s in actual); contexts += len(actual)
    measured = []
    if actor['case'] == 'morph':
        for name in ['rest', 'morph-motion', 'expression-blink', 'expression-smile', 'expression-jaw-open']:
            p = folder / ('native-' + name + '.png')
            if p.is_file(): measured.append(dict(name=name, **compare(p, folder / (name + '.png'), (640, 480))))
        for a, b in [('seek', 'rest'), ('override', 'morph-motion'), ('rebuilt', 'morph-motion')]:
            assert compare(folder / ('native-' + a + '.png'), folder / ('native-' + b + '.png'), (640, 480))['differingPixels'] == 0
        if passed:
            report = read(folder / 'native-result.json'); assert report['passed'] and report['motionPixels'] > 100 and report['seekExact'] and report['overrideExact'] and report['rebuildExact'] and report['staleRejected']
            assert len(report['expressions']) == 3 and len(measured) == 5 and len(actual) == 13
            assert all(r['mean'] <= .1 and r['fractionOverTwo'] <= .005 for r in measured)
        else: assert not (folder / 'native-result.json').exists() and 'panicked at' in stderr
    else:
        for i in range(3):
            p = folder / 'native' / f'case-{i}.png'
            if p.exists(): measured.append(dict(case=i, **compare(p, folder / 'baseline' / f'case-{i}.png', (1280, 720))))
        if passed: assert len(measured) == 3 and all(r['differingPixels'] == 0 for r in measured) and (folder / 'native/node.json').exists()
        else: assert 'panicked at' in stderr and not (folder / 'native/node.json').exists()
    outcomes.append(dict(gpu=actor['gpu'], case=actor['case'], id=actor['id'], nativeStatus=actor['nativeHarnessStatus'], gpuContexts=len(actual), measurements=measured,
        completeOriginalBodyPassed=passed, currentProductOriginalExecution=False, failureLocation=[s for s in stderr.splitlines() if 'panicked at' in s]))
result = dict(identity='r16-private-color-candidate-original-body-audit/1', status='PASS_PRIVATE_ORIGINAL_BODY_OUTCOME_AUDIT_ONLY',
    cases=[dict(id=k, status='PASS') for k in ['unchanged-original-test-bodies-and-golden-bytes', 'same-412-compiled-tests-and110-compiled-ignored-identities', 'four-terminal-exact-named-body-executions', 'actual-hardware-and-complete-harness-outcomes', 'independent-pixels-and-preserved-native-failures']],
    hashes=hashes, changedInputs=[], failures=[], skips=[], actors=receipt['actors'], outcomes=outcomes, candidateOriginalBodyExecutions=4, currentProductOriginalExecutions=0,
    diagnosticGpuContexts=contexts, originalTestIdentities=412, originalIgnoredIdentities=110, originalOraclesTolerancesAndBudgetsChanged=False,
    candidateCompleteNativePassCount=sum(o['completeOriginalBodyPassed'] for o in outcomes), productSourceChanged=False, productCorrectionAdopted=False,
    currentProductSelectedOriginalOutcomesChanged=False, publicProjectSdkAdmission=False, actualPresentedFrames='NOT_RUN', StudioMemoryLeakRootCause='UNRESOLVED',
    qualification='NOT_RUN', formalAdmission=False, scope=policy['scope'])
with (out / 'audit-result.json').open('x', encoding='utf8') as stream: json.dump(result, stream, indent=2)
print(json.dumps(dict(status=result['status'], originalBodyOutcomes=outcomes, contexts=contexts)))
