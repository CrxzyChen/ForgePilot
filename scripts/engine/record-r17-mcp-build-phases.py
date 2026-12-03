"""Verify complete MCP build replies, phase metadata and artifacts, then register."""
import copy
import hashlib
import json
import math
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
def read(p): return json.loads((ROOT / p).read_text(encoding='utf-8'))
def sha(p):
    with (ROOT / p).open('rb') as f: return hashlib.file_digest(f, 'sha256').hexdigest()
def write(p, v): (ROOT / p).write_bytes((json.dumps(v, ensure_ascii=False, indent=2) + '\n').encode())
assert len(sys.argv) == 2
gate_path = Path(sys.argv[1]).resolve()
gate = read(gate_path)
bindings = {}
def bind(p, expected=None):
    h = sha(p)
    if expected is not None: assert h == expected, p
    bindings[str(p)] = h
    return h
bind(Path(__file__).resolve()); bind(gate_path)
assert len(gate['cases']) == 7 and all(c['status'] == 'PASS' for c in gate['cases'])
assert not gate['failures'] and not gate['skips'] and not gate['changedInputs']
for p, h in (gate['hashes'] | gate['artifactHashes']).items(): bind(p, h)
raw_path = Path(next(p for p in gate['artifactHashes'] if p.endswith('observations.json')))
raw = read(raw_path); journeys = [r for r in raw if 'preset' in r]
assert len(journeys) == 6
fixture = read('artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json')
counts = {'calls': 0, 'builds': 0, 'observedReads': 0, 'invalidSelections': 0, 'configFailures': 0, 'defaultFinalReads': 0, 'snapshots': 0}
def check_snapshot(s, name, state):
    assert s['format'] == 'workspace-command-cost/2' and s['command'] == name and s['state'] == state
    assert s['complete'] and s['droppedRecords'] == 0 and s['maxRecords'] == 128 and s['maxReturnedBytes'] == 65536
    assert s['timing'] == 'inclusive-monotonic-wall-time-not-additive'
    assert 1 <= len(s['records']) <= 128 and len(json.dumps(s).encode()) <= 65536
    for i, r in enumerate(s['records']):
        assert r['id'] == i and r['status'] in ['SUCCEEDED', 'FAILED']
        assert all(math.isfinite(r[k]) for k in ['startMs', 'endMs', 'durationMs'])
        assert r['startMs'] >= 0 and r['durationMs'] == r['endMs'] - r['startMs'] >= 0
        if not i: assert r['phase'] == 'command' and r['parentId'] is None and r['startMs'] == 0 and r['status'] == state
        else:
            assert isinstance(r['parentId'], int) and 0 <= r['parentId'] < i
            p = s['records'][r['parentId']]
            assert p['startMs'] <= r['startMs'] <= r['endMs'] <= p['endMs']
def validate_reply(call, line):
    reply = json.loads(line)
    assert reply == call['reply'] and len(line) == call['bytes']
    result = reply['result']; data = result['structuredContent']
    assert json.loads(result['content'][0]['text']) == data
    assert len(line) <= 3 * (1048576 if result['isError'] else 262144) + 8192
    return result, data

selected_example = None
for row in journeys:
    assert row['status'] == 'PASS' and row['sourceRestored'] and row['outputUnchangedOnFailure']
    seed = next(s for s in fixture['presets'] if s['preset'] == row['preset'])
    root = Path(row['root'])
    for p, h in seed['sourceHashes'].items(): bind(root / p, h)
    actual = {p.relative_to(root).as_posix(): bind(p) for p in root.rglob('*') if p.is_file() and '.aigame' not in p.relative_to(root).parts and p.relative_to(root).parts[0] != 'out'}
    assert actual == seed['sourceHashes']
    wire = raw_path.parent / (row['preset'] + '-' + row['entry'] + '-wire.jsonl')
    lines = wire.read_bytes().splitlines(keepends=True)
    assert len(lines) == len(row['calls']) == 16
    discovery = read(raw_path.parent / (row['preset'] + '-' + row['entry'] + '-discovery.json'))
    assert discovery['exit'] == 0
    for name in ['build.windows', 'build.read_report']:
        tool = next(t for t in json.loads(discovery['stdout'])['result']['tools'] if t['name'] == name)
        assert tool['inputSchema']['properties']['costObservation'] == {'enum': ['workspace-command-cost/2']}
    reports = {}
    for i, (call, line) in enumerate(zip(row['calls'], lines, strict=True)):
        counts['calls'] += 1
        result, data = validate_reply(call, line)
        if i < 8:
            assert not result['isError']
            profile = ['development', 'release'][i // 4]
            observed = (i % 4) >= 2 or i % 2 == 1
            assert call['name'] == ('build.read_report' if i % 2 else 'build.windows')
            assert call['args'] == {'profile': profile, **({'costObservation': 'workspace-command-cost/2'} if observed else {})}
            assert data['profile'] == profile and data['ok'] and 'costObservation' not in data
            if not i % 2:
                counts['builds'] += 1
                bind(call['archiveEvidence'], data['zipSha256'])
                for p, h in data['files'].items(): bind(Path(data['outputDirectory']) / p, h)
                if profile in reports:
                    assert reports[profile]['files'] == data['files']
                    assert reports[profile]['reproducibleCoreHash'] == data['reproducibleCoreHash']
                reports[profile] = data
            else:
                counts['observedReads'] += 1
                assert data == reports[profile]
            if observed:
                sample = result['_meta']['ai-game/build-cost']; check_snapshot(sample, call['name'], 'SUCCEEDED'); counts['snapshots'] += 1
                if i % 2:
                    assert any(r['phase'] == 'build-report-read' for r in sample['records'])
                    assert not any(r['phase'] == 'build-archive' for r in sample['records'])
                else:
                    selected_example = copy.deepcopy(sample)
                    for phase in ['build-native-prepare', 'build-archive', 'build-report-write']: assert any(r['phase'] == phase for r in sample['records'])
            else: assert '_meta' not in result
        elif i < 13:
            counts['invalidSelections'] += 1
            assert result['isError'] and data['code'] == 'BUILD_COST_SELECTION_INVALID' and data['details']['operationStatus'] == 'NOT_DISPATCHED' and '_meta' not in result
        elif i < 15:
            counts['configFailures'] += 1
            assert result['isError'] and data['code'] == 'BUILD_CONFIG_INVALID'
            assert data['details']['path'] == 'build/windows.development.json' and data['details']['cause']['code'] == 'SyntaxError'
            if i == 13: assert '_meta' not in result
            else:
                assert data == row['calls'][13]['reply']['result']['structuredContent']
                sample = result['_meta']['ai-game/build-cost']; check_snapshot(sample, 'build.windows', 'FAILED'); counts['snapshots'] += 1
                assert any(r['phase'] == 'build-config-read' and r['status'] == 'FAILED' for r in sample['records'])
        else:
            counts['defaultFinalReads'] += 1
            assert not result['isError'] and '_meta' not in result and data == reports['development']
    for profile, report in reports.items():
        receipt = root / '.aigame/local/builds' / (profile + '.json')
        assert read(receipt) == report
        bind(receipt); bind(report['zipPath'], report['zipSha256'])
assert counts == {'calls': 96, 'builds': 24, 'observedReads': 24, 'invalidSelections': 30, 'configFailures': 12, 'defaultFinalReads': 6, 'snapshots': 42}
controls = []
for name in ['state', 'parent', 'duration', 'version', 'incomplete']:
    s = copy.deepcopy(selected_example)
    if name == 'state': s['state'] = 'FAILED'
    if name == 'parent': s['records'][1]['parentId'] = 1
    if name == 'duration': s['records'][0]['durationMs'] += 1
    if name == 'version': s['format'] = 'unknown'
    if name == 'incomplete': s['complete'] = False
    try: check_snapshot(s, 'build.windows', 'SUCCEEDED')
    except AssertionError: controls.append({'id': name, 'status': 'REJECTED'})
    else: raise AssertionError(name)
checks = [('artifacts/engine-functional/R17/mcp-build-phase-discovery/run-mD3fkL/result.json', 1),
          ('artifacts/engine-functional/R17/P88-02-build-report-mcp/run-1gsFCj/result.json', 3),
          ('artifacts/r10-architecture/P68-01/run-qdVC7L/result.json', 4)]
for p, n in checks:
    r = read(p); assert len(r['cases']) == n and all(c['status'] == 'PASS' for c in r['cases']) and not r['failures'] and not r['skips']; bind(p)
baseline = 'artifacts/engine-functional/R17/mcp-build-phase-discovery/run-Es5M7h/result.json'
b = read(baseline); assert b['status'] == 'FAIL' and len(b['failures']) == 1 and not b['skips']; bind(baseline)
protected = read('artifacts/engine-functional/r17-game-build-phases/record-uzk1patp/record.json')['protected']
for p, h in protected.items(): bind(p, h)
out = Path(tempfile.mkdtemp(prefix='record-', dir=ROOT / 'artifacts/engine-functional/r17-mcp-build-phases'))
limits = read('docs/design/R17-MCP-BUILD-PHASES-v1.json')['limits']
record = {'identity': 'r17-mcp-build-phases-record/1', 'status': 'PASS_SELECTED_CROSS_PROCESS_BUILD_PHASES', 'counts': counts,
          'gate': str(gate_path), 'baseline': baseline, 'checks': checks, 'negativeControls': controls, 'hashes': bindings, 'protected': protected,
          'execution': [{'command': 'npx tsc --noEmit', 'chunk': '8230e3', 'exitCode': 0}, {'command': 'targeted oxlint', 'chunk': '97d3eb', 'exitCode': 0}],
          'limits': limits, 'qualification': 'NOT_RUN', 'formalAdmission': False}
write(out / 'record.json', record)
port = {'path': (out / 'record.json').relative_to(ROOT).as_posix(), 'sha256': sha(out / 'record.json'), 'status': record['status'],
        'contract': 'docs/design/R17-MCP-BUILD-PHASES-v1.json', 'counts': counts, 'negativeControls': 5,
        'limits': limits, 'qualification': 'NOT_RUN', 'formalAdmission': False}
docs = [Path('docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'), Path('docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json'), Path('docs/ENGINE-FRAMEWORK-WORKFLOW.md')]
status, assembly = map(read, docs[:2]); old_status, old_assembly = copy.deepcopy(status), copy.deepcopy(assembly)
assert 'currentMcpBuildPhases' not in status
before = {str(p): sha(p) for p in docs}
for p in docs: (out / ('before-' + p.name)).write_bytes((ROOT / p).read_bytes())
note = ('普通source和私有Rust/Electron打包MCP支持显式costObservation=workspace-command-cost/2，阶段通过响应_meta返回，原报告/错误正文及256KiB报告、完整线帧预算保持。'
        '三预设两入口96完整响应：24构建/24观察读取/30无副作用非法选择拒绝/12原配置错误/6失败后默认读取；42快照、5独立错误证据反例通过，默认请求无元数据泄漏。'
        'tools/list失败基线0/1保留，当前发现1/1、端到端7/7、原MCP报告边界3/3、架构4/4及类型/lint通过。'
        '私有交付未安装或替换活动客户端；该记录覆盖callTool到settlement，不覆盖进程启动/模块加载/输出排队/客户端接收，也不是冷延迟或观察扰动资格。正式33/48不变。')
status['currentMcpBuildPhases'] = port
status['next'] = ('已完成普通source/打包MCP构建阶段元数据传递，见currentMcpBuildPhases。继续冻结并执行冷构建独立进程采样，分别记录启动/请求到完整返回及已实现阶段，不把callTool内部时间当进程/传输时间。保留既有失败、R16正式依赖/内存/GPU缺口、R18和第二物理音频暂缓。')
assembly['references']['mcpBuildPhases'] = port; assembly['latestMcpBuildPhases'] = port
assembly['remainingWork']['internal-phase-attribution'] += ' ' + note
selected = ['P88-02-C4', 'P89-02-C2']
for c in assembly['cases']:
    if c['id'] in selected: c['evidence'].append('mcpBuildPhases'); c['reconciliation'] += ' ' + note
write(docs[1], assembly); status['currentOriginalCaseAssembly']['sha256'] = sha(docs[1]); write(docs[0], status)
workflow = (ROOT / docs[2]).read_text(encoding='utf-8'); heading, newline, rest = workflow.partition('\n')
entry = '2026-10-12 R17 MCP构建阶段传递：' + note + ' 见[跨进程证据](../' + port['path'] + ')。'
(ROOT / docs[2]).write_bytes((heading + newline + '\n' + entry + '\n' + rest).encode())
current, mapped = map(read, docs[:2]); assert current.pop('currentMcpBuildPhases') == port
assert current['currentOriginalCaseAssembly']['sha256'] == sha(docs[1])
current['currentOriginalCaseAssembly'] = old_status['currentOriginalCaseAssembly']; current['next'] = old_status['next']; assert current == old_status
assert mapped['references'].pop('mcpBuildPhases') == port and mapped.pop('latestMcpBuildPhases') == port
assert mapped['remainingWork']['internal-phase-attribution'] == old_assembly['remainingWork']['internal-phase-attribution'] + ' ' + note
mapped['remainingWork']['internal-phase-attribution'] = old_assembly['remainingWork']['internal-phase-attribution']
for c, old in zip(mapped['cases'], old_assembly['cases'], strict=True):
    if c['id'] in selected:
        assert c['evidence'].pop() == 'mcpBuildPhases' and c['reconciliation'] == old['reconciliation'] + ' ' + note
        c['reconciliation'] = old['reconciliation']
assert mapped == old_assembly
assert (ROOT / docs[2]).read_text(encoding='utf-8').replace('\n' + entry + '\n', '', 1) == workflow
assert all(sha(p) == h for p, h in protected.items())
write(out / 'registration.json', {'identity': 'r17-mcp-build-phases-registration/1', 'audit': port, 'before': before,
      'after': {str(p): sha(p) for p in docs}, 'protected': protected, 'qualification': 'NOT_RUN', 'formalAdmission': False})
print(json.dumps({'path': str(out / 'record.json'), 'sha256': sha(out / 'record.json'), 'status': record['status'], 'counts': counts, 'bindings': len(bindings)}))
