"""Bind the affected native/Studio regression to one private candidate, without promotion."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import psutil

ROOT = Path(__file__).resolve().parents[2]


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def ref(path):
    return dict(path=str(Path(path).resolve()), sha256=sha(path))


def write(path, value):
    with Path(path).open('x', encoding='utf8') as stream:
        json.dump(value, stream, ensure_ascii=False, indent=2)


manifest_path, build_path, headless_path, pose_path = map(Path, sys.argv[1:5])
manifest, build = read(manifest_path), read(build_path)
assert set(manifest) == {'2d', '3d', 'mixed'}
assert build['status'] == 'PASS_CURRENT_PRIVATE_RELEASE_BUILD_ONLY'
bindings = {}


def bind(source):
    for path, digest in source.items():
        path = str(Path(path).resolve())
        if path in bindings:
            assert bindings[path] == digest, path
        else:
            assert sha(path) == digest, path
            bindings[path] = digest


def gate(path, expected):
    result = read(path)
    assert result['status'] == 'PASS'
    assert not result['failures'] and not result['skips'] and not result['changedInputs']
    assert {case['id'] for case in result['cases']} == set(expected)
    assert len(result['cases']) == len(expected)
    assert all(case['status'] == 'PASS' for case in result['cases'])
    bind(result['hashes']); bind(result['artifactHashes'])
    bind({str(path): sha(path)})
    return result


bind(build['sourceHashes']); bind(build['protectedHashes'])
bind({item['path']: item['sha256'] for item in build['executables']})
headless = gate(headless_path, ['2d', '3d', 'mixed'])
for executable in build['executables']:
    assert headless['hashes'][executable['path']] == executable['sha256']
for case in headless['cases']:
    details = case['details']
    assert details['components'] == {'2d': 2378, '3d': 3926, 'mixed': 3930}[case['id']]
    assert details['ticksPerPath'] == 144 and details['inputsPerPath'] == 143
    assert details['paths'] == 2
    assert all(details[k] for k in ['normalPlayerExit', 'nativeOwnerRetired', 'ordinaryReleaseBuild', 'sourceUnavailablePortable'])
pose = gate(pose_path, ['installed-release-runtime-default-decoder-and-public-reference-normal-retirement'])
runtime_binary = next(item for item in build['executables'] if item['name'] == 'game-runtime')
assert pose['hashes'][runtime_binary['path']] == runtime_binary['sha256']
details = pose['cases'][0]['details']
assert (details['authoritativeTicks'], details['decodedPackets'], details['actors'], details['copiedBytes']) == (16, 17, 32, 0)
assert details['referenceTicks'] == [0, 16] and all(value == 0 for value in details['retired'].values())
rows = []
for preset, item in manifest.items():
    prepared_path, observations_path = Path(item['prepared']), Path(item['observations'])
    prepared, observations = read(prepared_path), read(observations_path)
    window_gate = read(item['gate'])
    assert len(window_gate['cases']) == 1
    gate(Path(item['gate']), [window_gate['cases'][0]['id']])
    phase_path, renderer_path = prepared_path.parent/'review.json', prepared_path.parent/'renderer-review.json'
    phase, renderer = read(phase_path), read(renderer_path)
    for source in [prepared['bindings'], phase['bindings'], renderer['bindings']]:
        bind(source)
    assert phase['status'] == renderer['status'] == 'VERIFIED_DIAGNOSTIC_ONLY'
    assert phase['functionalRecoveryEvents'] == renderer['recoveries'] == 5
    assert phase['normalExit'] and renderer['sourcePreserved']
    assert len(observations['rows']) == 1
    execution = observations['rows'][0]
    assert execution['preset'] == preset and execution['status'] == 'PASS' and execution['sourcePreserved']
    assert execution['applicationExit'] == {'code': 0, 'signal': None}
    assert execution['allObservedRetirement']['alive'] == execution['nativeRetirement']['alive'] == []
    assert execution['geometry']['status'] == 'ACTUAL_WINDOW'
    assert execution['geometry']['contentBounds']['width'] == 1280 and execution['geometry']['contentBounds']['height'] == 720
    assert [event['kind'] for event in execution['events']] == ['project-reopen', 'resource-revision', 'source-revision', 'webgl-context-rebuild', 'seed-and-replay']
    assert all(event['status'] == 'PASS' for event in execution['events'])
    assert prepared['currentNativeBuild'] == ref(build_path)
    replacements = prepared['currentNativeReplacements']
    assert len(replacements) == 2
    assert {(r['releaseBinding']['name'], r['afterSha256']) for r in replacements} == {(r['name'], r['sha256']) for r in build['executables']}
    runtime = next(r for r in replacements if r['releaseBinding']['name'] == 'game-runtime')
    assert sha(runtime['target']) == runtime['afterSha256']
    samples_path = observations_path.parent/preset/'samples.jsonl'
    assert window_gate['artifactHashes'][str(samples_path.resolve())] == sha(samples_path)
    samples = [json.loads(line) for line in samples_path.read_text().splitlines()]
    assert len(samples) == execution['samples'] == 12
    native = set()
    for sample in samples:
        for process in sample['processes']['processes']:
            if process['status'] == 'MEASURED' and process['name'].lower() == 'game-runtime.exe':
                assert Path(process['executable']).resolve() == Path(runtime['target']).resolve()
                native.add((process['pid'], process['birth']))
    assert native
    retirement_path = observations_path.parent/preset/'all-observed-retired-identities.json'
    identities = read(retirement_path)
    assert window_gate['artifactHashes'][str(retirement_path.resolve())] == sha(retirement_path)
    assert native.issubset({(r['pid'], r['birth']) for r in identities})
    for owner in identities:
        try:
            process = psutil.Process(owner['pid'])
            assert process.create_time() != owner['birth'] or not process.is_running(), owner
        except psutil.NoSuchProcess:
            pass
    bind({str(p): sha(p) for p in [prepared_path, observations_path, phase_path, renderer_path, samples_path, retirement_path]})
    rows.append(dict(preset=preset, observations=ref(observations_path), gate=ref(item['gate']),
                     phase=ref(phase_path), renderer=ref(renderer_path), recoveries=5,
                     normalExit=True, sourcePreserved=True, retiredOwners=len(identities),
                     observedRuntimeIdentities=len(native), endImage=execution['endImage']))

protected = read(ROOT/'artifacts/engine-functional/r18-ik-matrix-workspace/review-_2fxi8o7/registration.json')['protected']
bind({str(ROOT/p): h for p, h in protected.items()})
bind({str(p): sha(p) for p in [Path(__file__), manifest_path, build_path, ROOT/'docs/testing/R18-IK-CANDIDATE-INTEGRATION-v1.json']})
out = Path(tempfile.mkdtemp(prefix='verified-', dir=ROOT/'artifacts/engine-functional/r18-ik-candidate-windows'))
next_action = ('Current IK runtime/Player pair has passed complete component parity, installed pose decoding and three Studio window recovery paths. '
               'Next close current-source functional applicability for P89-02-C1 using the existing 20 original-case assemblies and affected-change evidence; '
               'identify missing assertions before rerunning anything. Performance remains a separate delivery requirement: use existing profiles to resolve '
               'dominant default-chain work, complete independent memory calibration and full720p/frame/input/observer qualification. '
               'Do not repeat unchanged duration matrices, replace UI transport, or restart deferred GPU/audio capture.')
record = dict(identity='r18-ik-candidate-integration-review/1', status='VERIFIED_CURRENT_IK_CANDIDATE_AFFECTED_PATHS',
              build=ref(build_path), headless=ref(headless_path), defaultPose=ref(pose_path), rows=rows,
              recoveries=15, normalWindowExits=3, retiredWindowOwners=sum(r['retiredOwners'] for r in rows),
              bindings=bindings, qualification='NOT_RUN', formalAdmission=False, originalCasesCompleted=[],
              formalProgress='33/48', r17ScopedCriteria=22, r18ScopedCriteria=17,
              scope='Same current Release native pair; original 3preset component/source-isolation assertions, full32actor default decoder and affected Studio window recovery. Studio bundles are byte-identical to verified post-port bundles. Other native helpers retain development builds.',
              limits=['Studio1280x720 client is not a720p game viewport.', 'Short integration and diagnostic probes do not renew historical long-duration evidence or qualify fullframe/input/GPU/memory.', 'Standalone Player headless parity is not a standalone Player window test.'],
              nextAction=next_action)
write(out/'record.json', record)
entry = {**ref(out/'record.json'), **{key: record[key] for key in ['status', 'build', 'recoveries', 'normalWindowExits', 'retiredWindowOwners', 'scope', 'limits', 'qualification', 'formalAdmission']}}
entry.update(normalExits=3, retiredOwners=record['retiredWindowOwners'])
paths = [ROOT/'docs/testing/ENGINE-DELIVERY-QUEUE-v1.json', ROOT/'docs/testing/R18-INDEPENDENT-CONSTRUCTION-STATUS.json']
for path in paths:
    original = path.read_bytes(); data = read(path)
    counters = {key: data.get(key) for key in ['formalProgress', 'currentOriginalCriteriaSummary', 'originalCases']}
    data['currentIkCandidateIntegration'] = entry
    data['previousStudioCandidateApplicability'] = data.get('currentStudioCandidateApplicability')
    data['currentStudioCandidateApplicability'] = entry
    if 'deliveryFocus' in data:
        focus, closure = data['deliveryFocus'], data['deliveryClosure']
        assert focus['formalProgress']['accepted'] == 33
        assert focus['r17ExecutedOriginalCriteria'] == 22 and focus['r18ExecutedOriginalCriteria'] == 17
        focus['nextAction'] = closure['nextExecutable'] = next_action
        focus['newProductImplementationThisReview'] = False
        priority_ids = ['original-case-closure', 'studio-frame-commit-association', 'bounded-memory-qualification',
                        'r18-executable-contract-and-baseline', 'r18-integrated-journey-and-qualification', 'r16-external-completion']
        assert {item['id'] for item in data['queue']} == set(priority_ids)
        indexed = {item['id']: item for item in data['queue']}
        for priority, identity in enumerate(priority_ids):
            indexed[identity]['priority'] = priority
        indexed['original-case-closure']['firstAction'] = next_action
        indexed['studio-frame-commit-association']['firstAction'] = 'Use the current candidate and existing complete-chain profiles to address dominant work. The paired UI transport probe found no material benefit; do not replace transport or remove paint ACK. Full720p/frame/input/observer qualification remains open.'
        data['queue'] = [indexed[identity] for identity in priority_ids]
        focus['priorityOrder'].insert(0, dict(order=0, deliverable='关闭当前候选的受影响整轮功能案例',
                                            cases=['P89-02-C1'], state='CURRENT_APPLICABILITY_RECONCILIATION',
                                            missingDevelopment='核对20个原案例与后续源码变更，复用仍适用的功能/负例/生命周期证据，只补缺失断言。',
                                            stopCondition='当前候选覆盖全部原功能断言且零必测失败/忽略；数值资格和正式R16依赖另计。'))
        for order, item in enumerate(focus['priorityOrder'], 1):
            item['order'] = order
        closure['executionPriority'][0]['current'] = 'Current IK Release pair integrated and verified:3preset component parity,17fullpose packets,15Studio recoveries,3normal window exits. Full original observer/default-path qualification remains open.'
        closure['executionPriority'][0]['executionStatus'] = 'COMPLETED_SCOPED_NOT_FORMAL_ACCEPTANCE'
        closure['remainingProductWork'][0].update(state='VERIFIED_CURRENT_IK_CANDIDATE_AFFECTED_PATHS', note=record['scope'])
    else:
        assert data['currentOriginalCriteriaSummary']['executedOriginalCriteria'] == 17
    assert all(data.get(key) == value for key, value in counters.items())
    (out/('before-'+path.name)).write_bytes(original)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
for path, digest in protected.items():
    assert sha(ROOT/path) == digest, path
write(out/'registration.json', dict(status='REGISTERED_AFFECTED_INTEGRATION_ONLY', record=ref(out/'record.json'),
                                   modified={str(p): sha(p) for p in paths}, protected=protected,
                                   formalProgress='33/48', r17ScopedCriteria=22, r18ScopedCriteria=17))
print(json.dumps(dict(record=ref(out/'record.json'), recoveries=15, retiredOwners=record['retiredWindowOwners'], formalProgress='33/48')))
