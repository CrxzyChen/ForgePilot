"""Bind metadata isolation/ordinary entry evidence, preserving failed profiles."""
import hashlib
import json
import pathlib
import sys
import tempfile

ROOT = pathlib.Path.cwd()


def read(path):
    return json.loads(pathlib.Path(path).read_text(encoding='utf-8-sig'))


def sha(path):
    return hashlib.sha256(pathlib.Path(path).read_bytes()).hexdigest()


contract_path = 'docs/development/contracts/N08-WORKSPACE-METADATA-QUERY.json'
contract = read(contract_path)
before = read(contract['before'])
snapshots = {str((ROOT / r['source']).resolve()).lower(): r for r in before['sources']}
hashes = {}


def bind(path, expected=None):
    path = str(path)
    actual = sha(path)
    if expected is not None and actual != expected:
        replacement = snapshots.get(str(pathlib.Path(path).resolve()).lower())
        assert replacement and replacement['sha256'] == expected, path
        path = replacement['snapshot']
        actual = sha(path)
    assert expected is None or actual == expected, path
    hashes[path] = actual


def gate(path, status, count):
    result = read(path)
    assert result['status'] == status and result['changedInputs'] == []
    assert len(result['cases']) == count and result['skips'] == []
    assert len(result['failures']) == (0 if status == 'PASS' else 1)
    assert all(c['status'] == status for c in result['cases'])
    for p, h in {**result['hashes'], **result['artifactHashes']}.items():
        bind(p, h)
    bind(path)
    return result


profile_gate, profile_raw = sys.argv[1:]
checks = {
    'metadata': 'artifacts/engine-functional/N08/workspace-metadata-query/run-YyIMXT/result.json',
    'ordinaryEntry': 'artifacts/engine-functional/N08/workspace-metadata-window/run-npZrIg/result.json',
    'historyLog': 'artifacts/engine-product/N08/workspace-metadata-history.log',
    'documents': 'artifacts/r9-document-synchronization-g0YdXn/result.json',
    'typecheckLog': 'artifacts/engine-product/N08/workspace-metadata-typecheck.log',
    'lintLog': 'artifacts/engine-product/N08/workspace-metadata-lint-final.log',
}
gate(checks['metadata'], 'PASS', 4)
gate(checks['ordinaryEntry'], 'PASS', 1)
history = pathlib.Path(checks['historyLog']).read_text(encoding='utf8')
assert all(f'H{i:02}' in history for i in range(1, 8))
assert 'pass 7' in history and 'fail 0' in history and 'skipped 0' in history
documents = read(checks['documents'])
assert documents['passed'] is True and documents['groups'] == 5
for p, h in documents['sources'].items():
    bind(p, h)
for path in checks.values():
    bind(path)
for path in ['scripts/check-r9-document-synchronization.ts', 'scripts/engine/check-r17-history-snapshot-semantics.mjs',
             'scripts/engine-product/check-workspace-metadata-window.mjs', 'scripts/engine-product/prepare-studio-periodic-query-trace.mjs']:
    bind(path)

ordinary_path = 'artifacts/engine-product/N08/studio-engine-profile-prepared-e1L459/capture-0hcHsb/result.json'
ordinary = read(ordinary_path)
assert ordinary['status'] == 'PASS' and ordinary['metadata']['runtimeOmitted']
assert ordinary['externalFileVisible'] and ordinary['externalRemovalVisible'] and ordinary['closedQueryRejected']
assert ordinary['runtimePreserved']['tick'] == 1 and ordinary['runtimePreserved']['drawables'] > 1100
assert ordinary['retirement']['checked'] == 13 and ordinary['retirement']['alive'] == []
assert ordinary['exit'] == dict(code=0, signal=None) and not ordinary.get('forcedCleanup')

trace_raw = 'artifacts/engine-product/N08/studio-engine-profile-prepared-f08XSe/capture-l74sag/result.json'
trace_path = str(pathlib.Path(trace_raw).parent / 'query-trace.json')
trace = read(trace_path)
assert trace['dropped'] == 0
overloads = [r for r in trace['rows'] if r['kind'] == 'overload']
assert len(overloads) == 1 and overloads[0]['tick'] == 120
last_query = max(r['endMs'] for r in trace['rows'] if r['kind'].startswith('query-') and r['endMs'] < overloads[0]['startMs'])
assert overloads[0]['startMs'] - last_query > 2000
gate('artifacts/engine-functional/N08/studio-engine-profile-window/run-6hWKE4/result.json', 'FAIL', 1)
bind(trace_path)
for row in before['sources']:
    bind(row['snapshot'], row['sha256'])

prepared_path = 'artifacts/engine-product/N08/studio-engine-profile-prepared-e1L459/prepared.json'
prepared, raw = read(prepared_path), read(profile_raw)
assert prepared['profile']['objects'] == 1198 and prepared['profile']['total'] == 4200
assert prepared['profile']['progressObserver'] == 'existing-runtime-store-scalars'
assert not prepared['profile'].get('queryTrace')
for p, h in {**prepared['sourceHashes'], **prepared['artifactHashes'], **prepared['projectHashes']}.items():
    bind(p, h)
assert raw['status'] in ['PASS', 'FAIL']
gate(profile_gate, raw['status'], 1)
exit_receipt = raw.get('exit') if raw['status'] == 'PASS' else raw.get('cleanupExit')
assert exit_receipt == dict(code=0, signal=None) and not raw.get('forcedCleanup')
ledger_path = str(pathlib.Path(profile_raw).parent / 'ledger.json')
ledger = read(ledger_path)['report']
assert ledger['status'] == ledger['completionClock']['status'] == 'COMPLETE'
assert ledger['omitted'] == ledger['completionClock']['omitted'] == 0
assert len(ledger['commits']) == len(ledger['completionClock']['commits'])
window = dict(receipt=profile_gate, raw=profile_raw, status=raw['status'], commits=len(ledger['commits']),
              progress=raw.get('progress'), measurement=raw.get('measurement'),
              overload=raw.get('failedRuntime', {}).get('hostScheduleOverload'), exit=exit_receipt)
if raw['status'] == 'PASS':
    assert len(raw['negativeControls']) == 12 and len(raw['draws']['frames']) == 4200
    assert len(ledger['commits']) >= 4200 and raw['retirement']['checked'] > 0 and raw['retirement']['alive'] == []
    window.update(retirement=raw['retirement'], negativeControls=raw['negativeControls'])
else:
    window['retirement'] = 'Normal cleanup only; failed capture does not establish final PID/birth checks or12negative controls.'

admin_path = 'artifacts/engine-product/N08/heap-admin-response-20261018.json'
admin = read(admin_path)
assert admin['status'] == 'AWAITING_ELEVATED_TERMINAL' and admin['administratorToken'] is False
syntax_path = 'artifacts/engine-product/N08/metadata-window-syntax-failure-0p7f3v0e/result.json'
syntax = read(syntax_path)
assert syntax['status'] == 'FAIL_BEFORE_WINDOW_LAUNCH'
bind(syntax['snapshot'], syntax['sha256'])
bind(syntax['log'])
for path in [contract_path, contract['before'], prepared_path, ordinary_path, trace_raw, profile_raw, ledger_path, admin_path, syntax_path, __file__]:
    bind(path)
out = pathlib.Path(tempfile.mkdtemp(prefix='workspace-metadata-progress-', dir=ROOT / 'artifacts/engine-product/N08')) / 'result.json'
record = dict(identity='n08-workspace-metadata-progress/1', status='METADATA_REFRESH_IMPLEMENTED_ORDINARY_ENTRY_VERIFIED', qualification='NOT_RUN',
              baseline=contract['before'], checks=checks, ordinaryEntry=ordinary_path, trace=trace_path,
              traceFinding=dict(overloadTick=120, debtNs=overloads[0]['debtNs'], millisecondsSincePriorQuery=overloads[0]['startMs'] - last_query),
              window=window, adminEnvironment=admin_path, preservedHarnessFailure=syntax_path, sourceSnapshots=before['sources'], hashes=hashes,
              limitations=[
                  'Full snapshot and querySnapshot retain detached runtime and public call identity. New metadata query traverses no runtime; it is used by ordinary document poll/external refresh only.',
                  'Original history7cases and document synchronization5groups pass unchanged, metadata4cases and actual ordinary Electron bridge/external refresh pass;13PID/birth owners retire normally.',
                  'The authoring interaction screenshot was captured before model-resource readiness and visibly reports NATIVE_CONTROLLER_VIEWPORT_RESOURCE_UNAVAILABLE; that gate establishes metadata/UI file refresh and native state preservation, not rendered scene readiness. The separate full profile enforces its original cold-readiness contract.',
                  'Query-only baseline overloaded more than2seconds after its preceding query. This change removes unnecessary periodic runtime transport, not all scheduler overload causes. Full profile results remain explicit; no all-workload/DPI/repetition/presentation/input/long-duration qualification.',
                  'A new collector initially failed JavaScript parsing before any window launched. Its exact source and log are preserved; corrected collector completed.',
                  'User will provide administrator terminal; current execution token is not elevated. Previous N08-01numeric growth/privilege failure and N06user-deferred listening remain incomplete. No installation/publication.'
              ])
out.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
plan_path = ROOT / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
tasks = {t['id']: t for m in plan['milestones'] for t in m['tasks']}
task = tasks['N08-02']
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(ROOT).as_posix())
task['implementation']['status'] = record['status']
task['implementation']['completed'].append('文档同步的定期/外部刷新接入专用工作区元数据IPC，避免遍历及传输运行时大对象；仍保持新鲜Git/文件/历史、并发隔离、关闭与项目替换保护。真实mixed原生4项、原历史7项与文档5组通过，普通Electron文件新增/删除刷新与关闭查询通过且13个PID/出生标识退出；完整1198对象4200绘制窗口结果为'+raw['status']+'，详见绑定回执，未扩展为全部性能资格。')
task['implementation']['remaining'][0] = ('首个当前mixed4200普通窗口完成，继续定位绘制起始间隔P95=50ms及完整帧/真实呈现成本，并完成全部负载/DPI/三次重复/输入/持续档案。' if raw['status'] == 'PASS' else '继续原规模mixed4200普通窗口及后续全部负载/DPI/重复/输入/持续档案。') + '保留100ms保护与全部实际失败，不将单窗或诊断通过计作完整资格。'
tasks['N08-01']['evidence'].append(admin_path)
tasks['N08-01']['implementation']['remaining'].append('用户已答复将提供管理员终端；当前执行令牌实测未提升，等待实际管理员环境后复核权限并继续限定测试进程的堆采样。聊天同意不等同进程权限，原0xd0000061与数值失败保留。')
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out), status=record['status'], window=window), ensure_ascii=True))
