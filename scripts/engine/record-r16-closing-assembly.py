"""Register an executable, failed closing check without accepting the round."""
import copy
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]


def read(path):
    return json.loads((ROOT / path).read_text(encoding='utf8'))


def sha(path):
    with (ROOT / path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(path, value):
    (ROOT / path).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


def main():
    path = Path(sys.argv[1]).resolve()
    controls_path = Path(sys.argv[2]).resolve()
    assert path.is_relative_to(ROOT / 'artifacts/engine-functional/R16/P86-02')
    assert controls_path.is_relative_to(ROOT / 'artifacts/engine-functional/r16-closing-controls')
    report, controls = read(path), read(controls_path)
    config_path = 'docs/testing/R16-CLOSING-ACCEPTANCE-MAP.json'
    policy = read(config_path)
    assert report['status'] == 'FAIL' and report['task'] == 'P86-02'
    assert report['measurementVersion'] == policy['identity']
    assert [c['id'] for c in report['cases']] == policy['caseIds']
    assert [c['status'] for c in report['cases']] == ['FAIL'] * 4
    assert not report['skips'] and not report['changedInputs'] and not report['formalAdmission']
    assert report['qualification'] == 'NOT_RUN' and len(report['failures']) == 4
    assert controls['status'] == 'PASS' and len(controls['cases']) == 21
    assert not controls['failures'] and not controls['skips'] and not controls['changedInputs']
    for p, h in controls['hashes'].items():
        assert sha(p) == h, p
    for source in ('scripts/engine/check-p86-acceptance.py', config_path, policy['criteria']):
        assert sha(source) == report['hashes'][str((ROOT / source).resolve())]
    inventory_path = path.parent / 'receipt-bindings.json'
    assert sha(inventory_path) == report['artifactHashes'][str(inventory_path)]
    inventory = read(inventory_path)
    assert len(inventory) == 15 and all(not row['changedArtifacts'] for row in inventory.values())
    assert inventory['integration']['sourceCurrency'] == 'MATCH'
    for selected in policy['receipts'].values():
        assert sha(selected['path']) == selected['sha256']
    paths = ['docs/design/R16-IMPLEMENTATION-STATUS.json', 'docs/testing/ENGINE-FUNCTIONAL-SOURCE-CURRENCY.json',
             'docs/testing/R16-REMAINING-ACCEPTANCE.json', 'docs/design/ENGINE-FUNCTIONAL-PLAN.json',
             'docs/rounds/ROUND-16-GAME-UI-AUDIO.md', 'docs/ENGINE-FRAMEWORK-WORKFLOW.md']
    assert not set(str((ROOT / p).resolve()) for p in paths) & set(report['hashes'])
    before = {p:(ROOT / p).read_bytes() for p in paths}
    status, currency, remaining, plan = map(read, paths[:4])
    old_plan, old_status, old_currency, old_remaining = map(copy.deepcopy, [plan, status, currency, remaining])
    task = next(t for r in plan['rounds'] for t in r['tasks'] if t['id'] == 'P86-02')
    assert plan['accepted'] == 33 and task['status'] == 'PLANNED'
    assert task['runner'] == dict(status='NOT_IMPLEMENTED', command=None)
    assert not task['evidence'] and all(c['status'] == 'NOT_RUN' for c in task['cases'])
    task['runner'] = dict(status='AVAILABLE', command=policy['runner'])
    key = 'currentR16ClosingAssembly'
    assert key not in status and key not in currency
    entry = dict(identity='r16-current-closing-assembly/1', status='FOUR_ORIGINAL_CLOSING_CASES_FAIL_NO_ACCEPTANCE',
                 contract=config_path, receipt=path.relative_to(ROOT).as_posix(), runner=policy['runner'],
                 controls=controls_path.relative_to(ROOT).as_posix(), rejectionAndPositiveControls=21,
                 originalCaseIds=policy['caseIds'], caseVector=['FAIL'] * 4,
                 selectedReceipts=15, uniqueBindings=report['sourceAndArtifactBindings'],
                 recomputedNumericObservations=len(report['cases'][1]['details']['observations']),
                 sampledNumericFailures=len(report['cases'][1]['details']['failedNumerics']),
                 numericalScope='18 runtime sessions, nine Player composed/native timing windows and three finite100ms Studio lifecycle sample peaks only. No full Studio timing, work, FP or all-host qualification is inferred.',
                 sourceCurrency=dict(contractChangedSources=len(inventory['contract']['currentlyChangedSources']),
                     audioChangedSources=len(inventory['audio']['currentlyChangedSources']),
                     selectedIntegration='MATCH', originalArtifactsChanged=0,
                     interpretation='Selected reports declared binding maps; macro diagnostic parents are not full transitive source qualification.'),
                 memoryAlert=report['cases'][1]['details']['memoryAlert'],
                 missingQualification=report['cases'][1]['details']['missing'],
                 priorFormalStatusesOriginalCriteriaAndAllFailuresPreserved=True,
                 formalProgress='33/48;R16accepted3/6;P85-02ACTIVE;P86-01PLANNED;P86-02PLANNED',
                 ownerAccepted=False, qualification='NOT_RUN', formalAdmission=False,
                 next='Refresh only genuinely required evidence source applicability and complete the missing whole-round numeric/work coverage. Existing memory owner studies do not establish a live product owner; no unchanged long test or generic administrator capture is justified. A separate R17 construction-order decision may allow independent authoring work while these R16 obligations stay open.')
    status[key] = currency[key] = entry
    status['next'] = entry['next']
    for row in remaining['cases']:
        if row['id'] in policy['caseIds']:
            row.setdefault('diagnosticPointers', []).append(dict(source=paths[0], pointer='/' + key, kind='inline'))
    for p, value in zip(paths[:4], [status, currency, remaining, plan]):
        write(p, value)
    note = ('\n2026-10-10 原P86-02四案例结项检查已实现并执行，结果4FAIL，正式验收未提升。'
            '21项控制通过；15个选定报告的64263项源/证据绑定已核对，原始artifact均未改。'
            '重算18个runtime会话、九个Player窗口及三组Studio有限采样峰的156项已有数值，当前这部分无超预算；'
            '这不覆盖整轮数值资格。9+30周期同DPI增长最大94.55078125MiB仍为ALERT，零中心趋势容差未标定；'
            'Studio默认GPU逐帧时序、完整测量开关资格及整轮工作量/FP汇总仍缺。第二物理输出按负责人暂缓。'
            '旧P84合同63源码/二进制绑定变化；当前P86 v4完整声明绑定MATCH，未用后者自动准入旧整轮范围。'
            '原112个Rust忽略、全部旧FAIL保留，不自动排除设备case。原始逐项标准、正式依赖/状态、33/48及R16 3/6保持；'
            '仅P86-02 runner从未实现登记为可执行，失败结果存于currentR16ClosingAssembly，未写roadmap结项。'
            '结果：`' + entry['receipt'] + '`。\n')
    for p in paths[4:]:
        first, _, rest = (ROOT / p).read_text(encoding='utf8').partition('\n')
        (ROOT / p).write_text(first + '\n' + note + '\n' + rest, encoding='utf8')
    old_closing = next(t for r in old_plan['rounds'] for t in r['tasks'] if t['id'] == 'P86-02')
    old_closing['runner'] = task['runner']
    assert plan == old_plan
    assert set(status) - set(old_status) == {key} and set(currency) - set(old_currency) == {key}
    assert all(status[k] == v for k, v in old_status.items() if k != 'next')
    assert all(currency[k] == v for k, v in old_currency.items())
    for old, new in zip(old_remaining['cases'], remaining['cases']):
        expected = copy.deepcopy(old)
        if old['id'] in policy['caseIds']:
            expected.setdefault('diagnosticPointers', []).append(dict(source=paths[0], pointer='/' + key, kind='inline'))
        assert new == expected
    mirrors = 0
    for mirror in (ROOT / 'public/engine-functional').rglob('*'):
        if mirror.is_file():
            source = ROOT / mirror.relative_to(ROOT / 'public/engine-functional')
            if source.is_file():
                mirror.write_bytes(source.read_bytes())
                assert sha(source) == sha(mirror)
                mirrors += 1
    assert mirrors == 27
    out = Path(tempfile.mkdtemp(prefix='record-', dir=ROOT / 'artifacts/engine-functional/R16/P86-02'))
    snapshots = {}
    for index, (p, content) in enumerate(before.items()):
        snapshot = out / f'before-{index}{Path(p).suffix}'
        snapshot.write_bytes(content)
        snapshots[p] = dict(path=str(snapshot), sha256=sha(snapshot))
    verification = dict(status='PASS_FAILED_CLOSING_RECORDED_WITHOUT_ACCEPTANCE', receipt=str(path),
                        receiptSha256=sha(path), entry=entry, beforeDocuments=snapshots,
                        afterDocuments={p:sha(p) for p in paths}, mirrors=mirrors,
                        originalCasesFormalStatesCountsDependenciesAndOwnerConfirmationPreserved=True)
    target = out / 'post-write-verification.json'
    write(target, verification)
    print(json.dumps(dict(status=verification['status'], path=str(target), mirrors=mirrors,
                          formalProgress=33, originalClosingCases='FAIL,FAIL,FAIL,FAIL')))


if __name__ == '__main__':
    main()
