"""Record executable collector readiness while keeping the physical blocker open."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
bindings = {}


def sha(path):
    with (ROOT/path).resolve().open('rb') as stream:
        return hashlib.file_digest(stream,'sha256').hexdigest()


def read(path):
    path = (ROOT/path).resolve()
    bindings[str(path)] = sha(path)
    return json.loads(path.read_text(encoding='utf8'))


def receipt(path,status):
    value = read(path)
    assert value['status'] == status and not value.get('changedInputs') and not value.get('skips')
    for field in ('hashes','artifactHashes'):
        for p,h in value.get(field,{}).items():
            assert sha(p) == h,p
            bindings[str((ROOT/p).resolve())] = h
    return value


def main():
    root = ROOT/'artifacts/engine-functional/r16-two-device-player'
    prepared_path = root/'prepared-v2-b8ogqg9w/result.json'
    prepared = receipt(prepared_path,'PASS')
    method = read(prepared['method'])
    assert method['identity'] == 'r16-two-device-player-journey/2'
    assert prepared['hardwarePrecondition'] == 'FAIL' and prepared['actualAToBToA'] == 'NOT_RUN'
    for p,transform in method['transforms'].items():
        restored = Path(p).read_text(encoding='utf8')
        for patch in reversed(transform['patches']):
            assert restored.count(patch['replacement']) == 1
            restored = restored.replace(patch['replacement'],patch['original'])
        assert restored == Path(transform['source']).read_text(encoding='utf8')
    validation_path = root/'prepared-_yjc09jj/validation-gjr9u4_0/result.json'
    validation = receipt(validation_path,'PASS')
    guard = receipt(validation['guard'],'FAIL')
    analysis = receipt(validation['analysis'],'FAIL')
    assert len(validation['rejectionControls']) == 5 and len(prepared['cases'][2]['rejectionControls']) == 3
    assert guard['actualInventory']['endpointCount'] == 1 and guard['observerStreamsStarted'] == 0 and not guard['playerLaunched']
    assert analysis['physicalJourney'] == 'NOT_RUN' and analysis['cases'] == []
    paths = ['docs/design/R16-IMPLEMENTATION-STATUS.json','docs/testing/R16-REMAINING-ACCEPTANCE.json',
             'docs/testing/ENGINE-FUNCTIONAL-SOURCE-CURRENCY.json','docs/rounds/ROUND-16-GAME-UI-AUDIO.md',
             'docs/ENGINE-FRAMEWORK-WORKFLOW.md']
    status,remaining,currency = map(read,paths[:3])
    plan_path,board_path = 'docs/design/ENGINE-FUNCTIONAL-PLAN.json','lib/roadmap.ts'
    plan_sha,board_sha = sha(plan_path),sha(board_path)
    assert read(plan_path)['accepted'] == 33
    assert status['currentP85AudioCasesV3']['caseStatuses'] == dict(zip([f'P85-02-C{i}' for i in range(1,5)],['PASS','PASS','FAIL','PASS']))
    out = Path(tempfile.mkdtemp(prefix='current-',dir=root))
    before = {}
    for i,path in enumerate(paths):
        snapshot = out/('before-'+str(i)+Path(path).suffix)
        snapshot.write_bytes((ROOT/path).read_bytes())
        before[path] = dict(path=str(snapshot),sha256=sha(snapshot))
    key = 'currentP85TwoDevicePlayerPreparation'
    assert key not in status and key not in currency
    entry = dict(status='ORDINARY_PLAYER_COLLECTOR_AND_CHECKER_PREPARED_PHYSICAL_TWO_DEVICE_NOT_RUN',
                 contract='docs/testing/R16-TWO-DEVICE-PLAYER-JOURNEY-V2.json',preparation=str(prepared_path),
                 method=prepared['method'],collector=method['collector'],checker=method['checker'],
                 validation=str(validation_path),actualOneDeviceGuard=validation['guard'],rejectedMissingCapture=validation['analysis'],
                 originalFiveRejectionControls=5,newStrictWindowRejectionControls=3,
                 actualAvailableOutputEndpoints=1,actualPlayerLaunched=False,actualObserverStreamsStarted=0,
                 hardwarePrecondition='FAIL',actualAToBToA='NOT_RUN',newPositiveSourceAndAcousticChecks='NOT_RUN',
                 ordinaryPlayerPort='Existing native-audio-device/1 stdio; unchanged current Release executable and frozen 700Tick/32voice/fourclip Game SDK package.',
                 preparedJourney='Unique actual default/other semantic IDs, two select requests after observed90/210Tick, generations1/2/3 and 160 real source starts/stops required; two actual endpoint PCM/packet logs, inactive endpoint silence and original twelve gain stages.',
                 preparationCorrection='V1 physical journey never ran. V2 only tightens delayed window boundary against the next action after the current action, not the next action after a possibly late target. Original v1 files/preflight/validation retained; generated sources reverse exactly.',
                 ownerGuard='Only own Player PID/process birth/observed HWND/title; bounded one physical attempt, no focus/system changes/fallback/green retry.',
                 qualification='NOT_RUN',formalProgress='33/48;R16accepted3/6;P85-02ACTIVE;fourAudioPlanCasesNOT_RUN',
                 next='External-state blocker: connect a second real output endpoint. Then use the frozen Studio v3 and ordinary Player v2 methods, each with fresh actual hardware preflight and one retained physical attempt; analyze both real endpoint journeys before C3 admission. No P86/R17 bypass, installation or publication.',
                 productSdkCargoOrSystemSettingsChanged=False,installationPublicationOrActiveClientRestart=False)
    status[key] = currency[key] = entry
    status['next'] = entry['next']
    pointer = dict(source=paths[0],pointer='/'+key,kind='inline')
    case = next(c for c in remaining['cases'] if c['id'] == 'P85-02-C3')
    case.setdefault('diagnosticPointers',[]).append(pointer)
    for p,value in zip(paths[:3],[status,remaining,currency]):
        (ROOT/p).write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    note = ('\n2026-10-10 普通Player双设备采集/分析准备完成：直接使用当前Release Player及既有设备stdio口，原700Tick/32voice/fourclip SDK旅程保留，准备两次真实语义设备选择、1/2/3代与160次声音启动/退出和两端点回录；原十二音量/声道阶段、1ms时钟边界、源位置及包连续性断言保留，独立检查旧端点静音与窗口不跨下一动作。V1仅执行准备/缺设备退出，检查发现延迟窗口边界可跨已过去动作，V2显式收紧并保留V1原件；生成代码可逆，五项原负控和三项新增越界拒绝通过。实际普通入口仍1端点，TWO_ENDPOINT_FIXTURE_REQUIRED在任何Player/录音流启动前退出，分析器明确拒绝缺失录音；没有正式物理A→B→A、32声音切换正向检查或C3通过声明。Studio v3和Native v2现均有待真实第二输出的入口，下一步只能在外部设备状态改变后继续物理验收。当前辅助音频3PASS/1FAIL、正式33/48与R16 3/6保持，无产品/SDK/系统设置/安装发布改动。证据：`'+prepared_path.relative_to(ROOT).as_posix()+'`。\n')
    for p in paths[3:]:
        first,_,rest = (ROOT/p).read_text(encoding='utf8').partition('\n')
        (ROOT/p).write_text(first+'\n'+note+'\n'+rest,encoding='utf8')
    old_status,old_remaining,old_currency = [json.loads(Path(before[p]['path']).read_text(encoding='utf8')) for p in paths[:3]]
    assert set(status)-set(old_status) == {key} and all(status[k] == v for k,v in old_status.items() if k != 'next')
    assert set(currency)-set(old_currency) == {key} and all(currency[k] == v for k,v in old_currency.items())
    for old,new in zip(old_remaining['cases'],remaining['cases']):
        expected = dict(old)
        if old['id'] == 'P85-02-C3':
            expected['diagnosticPointers'] = expected.get('diagnosticPointers',[])+[pointer]
        assert new == expected
    assert all(remaining[k] == v for k,v in old_remaining.items() if k != 'cases')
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
    closure = dict(status='PASS_PREPARATION_RECORDED_WITH_REAL_HARDWARE_FAIL',entry=entry,beforeDocuments=before,
                   afterDocuments={p:sha(p) for p in paths},bindings=len(bindings),mirroredDocuments=mirrors,
                   planSha256=plan_sha,roadmapSha256=board_sha,changedInputs=[],skips=[],qualification='NOT_RUN')
    path = out/'post-write-verification.json'
    path.write_text(json.dumps(closure,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print(json.dumps(dict(status=closure['status'],path=str(path),bindings=len(bindings),mirrors=mirrors)))


if __name__ == '__main__':
    main()
