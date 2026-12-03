"""Register the native mesh upload slice without admitting original round cases."""
import collections
import copy
import hashlib
import json
from pathlib import Path
import re
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r17-mesh-upload-events'


def sha(p):
    with Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def read(p):
    return json.loads(Path(p).read_text(encoding='utf8'))


def write(p, value):
    Path(p).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


def ref(p):
    p = Path(p).resolve()
    return {'path': p.relative_to(ROOT).as_posix(), 'sha256': sha(p)}


paths = {name: BASE / path / 'result.json' for name, path in {
    'fullPlayer': 'full-otkiy03z', 'actualGpu': 'gpu-ru6og6l_',
    'unchangedGpu': 'regression-6rewme_i', 'build': 'build-e3tblvlx',
    'ordinaryWindow': 'live-wzkna018', 'selectionAndControl9': 'baseline-l569ttjt',
    'dependencyGuardWrapper': 'guard-6rv0_rh0',
}.items()}
paths['dependencyGuard'] = ROOT / 'artifacts/r10-architecture/P68-01/run-J1ndU0/result.json'
bindings, records = {}, {}
for key, path in paths.items():
    d = read(path)
    assert d['status'] == 'PASS' and not d.get('changedInputs', [])
    assert not d.get('failures', []) and not d.get('skips', [])
    records[key] = d
    bindings[str(path)] = sha(path)
    for field in ['hashes', 'artifacts', 'artifactHashes', 'binaries']:
        for p, h in d.get(field, {}).items():
            assert sha(p) == h, (key, p)
            bindings[p] = h
    for case in d.get('cases', []):
        assert case['status'] in ['PASS', 'ok'] or case['status'].startswith('ignored'), (key, case)

full = records['fullPlayer']['cases']
counts = collections.Counter(c['status'].split(',')[0] for c in full)
assert counts == {'ok': 365, 'ignored': 123} and len(full) == 488
old_full = ROOT / 'artifacts/engine-functional/r17-static-upload-events/full-4a58gh5u/result.json'
old_cases = read(old_full)['cases']
new_map = {c['name']: c['status'] for c in full}
assert len(old_cases) == 484 and all(new_map[c['name']] == c['status'] for c in old_cases)
assert len(records['actualGpu']['cases']) == 1 and records['actualGpu']['cases'][0]['status'] == 'ok'
assert len(records['unchangedGpu']['cases']) == 5
assert all(c['status'] == 'PASS' for c in records['unchangedGpu']['cases'])
assert len(records['dependencyGuard']['cases']) == 4
assert all(c['status'] == 'PASS' for c in records['dependencyGuard']['cases'])
assert len(records['selectionAndControl9']['cases']) == 2
for c in records['selectionAndControl9']['cases']:
    assert c['exitCode'] == 0 and not c.get('terminatedByProbe') and not c['readerErrors']
    assert c['requests'][-1]['reply']['data']['teardownComplete']

live = records['ordinaryWindow']
assert len(live['samples']) == 512 and not live['forcedCleanup'] and live['exitCode'] == 0
assert not live['readerErrors'] and live['error'] is None
assert live['rows'][-1]['reply']['status'] == 'CLOSED' and live['rows'][-1]['reply']['data']['teardownComplete']
events = [e for s in live['samples'] for e in s['events']]
event_counts = collections.Counter(e['category'] for e in events)
assert event_counts == {'mesh-instance': 50, 'material-data-settings': 8}
assert sum(e['payloadBytes'] for e in events) == 7528
assert all(s['complete'] and s['unattributedEvents'] == 0 and s['omittedIdentityBindings'] == 0 for s in live['samples'])
fixture = BASE / 'fixture-o5y5UY/fixture.json'
for p, h in read(fixture)['hashes'].items():
    assert sha(p) == h, p

failures = {name: BASE / path / 'result.json' for name, path in {
    'beforeImplementation': 'baseline-ydw5m8ws', 'independentDeviceGenerationFixture': 'gpu-bdzf01v1',
    'insufficientMaterialSampling': 'live-tu7_0eyo',
}.items()}
for key, p in failures.items():
    assert read(p)['status'] == 'FAIL'
before = read(failures['beforeImplementation'])
assert [c['status'] for c in before['cases']] == ['FAIL', 'PASS']
assert before['cases'][0]['exitCode'] == 1 and before['cases'][1]['exitCode'] == 0
for original, snapshot in before['sourceSnapshots'].items():
    assert sha(snapshot) == before['hashes'][original]
# Existing protocol and material-binding test bodies remain byte-identical.
preserved = []
for name in ['player_control_stdio.rs', 'material_data_binding.rs', 'native_player_worker.rs']:
    original = str(ROOT / 'crates/player/src' / name)
    frozen = Path(before['sourceSnapshots'][original]).read_text(encoding='utf8')
    current = Path(original).read_text(encoding='utf8')
    tail = frozen[frozen.index('\n#[cfg(test)]'):]
    assert tail in current, name
    preserved.append(name)
worker_tests = ROOT / 'crates/player/src/native_player_worker_save_test.rs'
assert sha(worker_tests) == before['hashes'][str(worker_tests)]
failed_gpu = BASE / 'gpu-bdzf01v1/pre-fix-mesh_upload_events_tests.rs'
assert sha(failed_gpu) == read(failures['independentDeviceGenerationFixture'])['hashes'][str(ROOT / 'crates/player/src/mesh_upload_events_tests.rs')]
old_checker = BASE / 'live-tu7_0eyo/pre-fix-live.py'
failed_live = read(failures['insufficientMaterialSampling'])
assert sha(old_checker) == failed_live['hashes'][str(ROOT / 'scripts/engine/check-r17-mesh-upload-live.py')]
expected = old_checker.read_text(encoding='utf8').replace('range(128)', 'range(512)').replace("ROOT / 'docs/design/R17-MESH-UPLOAD-EVENTS-v1.json',", "ROOT / 'docs/design/R17-MESH-UPLOAD-EVENTS-v1.json', ROOT / 'docs/design/R17-MESH-UPLOAD-SAMPLING-v2.json',")
assert expected == (ROOT / 'scripts/engine/check-r17-mesh-upload-live.py').read_text(encoding='utf8')

prior_path = ROOT / 'artifacts/engine-functional/r17-static-mesh-workbench/mesh-audit-x0n8lp7f/audit.json'
prior = read(prior_path)
for p, h in prior['protected'].items():
    assert sha(p) == h, p
contracts = [ROOT / 'docs/design/R17-MESH-UPLOAD-EVENTS-v1.json', ROOT / 'docs/design/R17-MESH-UPLOAD-SAMPLING-v2.json']
limits = [
    'Native control10 only. Studio currently selects control9; host/MCP/GUI mesh event delivery and navigation remain NOT_IMPLEMENTED.',
    'CPU upload calls and changed final output fields are measured; GPU completion and unique authored causes are not. Shared settings record dependencies without claiming a unique draw. Transform/constraint/attachment and imported-part contributors remain unresolved.',
    'Offscreen GPU test uses controlled source metadata and a controlled same-owner device-generation replacement; physical device-loss recovery is not established by that test. The separate ordinary window proves compiler-indexed source/object/component delivery.',
    'Explicit full suite365pass/123ignored;6 relevant ignored GPU tests separately executed with no skip. Remaining117 device/fixture ignores are unaccepted. No new memory, observer overhead, latency or full workload qualification.',
    'Controller palettes/dynamic geometry, internal/default/UI and other uploads, complete cost attribution, R16 memory/integration/audio and R18 qualification remain pending. Second physical audio output remains deferred. Formal33/48 and original R17 cases remain unchanged.'
]
out = Path(tempfile.mkdtemp(prefix='native-audit-', dir=BASE))
docs = [ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json', ROOT / 'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json', ROOT / 'docs/ENGINE-FRAMEWORK-WORKFLOW.md']
status, assembly = map(read, docs[:2])
before_status, before_assembly = copy.deepcopy(status), copy.deepcopy(assembly)
assert 'currentNativeMeshUploadEvents' not in status
for p in docs:
    (out / ('before-' + p.name)).write_bytes(p.read_bytes())
audit = {'identity': 'r17-native-mesh-upload-events-audit/1', 'status': 'SCOPED_NATIVE_MESH_UPLOAD_CALLS_VERIFIED',
         'prior': ref(prior_path), 'contracts': list(map(ref, contracts)), 'fixture': ref(fixture),
         'evidence': {key: ref(p) for key, p in paths.items()}, 'failures': {key: ref(p) for key, p in failures.items()},
         'failureNotes': ['Before binary rejectedcontrol10; the mislabeledcontrol8 row in that historical record actually selectedcontrol9 and passed, as shown by arguments/replies. The later checker fixes its label.',
                          'GPU failure was an invalid fixture expectation that independent offscreen renderers have different initial generations. Corrected to model the explicit same-owner increment used by device_recovery, with physical-loss scope excluded.',
                          'Initial128read ordinary window captured30mesh/0material events and failed coverage. Its owned child was force-cleaned, not counted as normal close. Frozen samplingv2 then used ordinary five-phase5tick changes and fixed512reads with all assertions preserved.',
                          'Initial cargo check during an incomplete edit found the missing module registration after a Python default-GBK read failed. UTF8 registration fixed it; final check/build/full tests pass.'],
         'originalTests': {'historicalRecord': ref(old_full), 'identitiesAndStatusesPreserved': 484, 'newTests': 4, 'frozenTestBodiesUnchanged': preserved, 'newFixtureFailureSource': ref(failed_gpu), 'preservedLiveAssertions': ref(old_checker)},
         'counts': {'playerPassed':365, 'playerIgnored':123, 'separatelyExecutedGpuTests':6, 'remainingIgnoredUnaccepted':117, 'ordinaryReads':512, 'meshInstanceEvents':50, 'materialSettingsEvents':8, 'actualUploadBytes':7528, 'normalWindowCloses':3, 'dependencyGuard':4},
         'dimensions': {'functionalSafety':'PASS_SCOPED_NATIVE_PROTOCOL_AND_CALLS', 'capacity':'BOUNDED_EVENT_METADATA_NOT_FULL_PROCESS_OR_WORKLOAD', 'performanceQualification':'NOT_RUN', 'diagnostics':'ACTUAL_CPU_CALLS_WITH_SEMANTIC_IDENTITIES_NOT_CAUSAL_PROOF'},
         'visualInspection':'128px observed GPU image inspected; GPU assertions compare exact observer-on/off PNG bytes and upload work.',
         'checks':[{'command':'cargo check --locked -p ai-game-player --bin ai-game-player','exitCode':0,'evidenceKind':'EXEC_TOOL_TRANSCRIPT'}, {'command':'node node_modules/oxlint/bin/oxlint scripts/engine/prepare-r17-mesh-upload-fixture.mjs','exitCode':0,'evidenceKind':'EXEC_TOOL_TRANSCRIPT'}],
         'hashes':bindings, 'protected':prior['protected'], 'recorder':ref(Path(__file__)), 'limitations':limits, 'qualification':'NOT_RUN', 'formalAdmission':False}
write(out / 'audit.json', audit)
entry = {'status':audit['status'], 'contracts':audit['contracts'], 'audit':ref(out / 'audit.json'), 'implementation':'NATIVE_CONTROL10_MESH_INSTANCE_AND_SHARED_SETTINGS_ACTUAL_CALLS', 'remaining':limits, 'qualification':'NOT_RUN', 'formalAdmission':False}
status['currentNativeMeshUploadEvents'] = entry
assembly['references']['nativeMeshUploadEvents'] = entry
note = '原生control10网格上传链路已通过：真实调用记录148字节实例输出和16字节共享材质设置；编译器登记的普通SDK项目固定512读得到50+8次实际调用，共7528字节，来源/组件/资源哈希、继承操作和正常关闭均验证。全Player365通过123显式忽略，原484身份及结果保留；另行执行6项相关GPU测试通过，117忽略仍不验收。首轮GPU夹具代号错误及128读漏材质的失败完整保留，修正限定夹具/采样而未放宽调用与定位断言。宿主/MCP/GUI网格交付、其余上传分类及数值资格仍待完成，正式33/48不变。'
assembly['remainingWork']['system-resource-cost-attribution'] += ' ' + note
for case in assembly['cases']:
    if case['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:
        case['reconciliation'] += ' ' + note
status['next'] = '继续为已验证的原生网格实例/共享材质上传实现版本化宿主/MCP/GUI交付与定位，然后补齐控制器/动态几何、内部/UI等上传归因和完整性能资格。R16依赖、第二真实音频暂缓及R18门槛维持，不将局部原生通过提升为原案例或整轮通过。'
write(docs[1], assembly)
status['currentOriginalCaseAssembly']['sha256'] = sha(docs[1])
write(docs[0], status)
heading, newline, rest = docs[2].read_text(encoding='utf8').partition('\n')
docs[2].write_text(heading + newline + '\n2026-10-13 R17原生网格上传：' + note + ' 见[独立审核](../' + (out / 'audit.json').relative_to(ROOT).as_posix() + ')。\n' + rest, encoding='utf8', newline='\n')
actual, mapped = map(read, docs[:2])
actual.pop('currentNativeMeshUploadEvents')
for key in ['next','currentOriginalCaseAssembly']:
    actual[key] = before_status[key]
assert actual == before_status
mapped['references'].pop('nativeMeshUploadEvents')
mapped['remainingWork'] = before_assembly['remainingWork']
for case, old in zip(mapped['cases'], before_assembly['cases'], strict=True):
    if case['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:
        assert case['reconciliation'] == old['reconciliation'] + ' ' + note
        case['reconciliation'] = old['reconciliation']
assert mapped == before_assembly
for p, h in prior['protected'].items():
    assert sha(p) == h
write(out / 'registration.json', {'audit':entry['audit'], 'docs':{str(p):sha(p) for p in docs}, 'protected':prior['protected'], 'qualification':'NOT_RUN', 'formalAdmission':False})
print(json.dumps({'audit':entry['audit'], 'status':entry['status'], 'counts':audit['counts']}))
