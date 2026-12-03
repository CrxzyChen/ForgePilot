"""Record collector readiness and actual missing hardware; never promote C3."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-two-device-studio'
bindings = {}


def sha(path):
    with (ROOT / path).resolve().open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def read(path):
    path = (ROOT / path).resolve()
    bindings[str(path)] = sha(path)
    return json.loads(path.read_text(encoding='utf8'))


def receipt(path, status):
    data = read(path)
    assert data['status'] == status and not data.get('changedInputs') and not data.get('skips')
    for field in ['hashes', 'artifactHashes']:
        for item, expected in data.get(field, {}).items():
            assert sha(item) == expected, item
            bindings[str((ROOT / item).resolve())] = expected
    return data


def write(path, value):
    (ROOT / path).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


def main():
    method_path = BASE / 'prepared-4x_rkfz4/method.json'
    method = read(method_path)
    assert method['identity'] == 'r16-two-device-studio-journey/3'
    for item, expected in method['hashes'].items():
        assert sha(item) == expected
        bindings[item] = expected
    assert sha(method['generated']) == method['generatedSha256']
    bind_generated = Path(method['generated']).read_text(encoding='utf8')
    restored = bind_generated
    for patch in reversed(method['patches']):
        assert restored.count(patch['replacement']) == 1
        restored = restored.replace(patch['replacement'], patch['original'])
    contract = read(method['contract'])
    assert restored == (ROOT / contract['baseHelper']).read_text(encoding='utf8')
    inventory_path = 'artifacts/engine-functional/R16/two-device-studio-inventory/run-EqeiRj/result.json'
    preflight_path = 'artifacts/engine-functional/R16/two-device-studio-journey/run-zOTWU6/result.json'
    inventory = receipt(inventory_path, 'PASS')
    preflight = receipt(preflight_path, 'FAIL')
    raw = read(inventory['cases'][0]['details']['result'])
    assert raw['endpointCount'] == 1 and raw['contextsCreated'] == raw['starts'] == raw['decodes'] == 0
    assert raw['physicalJourney'] == 'NOT_RUN'
    raw_paths = [p for p in preflight['artifactHashes'] if p.endswith('result.json')]
    assert len(raw_paths) == 1
    missing = read(raw_paths[0])
    assert missing['error'] == 'Error: DEVICE_TWO_REQUIRED'
    assert missing['physicalJourney'] == 'NOT_RUN' and not missing['contexts'] and not missing['starts'] and not missing['diagnostics']
    assert missing['snapshot']['generation'] == 0 and missing['snapshot']['selected'] is None
    built = BASE / 'run-urzStq'
    assert not (built / 'result.json').exists(), 'prepare-only must not have launched the journey'
    for p in built.rglob('*'):
        if p.is_file():
            bindings[str(p.resolve())] = sha(p)
    native_observer = 'scripts/engine/wasapi-packet-observer.rs'
    observer_source = (ROOT / native_observer).read_text(encoding='utf8')
    assert 'if host.output_devices()?.count() != 1' in observer_source
    assert 'SINGLE_ENDPOINT_REQUIRED' in observer_source
    bindings[str((ROOT / native_observer).resolve())] = sha(native_observer)
    paths = ['docs/design/R16-IMPLEMENTATION-STATUS.json', 'docs/testing/R16-REMAINING-ACCEPTANCE.json',
             'docs/testing/ENGINE-FUNCTIONAL-SOURCE-CURRENCY.json', 'docs/rounds/ROUND-16-GAME-UI-AUDIO.md',
             'docs/ENGINE-FRAMEWORK-WORKFLOW.md']
    status, ready, currency = map(read, paths[:3])
    plan_path, board_path = 'docs/design/ENGINE-FUNCTIONAL-PLAN.json', 'lib/roadmap.ts'
    plan_sha, board_sha = sha(plan_path), sha(board_path)
    plan = read(plan_path)
    assert plan['accepted'] == 33
    assert status['currentP85AudioCasesV3']['caseStatuses'] == dict(zip([f'P85-02-C{i}' for i in range(1,5)], ['PASS','PASS','FAIL','PASS']))
    out = Path(tempfile.mkdtemp(prefix='current-preparation-', dir=BASE))
    snapshots = {}
    for index, path in enumerate(paths):
        snapshot = out / ('before-' + str(index) + Path(path).suffix)
        snapshot.write_bytes((ROOT / path).read_bytes())
        snapshots[path] = dict(path=str(snapshot),sha256=sha(snapshot))
    key = 'currentP85TwoDevicePreparation'
    assert key not in status and key not in currency
    entry = dict(status='STUDIO_COLLECTOR_BUILT_HARDWARE_PRECONDITION_FAILED_NATIVE_COLLECTOR_PENDING',
        contract=method['contract'], method=str(method_path), preparedHelper=method['generated'],
        prepareOnly=dict(status='BUILT_NOT_EXECUTED', path=str(built), physicalJourney='NOT_RUN'),
        inventory=inventory_path, actualAvailableOutputEndpoints=1, inventoryContexts=0, inventoryStarts=0, inventoryDecodes=0,
        missingHardware=preflight_path, missingHardwareError=missing['error'], missingHardwareGeneration=0,
        actualAToBToA='NOT_RUN', audibleDelivery='NOT_RUN', wholeC3Acceptance='NOT_RUN',
        preservedDefaultAssertions='Original96starts/pause/two recoveries/current phase/4PCM decodes/close; reverse patches recover exact unchanged helper.',
        newPhysicalStages='A-to-B at137 then B-to-A at149;160bounded real starts, distinct endpoint/group IDs and current context advances past each scheduled deadline before next selection. Not executed.',
        nativeObserverSource=native_observer, nativeObserverExistingRestriction='SINGLE_ENDPOINT_REQUIRED, default endpoint only; immutable original cannot collect actual two-endpoint journey.',
        next='Prepare an explicitly versioned multi-endpoint Native observer/ordinary Player collector while preserving the old single-endpoint source. Actual A-to-B-to-A still needs a second real output; current inventory1 and preflightFAIL are not acceptance. No repeat old recordings or administrator request.',
        publicSdkProductOrSystemSettingsChanged=False, installationPublicationOrActiveClientRestart=False,
        formalProgress='33/48;R16accepted3/6;P85-02ACTIVE;fourAudioPlanCasesNOT_RUN', qualification='NOT_RUN')
    status[key] = currency[key] = entry
    status['next'] = entry['next']
    target = next(c for c in ready['cases'] if c['id'] == 'P85-02-C3')
    target.setdefault('diagnosticPointers', []).append(dict(source=paths[0],pointer='/' + key,kind='inline'))
    for path, value in zip(paths[:3], [status,ready,currency]):
        write(path,value)
    paragraph = ('\n2026-10-10 P85-02-C3双设备准备：当前系统/真实Studio后台均仍只有一个可用C-Media输出，历史HK SoundSticks4端点不在Present集合；NVIDIA控制器不是已出现的第二输出端点。Studio新版入口保持原96启动/暂停/两恢复断言，并准备137/149提交Tick的真实A→B→A、额外64启动及实际context越过未来启动时刻后再切换的检查。中立夹具/renderer已编译但未执行物理旅程；只读设备检查通过，实际上下文/启动/解码均0。正常入口首次运行明确DEVICE_TWO_REQUIRED失败，generation0/selectednull/0contexts/0starts，未激活任何设备；不把单端点或预备入口当验收。另发现Native原回录器硬要求SINGLE_ENDPOINT_REQUIRED，必须保留旧源并增加有映射的双端点观测版本，不能接上设备后直接复用旧回录器。产品/系统设置无改动，C3仍未测，当前四案例3PASS/1FAIL与33/48不变。方法：`artifacts/engine-functional/r16-two-device-studio/prepared-4x_rkfz4/method.json`。\n')
    for path in paths[3:]:
        first,_,rest = (ROOT/path).read_text(encoding='utf8').partition('\n')
        (ROOT/path).write_text(first+'\n'+paragraph+'\n'+rest,encoding='utf8')
    before_status = json.loads(Path(snapshots[paths[0]]['path']).read_text(encoding='utf8'))
    before_currency = json.loads(Path(snapshots[paths[2]]['path']).read_text(encoding='utf8'))
    assert set(status)-set(before_status) == {key} and all(status[k] == v for k,v in before_status.items() if k != 'next')
    assert set(currency)-set(before_currency) == {key} and all(currency[k] == v for k,v in before_currency.items())
    before_ready = json.loads(Path(snapshots[paths[1]]['path']).read_text(encoding='utf8'))
    for old,new in zip(before_ready['cases'],ready['cases']):
        expected = dict(old)
        if old['id'] == 'P85-02-C3':
            expected['diagnosticPointers'] = expected.get('diagnosticPointers',[])+[dict(source=paths[0],pointer='/' + key,kind='inline')]
        assert new == expected
    assert all(ready[k] == v for k,v in before_ready.items() if k != 'cases')
    assert sha(plan_path) == plan_sha and sha(board_path) == board_sha
    mirrors = 0
    for mirror in (ROOT/'public/engine-functional').rglob('*'):
        if mirror.is_file():
            source = ROOT/mirror.relative_to(ROOT/'public/engine-functional')
            if source.is_file():
                mirror.write_bytes(source.read_bytes())
                assert sha(mirror) == sha(source)
                mirrors += 1
    assert mirrors == 27
    allowed = {str((ROOT/p).resolve()) for p in paths}
    assert all(sha(p) == h for p,h in bindings.items() if p not in allowed)
    closure = dict(status='PASS_PREPARATION_AUDIT_WITH_RETAINED_HARDWARE_FAIL',entry=entry,
        beforeDocuments=snapshots,afterDocuments={p:sha(p) for p in paths},bindings=len(bindings),mirroredDocuments=27,
        physicalAcceptance='NOT_RUN',hardwarePreflight='FAIL',formalProgress=entry['formalProgress'],
        planSha256=plan_sha,roadmapSha256=board_sha,changedInputs=[],skips=[],qualification='NOT_RUN')
    write(out/'post-write-verification.json',closure)
    print(json.dumps(dict(status=closure['status'],path=str(out/'post-write-verification.json'),bindings=len(bindings),mirrors=27)))


if __name__ == '__main__':
    main()
