"""Audit actual build phase records and register scoped implementation evidence."""
import copy
import hashlib
import json
import math
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
def read(p):
    return json.loads((ROOT / p).read_text(encoding='utf-8'))
def sha(p):
    return hashlib.sha256((ROOT / p).read_bytes()).hexdigest()
def write(p, v):
    (ROOT / p).write_bytes((json.dumps(v, ensure_ascii=False, indent=2) + '\n').encode())

base = 'artifacts/engine-functional/R17/game-build-phases/'
baseline, failed, final = [base + p + '/result.json' for p in ['run-dVoUVP', 'run-EEvAwU', 'run-VNsfKq']]
bindings = {}
def bind(p, expected=None):
    h = sha(p)
    if expected is not None:
        assert h == expected, p
    bindings[str(p)] = h
    return h

bind(Path(__file__).resolve())
b, bad, f = map(read, [baseline, failed, final])
assert len(b['cases']) == 4 and all(c['status'] == 'FAIL' and 'WORKSPACE_COST_VERSION' in c['error'] for c in b['cases']) and not b['skips']
assert len(bad['failures']) == 3 and all('out/windows-development/' in c['error'] for c in bad['failures'])
assert [c['id'] for c in b['cases']] == [c['id'] for c in f['cases']]
for p in [baseline, failed, final]: bind(p)
checks = [(final, 4),
          ('artifacts/engine-functional/R17/workspace-command-phases/run-xl4YEF/result.json', 7),
          ('artifacts/engine-functional/R17/P88-02-build-return/run-wuavAp/result.json', 8),
          ('artifacts/engine-functional/R17/P88-02-build-final-hash/run-9TTQpB/result.json', 2),
          ('artifacts/r10-architecture/P68-01/run-YqfkXM/result.json', 4)]
for p, n in checks:
    r = read(p)
    assert len(r['cases']) == n and all(c['status'] == 'PASS' for c in r['cases']) and not r['failures'] and not r['skips']
    assert not r.get('changedInputs', [])
    bind(p)
for p, h in (f['hashes'] | f['artifactHashes']).items(): bind(p, h)
checker = next(k for k in b['sourceSnapshots'] if k.endswith('check-r17-game-build-phases.mjs'))
old = (ROOT / Path(baseline).parent / b['sourceSnapshots'][checker]).read_text(encoding='utf-8')
corrected = old.replace('copyFileSync,existsSync,', 'copyFileSync,').replace(
    "r17SourceFiles(root).map(p=>[relative(root,p)",
    "r17SourceFiles(root).filter(p=>!relative(root,p).replaceAll('\\\\','/').startsWith('out/')).map(p=>[relative(root,p)")
assert corrected == (ROOT / checker).read_text(encoding='utf-8')
raw = read(next(iter(f['artifactHashes'])))
builds = [r for r in raw if 'report' in r]
assert len(builds) == 12
contract = read('docs/design/R17-GAME-BUILD-PHASES-v2.json')
samples = []
def validate(s):
    assert s['format'] == 'workspace-command-cost/2' and s['complete'] and s['droppedRecords'] == 0
    assert s['maxRecords'] == 128 and s['maxReturnedBytes'] == 65536
    assert 1 <= len(s['records']) <= 128 and len(json.dumps(s).encode()) <= 65536
    assert s['timing'] == 'inclusive-monotonic-wall-time-not-additive'
    for i, r in enumerate(s['records']):
        assert r['id'] == i and r['status'] in ['SUCCEEDED', 'FAILED']
        assert all(math.isfinite(r[k]) for k in ['startMs', 'endMs', 'durationMs'])
        assert 0 <= r['startMs'] <= r['endMs'] and r['durationMs'] == r['endMs'] - r['startMs']
        if not i:
            assert r['parentId'] is None and r['phase'] == 'command' and r['startMs'] == 0 and r['status'] == s['state']
        else:
            assert isinstance(r['parentId'], int) and 0 <= r['parentId'] < i
            p = s['records'][r['parentId']]
            assert p['startMs'] <= r['startMs'] <= r['endMs'] <= p['endMs']

for row in raw:
    for key in ['sample', 'readSample', 'failure']:
        if row.get(key):
            validate(row[key]); samples.append(row[key])
for row in builds:
    assert row['sourceBefore'] == row['sourceAfter']
    for p, h in row['sourceBefore'].items(): bind(Path(row['root']) / p, h)
    report = row['report']
    bind(report['zipPath'], report['zipSha256'])
    for p, h in report['files'].items(): bind(Path(report['outputDirectory']) / p, h)
    stored = Path(row['root']) / '.aigame/local/builds' / (row['profile'] + '.json')
    assert read(stored) == report
    bind(stored); bind(Path(report['outputDirectory']) / 'BUILD-MANIFEST.json')
    if row['mode'] == 'observed':
        assert row['sample']['state'] == 'SUCCEEDED'
        for phase in contract['phases']:
            if phase != 'build-report-read': assert any(r['phase'] == phase for r in row['sample']['records'])
        assert sum(r['phase'] == 'build-source-revision' for r in row['sample']['records']) == 3
    else: assert row['sample'] is None
for preset in ['2d', '3d', 'mixed']:
    for profile in ['development', 'release']:
        pair = [r for r in builds if Path(r['root']).parts[-3] == preset and r['profile'] == profile]
        assert len(pair) == 2 and {r['mode'] for r in pair} == {'default', 'observed'}
        assert pair[0]['report']['files'] == pair[1]['report']['files']
        assert pair[0]['report']['reproducibleCoreHash'] == pair[1]['report']['reproducibleCoreHash']
assert len(samples) == 31 and sum('failure' in r for r in raw) == 12
controls = []
example = next(r['sample'] for r in builds if r['sample'])
for name in ['duration', 'parent', 'overflow', 'format', 'root-state']:
    s = copy.deepcopy(example)
    if name == 'duration': s['records'][0]['durationMs'] += 1
    if name == 'parent': s['records'][1]['parentId'] = 1
    if name == 'overflow': s['droppedRecords'] = 1
    if name == 'format': s['format'] = 'unknown'
    if name == 'root-state': s['state'] = 'FAILED'
    try: validate(s)
    except AssertionError: controls.append({'id': name, 'status': 'REJECTED'})
    else: raise AssertionError(name)
protected = read('artifacts/engine-functional/r17-workspace-phase-observer-pair/audit-axljJa/record.json')['protected']
for p, h in protected.items(): bind(p, h)
out = Path(tempfile.mkdtemp(prefix='record-', dir=ROOT / 'artifacts/engine-functional/r17-game-build-phases'))
record = {'identity': 'r17-game-build-phases-record/2', 'status': 'PASS_SELECTED_BUILD_PHASE_IMPLEMENTATION',
          'baseline': baseline, 'failedChecker': failed, 'final': final, 'checks': [{'path': p, 'cases': n} for p, n in checks],
          'builds': 12, 'readReports': 12, 'invalidConfigFailures': 12, 'snapshots': 31, 'controls': controls,
          'checkerCorrection': 'Original test identities and assertions preserved; only remove unused existsSync import and exclude declared out/ build outputs from source inventory. Output payload/ZIP hashes remain independently checked. Initial0/4 and subsequent1/4 failures retained.',
          'execution': [{'command': 'npx tsc --noEmit', 'session': 37003, 'exitCode': 0},
                        {'command': 'npx oxlint studio/workspace/workspace-command-cost.ts studio/workspace/studio-game-build-service.ts scripts/engine/check-r17-game-build-phases.mjs', 'chunk': '42bb92', 'exitCode': 0}],
          'hashes': bindings, 'protected': protected, 'qualification': 'NOT_RUN', 'formalAdmission': False,
          'limits': contract['limits']}
write(out / 'record.json', record)
port = {'path': (out / 'record.json').relative_to(ROOT).as_posix(), 'sha256': sha(out / 'record.json'),
        'contract': 'docs/design/R17-GAME-BUILD-PHASES-v2.json', 'status': record['status'], 'builds': 12,
        'readReports': 12, 'invalidConfigFailures': 12, 'snapshots': 31, 'negativeControls': 5,
        'limits': contract['limits'], 'qualification': 'NOT_RUN', 'formalAdmission': False}
docs = [Path('docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'), Path('docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json'), Path('docs/ENGINE-FRAMEWORK-WORKFLOW.md')]
status, assembly = map(read, docs[:2]); old_status, old_assembly = copy.deepcopy(status), copy.deepcopy(assembly)
assert 'currentGameBuildPhases' not in status
before = {str(p): sha(p) for p in docs}
for p in docs: (out / ('before-' + p.name)).write_bytes((ROOT / p).read_bytes())
note = ('构建服务实际阶段观察v2完成，保留v1命令选择和行为；默认无观察记录。三个预设×开发/发布×默认/观察共12构建，源码不变且成对有效载荷哈希一致；12报告读取及12非法配置失败保留原报告，31阶段快照和5错误证据反例通过。'
        '原v1检查7/7、报告边界8/8、最终哈希宽度2/2、实际架构守卫4/4、类型及lint通过。保留初始0/4失败和检查器误把out构建输出算源码的1/4失败；修正清单后4/4。'
        '记录原生准备、源修订、复制、哈希、ZIP和报告写入等实际同步工作；未将嵌套时间相加。完整冷进程采样、MCP跨进程观察传递、模块内部细分和v2观察开销仍待完成。上一轮18进程对照绑定旧观察器修订，不能作本次v2性能资格，正式33/48不变。')
status['currentGameBuildPhases'] = port
status['next'] = ('已完成普通构建服务v2阶段记录，见currentGameBuildPhases；继续冷构建的独立进程采样及MCP/打包入口的阶段传递，复用已有产物和原始失败，不能用本轮功能构建代替冷尾部资格。R16内存/完整GPU帧与正式依赖、R18和第二物理音频暂缓保持。')
assembly['references']['gameBuildPhases'] = port; assembly['latestGameBuildPhases'] = port
assembly['remainingWork']['internal-phase-attribution'] += ' ' + note
selected = ['P88-02-C4', 'P89-02-C2']
for c in assembly['cases']:
    if c['id'] in selected: c['evidence'].append('gameBuildPhases'); c['reconciliation'] += ' ' + note
write(docs[1], assembly); status['currentOriginalCaseAssembly']['sha256'] = sha(docs[1]); write(docs[0], status)
workflow = (ROOT / docs[2]).read_text(encoding='utf-8'); heading, newline, rest = workflow.partition('\n')
entry = '2026-10-12 R17构建阶段观察：' + note + ' 见[阶段实现证据](../' + port['path'] + ')。入口：`node scripts/engine/check-r17-game-build-phases.mjs`。'
(ROOT / docs[2]).write_bytes((heading + newline + '\n' + entry + '\n' + rest).encode())
current, mapped = map(read, docs[:2]); assert current.pop('currentGameBuildPhases') == port
assert current['currentOriginalCaseAssembly']['sha256'] == sha(docs[1])
current['currentOriginalCaseAssembly'] = old_status['currentOriginalCaseAssembly']; current['next'] = old_status['next']; assert current == old_status
assert mapped['references'].pop('gameBuildPhases') == port and mapped.pop('latestGameBuildPhases') == port
assert mapped['remainingWork']['internal-phase-attribution'] == old_assembly['remainingWork']['internal-phase-attribution'] + ' ' + note
mapped['remainingWork']['internal-phase-attribution'] = old_assembly['remainingWork']['internal-phase-attribution']
for c, old in zip(mapped['cases'], old_assembly['cases'], strict=True):
    if c['id'] in selected:
        assert c['evidence'].pop() == 'gameBuildPhases' and c['reconciliation'] == old['reconciliation'] + ' ' + note
        c['reconciliation'] = old['reconciliation']
assert mapped == old_assembly
assert (ROOT / docs[2]).read_text(encoding='utf-8').replace('\n' + entry + '\n', '', 1) == workflow
assert all(sha(p) == h for p, h in protected.items())
write(out / 'registration.json', {'identity': 'r17-game-build-phases-registration/2', 'audit': port,
      'before': before, 'after': {str(p): sha(p) for p in docs}, 'protected': protected,
      'qualification': 'NOT_RUN', 'formalAdmission': False})
print(json.dumps({'path': str(out / 'record.json'), 'sha256': sha(out / 'record.json'), 'bindings': len(bindings), 'status': record['status']}))
