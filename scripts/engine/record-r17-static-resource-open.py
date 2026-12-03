"""Record scoped byte opening evidence without promoting original round cases."""
import copy
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional'


def read(path):
    return json.loads((ROOT / path).read_text(encoding='utf8'))


def sha(path):
    with (ROOT / path).open('rb') as file:
        return hashlib.file_digest(file, 'sha256').hexdigest()


def ref(path):
    return {'path': str(path).replace('\\', '/'), 'sha256': sha(path)}


def write(path, value):
    (ROOT / path).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


paths = {
    'bytes': BASE / 'R17/static-resource-bytes/run-e46G6n/result.json',
    'document': BASE / 'R17/static-resource-document/run-sPfdu7/result.json',
    'streamingSourceRegression': BASE / 'R17/static-upload-source-host/run-M0SYL4/result.json',
    'view': BASE / 'R17/static-resource-view/run-8Jy97f/result.json',
    'workbench': BASE / 'R17/static-resource-workbench/run-S8qvpK/result.json',
    'panel': BASE / 'R17/static-upload-gui-controls/run-klUFZv/result.json',
    'inheritedSprite': BASE / 'R17/static-upload-inherited-gui-controls/run-v084vJ/result.json',
    'inheritedLegacy': BASE / 'R17/static-upload-inherited-legacy-gui-controls/run-9ANSiG/result.json',
    'dependencyGuard': ROOT / 'artifacts/r10-architecture/P68-01/run-AQuBJQ/result.json',
}
expected = [6, 18, 8, 1, 2, 1, 1, 1, 4]
bindings, reuse, reports, raw = {}, [], {}, {}
view_file = (ROOT / 'studio/electron/renderer/StaticResourceView.tsx').resolve()
for (key, path), count in zip(paths.items(), expected, strict=True):
    report = read(path)
    assert report['status'] == 'PASS' and len(report['cases']) == count, key
    assert all(case['status'] == 'PASS' for case in report['cases']), key
    assert not report['failures'] and not report['skips'] and not report.get('changedInputs', []), key
    reports[key] = report
    bindings[str(path)] = sha(path)
    for field in ['hashes', 'artifactHashes']:
        for source, digest in report.get(field, {}).items():
            actual = sha(source)
            if actual != digest:
                # Final change only adds a category label in the resource view.
                # These gates do not render that view or inspect its labels.
                assert key in ['panel', 'inheritedSprite', 'inheritedLegacy', 'dependencyGuard'], (key, source)
                assert (ROOT / source).resolve() == view_file, (key, source)
                snapshot = report.get('sourceSnapshots', {}).get(source)
                if snapshot:
                    frozen = path.parent / snapshot
                    assert sha(frozen) == digest
                    bindings[str(frozen)] = digest
                reuse.append({'evidence': key, 'source': source, 'testedSha256': digest, 'currentSha256': actual,
                              'reason': 'Only category text was added to StaticResourceView after this gate. No panel, IPC, dependency edge, token or CSS changed. Final real-view and full-Workbench gates cover the new label.'})
            bindings[source] = actual
    observations = [a for a in report.get('artifactHashes', {}) if a.endswith('observations.json')]
    if observations:
        raw[key] = read(observations[0])

for key, count in [('view', 6), ('panel', 19), ('inheritedSprite', 15), ('inheritedLegacy', 34)]:
    assert raw[key]['status'] == 'PASS' and len(raw[key]['cases']) == count
    assert len({c['id'] for c in raw[key]['cases']}) == count
    assert all(c['status'] == 'PASS' for c in raw[key]['cases'])
assert len(raw['workbench']) == 2
for case in reports['workbench']['cases']:
    details = case['details']
    assert all(details[k] for k in ['fullApp', 'normalStop', 'projectCloseRetired', 'reopenedOwnerEmpty', 'studioRuntimeUnchanged'])
    assert details['resourceOpened'].endswith('.png')

failures = []
for relative, reason in [
    ('R17/static-upload-gui-controls/run-PgU2Hp/result.json', 'Before implementation, actual isolated preload lacks the new byte port.'),
    ('R17/static-resource-bytes/run-hO2KvX/result.json', 'Three image cases failed because the probe selected game-runtime.exe. Corrected to ai-game-player.exe, which owns the inspection flag; production main already selected Player.'),
    ('R17/static-resource-view/run-q81NL3/result.json', 'Probe top-level await in executeJavaScript was invalid; replaced with async IIFE. No production change.'),
    ('R17/static-resource-view/run-6mrQ56/result.json', 'Four controls passed, then a probe newline escaped incorrectly inside a JavaScript string; corrected probe only.'),
]:
    path = BASE / relative
    data = read(path)
    assert data['status'] == 'FAIL' and data['failures']
    failures.append({'result': ref(path), 'reason': reason, 'failedCases': len(data['failures']),
                     'passedCases': sum(c['status'] == 'PASS' for c in data['cases'])})

prior_path = BASE / 'r17-static-upload-workbench/panel-audit-h7p21p3r/audit.json'
prior = read(prior_path)
for path, digest in prior['protected'].items():
    assert sha(path) == digest
contract = Path('docs/design/R17-STATIC-RESOURCE-OPEN-v1.json')
docs = [Path('docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'),
        Path('docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json'), Path('docs/ENGINE-FRAMEWORK-WORKFLOW.md')]
status, assembly = map(read, docs[:2])
before_status, before_assembly = copy.deepcopy(status), copy.deepcopy(assembly)
assert 'currentStaticResourceOpen' not in status
out = Path(tempfile.mkdtemp(prefix='open-audit-', dir=BASE / 'r17-static-resource-open'))
for path in docs:
    (out / ('before-' + path.name)).write_bytes((ROOT / path).read_bytes())
limits = [
    'Two complete native Workbench journeys cover actual standalone PNG upload targets and displayed bytes. OBJ/GLB byte delivery and renderer views use controlled resources; these are raw resource inspection, not native mesh upload-to-model decoding journeys.',
    '64MiB is an admitted file limit, not a peak-memory or latency qualification. IPC copies, browser digest, image decoding and Blob retention costs remain unqualified. One pending host read and one retained verified document do not prove whole-process memory bounds.',
    'Other upload categories and numeric observer/memory/GPU/full qualification remain pending. R16 formal dependency and R18 remain unreleased; second physical audio output remains deferred.',
    'Original R17 cases remain STATIC_MAPPING_NOT_RUN; formal task progress remains33/48. Prior panel/source audits remain historical with their original limitations, superseded only for this implemented opening slice.'
]
checks = [
    {'command': 'node node_modules/typescript/bin/tsc --noEmit', 'exitCode': 0, 'evidenceKind': 'EXEC_TOOL_TRANSCRIPT', 'scope': 'Final category-label source revision; session completed directly.'},
    {'command': 'node node_modules/oxlint/bin/oxlint (nine production and eight checker/preparer files)', 'exitCode': 0, 'evidenceKind': 'EXEC_TOOL_TRANSCRIPT', 'scope': 'Final production and harness source revision.'},
    {'command': 'npm run check:studio-ui-contract', 'exitCode': 0, 'evidenceKind': 'EXEC_TOOL_TRANSCRIPT', 'scope': '14 tokens,11 surfaces and activity checks. Subsequent category text does not change tokens, CSS or dependency edges; final view geometry and full Workbench verified separately.'},
]
audit = {'identity': 'r17-static-resource-open-audit/1', 'status': 'SCOPED_STATIC_RESOURCE_BYTES_AND_WORKBENCH_OPEN_VERIFIED',
         'contract': ref(contract), 'prior': ref(prior_path), 'evidence': {key: ref(path) for key, path in paths.items()},
         'counts': {'byteReader': 6, 'documentAdmission': 18, 'streamingSourceRegression': 8, 'controlledView': 6,
                    'fullWorkbenchProjects': 2, 'panel': 19, 'inheritedSprite': 15, 'inheritedLegacy': 34, 'dependencyGuard': 4},
         'checks': checks, 'retainedFailures': failures, 'evidenceReuse': reuse,
         'visualInspection': 'Final view-CnARDS OBJ/GLB260px150percent screenshots inspected: bounded scrolling, wrapped path/hash, readonly focus and explicit raw/no-model-decode labels. Actual Workbench PNG preview also inspected; final category-label build has two fresh full journeys.',
         'hashes': bindings, 'recorder': ref(Path(__file__)), 'protected': prior['protected'],
         'limitations': limits, 'qualification': 'NOT_RUN', 'formalAdmission': False}
write(out / 'audit.json', audit)
entry = {'status': audit['status'], 'contract': ref(contract), 'audit': ref(out / 'audit.json'),
         'implementation': 'TRUSTED_BOUNDED_BINARY_READ_EXACT_BYTE_HASH_READONLY_WORKBENCH',
         'remaining': limits, 'qualification': 'NOT_RUN', 'formalAdmission': False}
status['currentStaticResourceOpen'] = entry
assembly['references']['staticResourceOpen'] = entry
note = '静态资源只读打开已接通真实工作台：64MiB受限字节读取、同字节图片检查、渲染端SHA256、草稿/文档/会话/项目失效保护及预览替换释放；图片显示，OBJ/GLB仅原始文本/字节查看。字节6、实际打开函数18、原来源回归8、受控视图6和两个真实Workbench项目通过，既有面板19+15+34保留，最终类型/lint及适用UI/依赖检查通过。保留初始缺口和探针错误；文件限制不等于内存峰值资格，正式33/48不变。'
assembly['remainingWork']['system-resource-cost-attribution'] += ' ' + note
for case in assembly['cases']:
    if case['id'] in ['P88-02-C1', 'P88-02-C3', 'P88-02-C4']:
        case['reconciliation'] += ' ' + note
status['next'] = '继续最早可执行遗留：补齐静态网格实际上传记录至原始资源视图的真实Workbench链路，明确其不是模型解码验收；随后推进其他上传类别/完整成本归因及观察器性能与内存资格。保持R16正式依赖、R18和原始案例门槛；不重跑无变化长测，第二真实音频设备继续暂缓。'
write(docs[1], assembly)
status['currentOriginalCaseAssembly']['sha256'] = sha(docs[1])
write(docs[0], status)
heading, newline, rest = (ROOT / docs[2]).read_text(encoding='utf8').partition('\n')
(ROOT / docs[2]).write_text(heading + newline + '\n2026-10-13 R17静态资源打开：' + note + ' 见[独立审核](../' + (out / 'audit.json').relative_to(ROOT).as_posix() + ')。\n' + rest, encoding='utf8', newline='\n')
actual, mapped = map(read, docs[:2])
actual.pop('currentStaticResourceOpen')
for key in ['next', 'currentOriginalCaseAssembly']:
    actual[key] = before_status[key]
assert actual == before_status
mapped['references'].pop('staticResourceOpen')
mapped['remainingWork'] = before_assembly['remainingWork']
for case, old in zip(mapped['cases'], before_assembly['cases'], strict=True):
    if case['id'] in ['P88-02-C1', 'P88-02-C3', 'P88-02-C4']:
        assert case['reconciliation'] == old['reconciliation'] + ' ' + note
        case['reconciliation'] = old['reconciliation']
assert mapped == before_assembly
for path, digest in prior['protected'].items():
    assert sha(path) == digest
write(out / 'registration.json', {'audit': entry['audit'], 'docs': {str(p): sha(p) for p in docs},
                                 'protected': prior['protected'], 'qualification': 'NOT_RUN', 'formalAdmission': False})
print(json.dumps({'audit': entry['audit'], 'status': entry['status'], 'counts': audit['counts']}))
