"""Record compiled observer and retained actual one-endpoint precondition."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
bindings = {}


def sha(p):
    with (ROOT/p).resolve().open('rb') as f:
        return hashlib.file_digest(f,'sha256').hexdigest()


def read(p):
    p=(ROOT/p).resolve()
    bindings[str(p)]=sha(p)
    return json.loads(p.read_text(encoding='utf8'))


def current(p):
    data=read(p)
    assert data['status']=='PASS' and not data.get('skips') and not data.get('changedInputs')
    for field in ['hashes','artifactHashes']:
        for q,h in data.get(field,{}).items():
            assert sha(q)==h,q
            bindings[str((ROOT/q).resolve())]=h
    return data


def write(p,v):
    (ROOT/p).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf8')


def main():
    root=ROOT/'artifacts/engine-functional/r16-two-endpoint-packet-observer/prepared-z1fqdp0l'
    build=current(root/'result.json')
    preflight=current(root/'preflight.json')
    assert build['scope']=='ISOLATED_BUILD_ONLY_NOT_TWO_DEVICE_ACCEPTANCE'
    assert preflight['actualInventory']['endpointCount']==1 and not preflight['actualInventory']['fixtureReady']
    assert preflight['actualInventory']['streamsCreated']==0 and preflight['hardwarePrecondition']=='FAIL'
    assert len(preflight['cases'])==3
    method=read(build['method'])
    for p,h in method['generatedHashes'].items():
        assert sha(p)==h
        bindings[str(Path(p).resolve())]=h
    assert sha(method['oldBinary'])==method['oldBinarySha256']
    bindings[str(Path(method['oldBinary']).resolve())]=method['oldBinarySha256']
    restored=(root/'src/main.rs').read_text(encoding='utf8')
    for p in reversed(method['patches']):
        assert restored.count(p['replacement'])==1
        restored=restored.replace(p['replacement'],p['original'])
    assert restored==(ROOT/method['oldSource']).read_text(encoding='utf8')
    paths=['docs/design/R16-IMPLEMENTATION-STATUS.json','docs/testing/R16-REMAINING-ACCEPTANCE.json',
           'docs/testing/ENGINE-FUNCTIONAL-SOURCE-CURRENCY.json','docs/rounds/ROUND-16-GAME-UI-AUDIO.md',
           'docs/ENGINE-FRAMEWORK-WORKFLOW.md']
    status,ready,currency=map(read,paths[:3])
    plan_path,board_path='docs/design/ENGINE-FUNCTIONAL-PLAN.json','lib/roadmap.ts'
    plan_sha,board_sha=sha(plan_path),sha(board_path)
    assert read(plan_path)['accepted']==33
    assert status['currentP85AudioCasesV3']['caseStatuses']==dict(zip([f'P85-02-C{i}' for i in range(1,5)],['PASS','PASS','FAIL','PASS']))
    out=Path(tempfile.mkdtemp(prefix='current-',dir=root.parent))
    before={}
    for i,p in enumerate(paths):
        snapshot=out/('before-'+str(i)+Path(p).suffix)
        snapshot.write_bytes((ROOT/p).read_bytes())
        before[p]=dict(path=str(snapshot),sha256=sha(snapshot))
    key='currentP85TwoEndpointNativeObserver'
    assert key not in status and key not in currency
    entry=dict(status='ISOLATED_OBSERVER_BUILT_REAL_TWO_ENDPOINT_MEASUREMENT_NOT_RUN',
        contract='docs/testing/R16-TWO-ENDPOINT-PACKET-OBSERVER.json',build=str(root/'result.json'),
        preflight=str(root/'preflight.json'),binary=build['binary'],buildPassed=True,
        endpointIdentity='Pinned CPAL0.16 WASAPI Eq/GetId; semantic hashed observer IDs, distinct role selection and collision rejection; not labels/pointers/array indices.',
        actualAvailableOutputEndpoints=1,actualStreamsCreated=0,actualTwoEndpointFixtureReady=False,
        actualNormalProbeFailure='TWO_ENDPOINT_FIXTURE_REQUIRED',invalidRoleFailure='OBSERVER_ROLE_INVALID',
        preflightChecks=3,actualAToBToA='NOT_RUN',ordinaryPlayerCollector='NOT_IMPLEMENTED_BY_THIS_PREPARATION',
        oldObserverSourceUnchanged=True,oldObserverBinaryUnchanged=True,installedCpalUnchanged=True,
        productSdkCargoOrSystemSettingsChanged=False,
        next='Prepare the ordinary Player paired-role collector on the existing audio-device-stdio port, with frozen700Tick SDK journey, explicit A-to-B-to-A requests and per-endpoint packet/source checks. Both host physical journeys still need an actual second output; do not replay old single-endpoint observer or claim preparation as acceptance.',
        qualification='NOT_RUN',formalProgress='33/48;R16accepted3/6;P85-02ACTIVE;fourAudioPlanCasesNOT_RUN',
        installationPublicationOrActiveClientRestart=False)
    status[key]=currency[key]=entry
    status['next']=entry['next']
    c=next(c for c in ready['cases'] if c['id']=='P85-02-C3')
    pointer=dict(source=paths[0],pointer='/'+key,kind='inline')
    c.setdefault('diagnosticPointers',[]).append(pointer)
    for p,v in zip(paths[:3],[status,ready,currency]):write(p,v)
    text=('\n2026-10-10 Native双端点回录器隔离构建完成：原SINGLE_ENDPOINT_REQUIRED源码/二进制与安装CPAL保持不变；新有映射版本使用实际WASAPI GetId身份去重及default/other两个角色，观测用语义哈希ID，不凭标签/指针/数组下标选设备。原包标志、位置、QPC、容量及零采样测量时钟保留，COM身份查询分配已释放。20.67秒离线构建通过，旧CPAL两个编译警告保留未修。实际只读枚举仍1端点/0流、fixtureReadyfalse；正常入口TWO_ENDPOINT_FIXTURE_REQUIRED、非法角色OBSERVER_ROLE_INVALID两失败均保留，三项只读/拒绝检查通过；没有回录或物理A→B→A通过的声明。下一步准备原普通Player700Tick旅程配对观察与结构化设备stdio请求驱动，硬件第二端点仍必需。当前四音频案例3PASS/1FAIL、正式33/48及R16 3/6不变，无产品/SDK/系统设置/安装发布改动。证据：`'+(root/'preflight.json').relative_to(ROOT).as_posix()+'`。\n')
    for p in paths[3:]:
        first,_,rest=(ROOT/p).read_text(encoding='utf8').partition('\n')
        (ROOT/p).write_text(first+'\n'+text+'\n'+rest,encoding='utf8')
    oldstatus=json.loads(Path(before[paths[0]]['path']).read_text(encoding='utf8'))
    oldcurrency=json.loads(Path(before[paths[2]]['path']).read_text(encoding='utf8'))
    oldready=json.loads(Path(before[paths[1]]['path']).read_text(encoding='utf8'))
    assert set(status)-set(oldstatus)=={key} and all(status[k]==v for k,v in oldstatus.items() if k!='next')
    assert set(currency)-set(oldcurrency)=={key} and all(currency[k]==v for k,v in oldcurrency.items())
    for old,new in zip(oldready['cases'],ready['cases']):
        expected=dict(old)
        if old['id']=='P85-02-C3':expected['diagnosticPointers']=expected.get('diagnosticPointers',[])+[pointer]
        assert new==expected
    assert all(ready[k]==v for k,v in oldready.items() if k!='cases')
    assert sha(plan_path)==plan_sha and sha(board_path)==board_sha
    mirrors=0
    for mirror in (ROOT/'public/engine-functional').rglob('*'):
        if mirror.is_file():
            source=ROOT/mirror.relative_to(ROOT/'public/engine-functional')
            if source.is_file():
                mirror.write_bytes(source.read_bytes())
                assert sha(mirror)==sha(source)
                mirrors+=1
    assert mirrors==27
    allowed={str((ROOT/p).resolve()) for p in paths}
    assert all(sha(p)==h for p,h in bindings.items() if p not in allowed)
    closure=dict(status='PASS_ISOLATED_BUILD_RECORD_WITH_REAL_HARDWARE_PRECONDITION_FAIL',entry=entry,
        beforeDocuments=before,afterDocuments={p:sha(p) for p in paths},bindings=len(bindings),mirroredDocuments=27,
        planSha256=plan_sha,roadmapSha256=board_sha,formalProgress=entry['formalProgress'],
        changedInputs=[],skips=[],qualification='NOT_RUN')
    write(out/'post-write-verification.json',closure)
    print(json.dumps(dict(status=closure['status'],path=str(out/'post-write-verification.json'),bindings=len(bindings),mirrors=27)))


if __name__=='__main__':main()
