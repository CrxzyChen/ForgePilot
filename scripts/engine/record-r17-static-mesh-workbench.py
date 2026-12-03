"""Register actual mesh-to-resource journeys and the tab lifetime regression fix."""
import copy
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional'


def read(p):
    return json.loads((ROOT / p).read_text(encoding='utf8'))


def sha(p):
    with (ROOT / p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def ref(p):
    return {'path': str(p).replace('\\', '/'), 'sha256': sha(p)}


def write(p, value):
    (ROOT / p).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


paths = {
    'workbench': BASE / 'R17/static-mesh-workbench/run-KMRqzJ/result.json',
    'panelLifetime': BASE / 'R17/static-upload-tab-lifetime/run-EPePzj/result.json',
    'inheritedSprite': BASE / 'R17/static-upload-inherited-gui-controls/run-aoE00q/result.json',
    'inheritedLegacy': BASE / 'R17/static-upload-inherited-legacy-gui-controls/run-cLJACD/result.json',
    'dependencyGuard': ROOT / 'artifacts/r10-architecture/P68-01/run-mmyuvi/result.json',
}
bindings, data, raw = {}, {}, {}
for (key, p), count in zip(paths.items(), [2, 1, 1, 1, 4], strict=True):
    d = read(p)
    assert d['status'] == 'PASS' and len(d['cases']) == count
    assert all(c['status'] == 'PASS' for c in d['cases'])
    assert not d['failures'] and not d['skips'] and not d.get('changedInputs', [])
    data[key] = d
    bindings[str(p)] = sha(p)
    for field in ['hashes', 'artifactHashes']:
        for source, digest in d.get(field, {}).items():
            assert sha(source) == digest, (key, source)
            bindings[source] = digest
    observations = [a for a in d.get('artifactHashes', {}) if a.endswith('observations.json')]
    if observations:
        raw[key] = read(observations[0])
for key, count in [('panelLifetime', 27), ('inheritedSprite', 15), ('inheritedLegacy', 34)]:
    assert raw[key]['status'] == 'PASS' and len(raw[key]['cases']) == count
    assert len({c['id'] for c in raw[key]['cases']}) == count
    assert all(c['status'] == 'PASS' for c in raw[key]['cases'])
assert [c['id'] for c in data['workbench']['cases']] == ['obj', 'glb']
assert len(raw['workbench']) == 2
for row, count in zip(raw['workbench'], [2, 3], strict=True):
    assert row['status'] == 'PASS' and len(row['locations']) == count
    assert 0 < row['staticReadCount'] <= 512 and row['cleanup'] == []
    assert row['stopped']['graceful'] and not row['stopped']['forced'] and row['stopped']['closeWitness']['teardownComplete']
    assert row['projectCloseRetired'] and row['sourceUnchanged'] and row['reopened']['sessionId'] is None
    assert row['applicationExit']['code'] == 0
    for location in row['locations']:
        assert location['readonly'] and location['imageCount'] == 0
        assert location['hash'] == row['resourceTarget']['hash'] and location['path'] == row['resourceTarget']['path']

baseline_path = BASE / 'R17/static-mesh-workbench/run-hqLkB1/result.json'
baseline = read(baseline_path)
assert baseline['status'] == 'FAIL' and len(baseline['failures']) == 2 and not baseline['changedInputs']
assert all('Missing or disabled [data-static-upload-event]' in c['error'] for c in baseline['cases'])
checker = 'scripts/engine/check-r17-static-mesh-workbench.mjs'
key = next(k for k in baseline['sourceSnapshots'] if k.replace('\\', '/').endswith(checker))
frozen = baseline_path.parent / baseline['sourceSnapshots'][key]
assert sha(frozen) == baseline['hashes'][key]
assert frozen.read_text(encoding='utf8').replace('mkdtempSync,readdirSync,writeFileSync', 'mkdtempSync,writeFileSync').replace('\\"', '"') == (ROOT / checker).read_text(encoding='utf8')
old = (ROOT / 'scripts/engine/r17-static-upload-gui-controls-main.mjs').read_text(encoding='utf8')
new = (ROOT / 'scripts/engine/r17-static-upload-tab-lifetime-main.mjs').read_text(encoding='utf8')
start = old.index(" assert(await js(`!!document.querySelector('[data-action=\"static-uploads\"]')`)")
end = old.index(" writeFileSync(out+'/observations.json',JSON.stringify({status:'PASS',cases,calls},null,2));win.destroy();app.exit(0);", start)
assert old[start:end] in new

prior_path = BASE / 'r17-static-resource-open/open-audit-mcnf0x5o/audit.json'
prior = read(prior_path)
for p, h in prior['protected'].items():
    assert sha(p) == h
contracts = [Path('docs/design/R17-STATIC-MESH-WORKBENCH-v1.json'), Path('docs/design/R17-STATIC-UPLOAD-TAB-LIFETIME-v1.json')]
fixture = BASE / 'r17-static-mesh-workbench/fixture-KeyCKJ/fixture.json'
assert read(fixture)['status'] == 'COMPILED_NOT_WINDOW_VERIFIED'
fixture_failures = []
for p in (BASE / 'r17-static-mesh-workbench').glob('fixture-*/failure.json'):
    failure = read(p)
    assert failure['status'] == 'FAIL' and failure['noNativeWindowStarted']
    fixture_failures.append({'record': ref(p), 'stage': failure['stage'], 'sourceSnapshots': [ref(s) for s in p.parent.glob('prepare-before-*.mjs')]})
assert len(fixture_failures) == 2
docs = [Path('docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'), Path('docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json'), Path('docs/ENGINE-FRAMEWORK-WORKFLOW.md')]
status, assembly = map(read, docs[:2])
before_status, before_assembly = copy.deepcopy(status), copy.deepcopy(assembly)
assert 'currentStaticMeshWorkbench' not in status
out = Path(tempfile.mkdtemp(prefix='mesh-audit-', dir=BASE / 'r17-static-mesh-workbench'))
for p in docs:
    (out / ('before-' + p.name)).write_bytes((ROOT / p).read_bytes())
limits = [
    'Raw resource inspection only: actual OBJ text and GLB256byte hex, not model decoding/editing or unique scene-referrer navigation.',
    'Latest snapshot retention is bounded to one existing protocol-bounded result per project. The five-object diagnostic fixture and successful bounded reads do not establish process peak, mesh capacity, latency or observer overhead qualification.',
    'Other uploads (mesh instances/dynamic materials, controller palettes/dynamic geometry, internal/UI resources), complete cost attribution and observer/memory/GPU qualification remain pending.',
    'R16 formal dependency and R18 remain unreleased; second physical audio output remains deferred. Original24 R17 cases remain STATIC_MAPPING_NOT_RUN and formal task progress33/48.'
]
checks = [
    {'command': 'node node_modules/typescript/bin/tsc --noEmit', 'exitCode': 0, 'evidenceKind': 'EXEC_TOOL_TRANSCRIPT', 'scope': 'Final cache get/set implementation.'},
    {'command': 'node node_modules/oxlint/bin/oxlint (two production and four new checker/preparer files)', 'exitCode': 0, 'evidenceKind': 'EXEC_TOOL_TRANSCRIPT', 'scope': 'Final source; initial copied unused import/redundant escapes and mutable ref prop lint failures corrected. Ref ownership stays in Workbench behind explicit get/set callbacks.'},
    {'command': 'npm run check:studio-ui-contract', 'exitCode': 0, 'evidenceKind': 'EXEC_TOOL_TRANSCRIPT', 'scope': '14 tokens,11 surfaces and Copilot activity. Real GUI normal/260px150percent checks retained inside27 panel cases.'}
]
audit = {'identity': 'r17-static-mesh-workbench-audit/1', 'status': 'SCOPED_STATIC_MESH_WORKBENCH_AND_TAB_RETENTION_VERIFIED',
         'prior': ref(prior_path), 'contracts': [ref(p) for p in contracts], 'fixture': ref(fixture),
         'evidence': {key: ref(p) for key, p in paths.items()}, 'failureBaseline': ref(baseline_path), 'frozenChecker': ref(frozen),
         'preservedAssertions': 'Original OBJ/GLB failing checker unchanged except unused import/redundant quote escapes; all19 static panel assertions preserved verbatim before8 new lifecycle cases.',
         'fixtureFailures': fixture_failures, 'checks': checks,
         'counts': {'actualWorkbenchProjects': 2, 'actualCategoryOpenings': 5, 'staticPanelAndLifetime': 27, 'inheritedSprite': 15, 'inheritedLegacy': 34, 'dependencyGuard': 4},
         'sampling': [{'project': r['id'], 'explicitReadsUntilFirstMeshRecord': r['staticReadCount']} for r in raw['workbench']],
         'dimensions': {'functionalSafety': 'PASS_SCOPED_BYTE_OPEN_AND_LIFETIME', 'workloadCapacity': 'ONE_LATEST_PROTOCOL_BOUNDED_SNAPSHOT_ONLY_NOT_FULL_CAPACITY', 'performanceQualification': 'NOT_RUN', 'diagnostics': 'ACTUAL_UPLOAD_RECORDS_AND_RAW_RESOURCE_VIEW_NOT_MODEL_DECODE'},
         'visualInspection': 'Actual OBJ vertices and GLB material-settings screenshots from run-LcjIou inspected; exact source text/hex and readonly/category labels are visible. All five openings also have captured screenshots.',
         'hashes': bindings, 'recorder': ref(Path(__file__)), 'protected': prior['protected'], 'limitations': limits, 'qualification': 'NOT_RUN', 'formalAdmission': False}
write(out / 'audit.json', audit)
entry = {'status': audit['status'], 'contracts': audit['contracts'], 'audit': ref(out / 'audit.json'),
         'implementation': 'ACTUAL_MESH_RECORD_TO_RAW_VIEW_AND_PROJECT_OWNED_LATEST_STATIC_SNAPSHOT', 'remaining': limits, 'qualification': 'NOT_RUN', 'formalAdmission': False}
status['currentStaticMeshWorkbench'] = entry
assembly['references']['staticMeshWorkbench'] = entry
note = 'OBJ/GLB两个真实工作台旅程已通过：实际上传组分别180+16字节及64/16/4+180/16+180/16字节，原始资源文本/字节精确核对，五次类别定位、变化文件拒绝、正常关闭、项目退场均验证。首次真实旅程2/2失败暴露返回诊断页丢记录，已以项目/会话所有的单份最新静态快照修复；回页先核对宿主状态，项目/会话/版本变化或新读取清除旧记录，迟到结果不发布。面板27（原19+新增8）及继承15+34、类型/lint/UI/依赖检查通过；原案例与正式33/48不变，内存/性能资格未测。'
assembly['remainingWork']['system-resource-cost-attribution'] += ' ' + note
for case in assembly['cases']:
    if case['id'] in ['P88-02-C1', 'P88-02-C3', 'P88-02-C4']:
        case['reconciliation'] += ' ' + note
status['next'] = '静态资源四类已具有真实资源定位链路；继续补齐网格实例/动态材质、控制器调色板/动态几何等其余上传成本归因，再完成观察器与完整性能资格。R16音频/集成/内存收尾及R18仍按各自原始门槛推进；第二真实音频设备暂缓，不将当前局部通过提升为原案例通过。'
write(docs[1], assembly)
status['currentOriginalCaseAssembly']['sha256'] = sha(docs[1])
write(docs[0], status)
heading, newline, rest = (ROOT / docs[2]).read_text(encoding='utf8').partition('\n')
(ROOT / docs[2]).write_text(heading + newline + '\n2026-10-13 R17静态网格与标签保留：' + note + ' 见[独立审核](../' + (out / 'audit.json').relative_to(ROOT).as_posix() + ')。\n' + rest, encoding='utf8', newline='\n')
actual, mapped = map(read, docs[:2])
actual.pop('currentStaticMeshWorkbench')
for key in ['next', 'currentOriginalCaseAssembly']:
    actual[key] = before_status[key]
assert actual == before_status
mapped['references'].pop('staticMeshWorkbench')
mapped['remainingWork'] = before_assembly['remainingWork']
for case, old_case in zip(mapped['cases'], before_assembly['cases'], strict=True):
    if case['id'] in ['P88-02-C1', 'P88-02-C3', 'P88-02-C4']:
        assert case['reconciliation'] == old_case['reconciliation'] + ' ' + note
        case['reconciliation'] = old_case['reconciliation']
assert mapped == before_assembly
for p, h in prior['protected'].items():
    assert sha(p) == h
write(out / 'registration.json', {'audit': entry['audit'], 'docs': {str(p): sha(p) for p in docs}, 'protected': prior['protected'], 'qualification': 'NOT_RUN', 'formalAdmission': False})
print(json.dumps({'audit': entry['audit'], 'status': entry['status'], 'counts': audit['counts']}))
