"""Audit current UI image source evidence; preserve formal admission boundaries."""
import copy
import hashlib
import json
import re
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional'
WORK = BASE / 'r17-frame-image-source'
CACHE = {}

def read(p):
    return json.loads(Path(p).read_text(encoding='utf8'))

def sha(p):
    p = Path(p).resolve()
    s = p.stat()
    key = (str(p), s.st_size, s.st_mtime_ns)
    if key not in CACHE:
        with p.open('rb') as f:
            CACHE[key] = hashlib.file_digest(f, 'sha256').hexdigest()
    return CACHE[key]

def ref(p):
    p = Path(p).resolve()
    return dict(path=p.relative_to(ROOT).as_posix(), sha256=sha(p))

def write(p, value):
    Path(p).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')

specs = [
    ('host', 'frame-image-source-host', 'Oz7RI7', 9),
    ('bytes', 'frame-image-resource-bytes', 'fXvQFF', 5),
    ('document', 'frame-image-resource-document', 'wUmVae', 18),
    ('gui', 'frame-image-gui-controls', 'Uimu31', 1),
    ('command', 'frame-image-source-command', 'As3NJV', 2),
    ('privateMcp', 'frame-image-source-command', 'rnkklA', 1),
    ('owner', 'frame-image-source-owner', 'KR5LMB', 1),
    ('workbench', 'frame-image-workbench', 'euSdx2', 1),
    ('discovery', 'frame-image-source-tool-discovery', 'wp2VBr', 2),
    ('controllerDocument', 'controller-resource-document', 'rM24Ml', 18),
    ('controllerBytes', 'controller-resource-bytes', 'WAVIDi', 4),
    ('staticBytes', 'static-resource-bytes', 'f3PKNY', 6),
    ('controllerHost', 'controller-upload-source-host', '6ULdMm', 9),
    ('controllerGui', 'frame-controller-gui-regressions', 'FUxsG4', 1),
    ('hostAfter', 'frame-image-source-baseline', 'fQRPZo', 1),
]
paths = {key: BASE / f'R17/{task}/run-{run}/result.json' for key, task, run, _ in specs}
paths['checks'] = WORK / 'checks-91ehfogo/result.json'
records, bindings = {}, {}

def bind_record(name, p, expected=None):
    d = read(p)
    assert d['status'] == 'PASS' and not d.get('failures') and not d.get('skips') and not d.get('changedInputs'), name
    assert all(c['status'] == 'PASS' for c in d['cases']), name
    if expected is not None:
        assert len(d['cases']) == expected, name
    for field in ['hashes', 'artifactHashes']:
        for q, h in d.get(field, {}).items():
            assert sha(q) == h, (name, q)
            bindings[q] = h
    for c in d['cases']:
        if 'log' in c:
            assert sha(c['log']) == c['sha256']
            bindings[c['log']] = c['sha256']
    records[name] = d
    bindings[str(p)] = sha(p)
    print(json.dumps(dict(verified=name)), flush=True)

for key, _, _, count in specs:
    bind_record(key, paths[key], count)
bind_record('checks', paths['checks'], 5)
for key, count in [('gui', 25), ('controllerGui', 27)]:
    inner = records[key]['cases'][0]['details']
    assert inner['status'] == 'PASS' and len(inner['cases']) == count
    assert len({c['id'] for c in inner['cases']}) == count and all(c['status'] == 'PASS' for c in inner['cases'])

prepared_path = WORK / 'prepared-S7xflM/prepared.json'
prepared = read(prepared_path)
assert not prepared['installed'] and not prepared['activeClientReplaced']
for field in ['sources', 'copied', 'hashes']:
    for p, h in prepared[field].items():
        assert sha(p) == h, p
        bindings[p] = h
guard_log = next(c['log'] for c in records['checks']['cases'] if c['id'] == 'actual-dependency-guard')
guard_path = Path(re.search(r'PASS P68-01: 4/4 actual cases; (.+)', Path(guard_log).read_text()).group(1).strip()) / 'result.json'
bind_record('actualDependencyGuard', guard_path, 4)

def raw(key):
    return read(next(p for p in records[key]['artifactHashes'] if p.endswith('observations.json')))

def closed(s):
    assert s['state'] == 'CLOSED' and s['graceful'] and not s['forced'] and s['exitCode'] == 0 and s['closeWitness']['teardownComplete']

counts = dict(hostCases=9, byteCases=5, documentCases=18, controlledImageGuiCases=25, inheritedRegressionCases=64,
              commandJourneys=0, commandFrameReads=0, verifiedRunningAndClosedReceipts=0, normalWitnessedCloses=0,
              actualWorkbenchJourneys=1, actualWorkbenchEvents=0, projectRetirements=1, imagePixels=256,
              sharedSourceBusyRejections=9, discoverySurfaces=2, dependencyGuardCases=4)
for key in ['command', 'privateMcp']:
    for j in raw(key):
        assert j['status'] == 'PASS'
        start = j['start']['value']
        assert start['version'] == 'native-player-diagnostic-session/14' and start['state'] == 'RUNNING'
        assert j['restart']['value']['version'] == 'native-player-diagnostic-session/13'
        receipt = j['source']['value']
        assert receipt == j['closedSource']['value'] and receipt['sessionId'] == start['sessionId']
        assert receipt['target'] == j['target'] and receipt['assetKind'] == 'image' and receipt['bytes'] == 88
        assert receipt['scope'] == 'CURRENT_CATALOG_MAPPING_AND_RESOURCE_BYTES_NOT_EVENT_AUTHENTICATION'
        root = Path(j['root'])
        assert sha(root / receipt['resolved']['path']) == receipt['resolved']['contentSha256'] == j['target']['resource']['contentSha256']
        assert sha(root / 'scripts/runtime.json') == receipt['mapping']['manifestSha256']
        assert sha(root / receipt['mapping']['catalog']['path']) == receipt['mapping']['catalog']['sha256']
        events = [e for sample in j['samples'] for e in sample['sample']['data']['events']]
        assert any(e.get('resource') == dict(kind='image', **j['target']['resource']) and e['category'] == 'ui-image-texture' for e in events)
        errors = dict(changedImage='PLAYER_FRAME_IMAGE_SOURCE_STALE', changedCatalog='PLAYER_FRAME_IMAGE_SOURCE_MEMBERSHIP',
                      changedManifest='PLAYER_FRAME_IMAGE_SOURCE_MEMBERSHIP', closedChangedImage='PLAYER_FRAME_IMAGE_SOURCE_STALE',
                      stale='PLAYER_DIAGNOSTIC_SESSION_STALE', extra='PLAYER_DIAGNOSTIC_ARGUMENT', invalidTarget='PLAYER_FRAME_IMAGE_SOURCE_ARGUMENT',
                      oldVersion='PLAYER_DIAGNOSTIC_VERSION', oldOwner='PLAYER_DIAGNOSTIC_SESSION_STALE')
        for field, code in errors.items():
            assert j[field]['error']['code'] == code
        for field in ['stop', 'finalStop']:
            closed(j[field]['value'])
            counts['normalWitnessedCloses'] += 1
        counts['commandJourneys'] += 1
        counts['commandFrameReads'] += len(j['samples'])
        counts['verifiedRunningAndClosedReceipts'] += 2
owner = records['owner']['cases'][0]['details']
assert owner == dict(normalStarts=2, normalCloses=2, sourceFamilies=5, crossBusyRejections=9, closedHistory=True, replacedOwnerDuringIo=True, disposedDuringIo=True, sourceUnchanged=True)
counts['normalWitnessedCloses'] += owner['normalCloses']
ui = raw('workbench')
assert len(ui) == 1
j = ui[0]
for field in ['changedImageRejected', 'exactImagePixels', 'realUnrelatedDirtyBufferPreserved', 'closedImageReverified', 'tabSnapshotRetained', 'projectCloseRetired', 'sourceUnchanged']:
    assert j[field], field
assert j['status'] == 'PASS' and not j['cleanup'] and j['applicationExit'] == dict(code=0, signal=None)
assert j['before']['runtime'] == j['afterDiagnostic']['runtime'] and not Path(j['scratch']).exists()
assert j['reopened']['state'] == 'IDLE' and j['reopened']['sessionId'] is None
assert j['image']['width'] == 16 and j['image']['height'] == 16 and len(j['image']['pixels']) == 1024
for y in range(16):
    for x in range(16):
        expected = ([255,0,0,255] if x < 8 else [0,255,0,255]) if y < 8 else ([0,0,255,255] if x < 8 else [255,255,255,255])
        assert j['image']['pixels'][(y*16+x)*4:(y*16+x+1)*4] == expected
closed(j['stopped'])
counts['normalWitnessedCloses'] += 1
counts['actualWorkbenchEvents'] = len(j['records'])
assert counts['commandJourneys'] == 3 and counts['normalWitnessedCloses'] == 9

baseline_path = BASE / 'R17/frame-image-source-baseline/run-75SzAA/result.json'
baseline = read(baseline_path)
assert baseline['status'] == 'FAIL' and 'explicit engine font' in str(baseline['cases'])
for p, snapshot in baseline['sourceSnapshots'].items():
    assert sha(baseline_path.parent / snapshot) == baseline['hashes'][p]
frozen_path = BASE / 'R17/frame-image-source-frozen-baseline/run-x6LtFG/result.json'
frozen = read(frozen_path)
assert frozen['status'] == 'FAIL'
for p, h in frozen['artifactHashes'].items():
    assert sha(p) == h
ops = read(next(p for p in frozen['artifactHashes'] if p.endswith('operations.json')))
assert ops[0]['start']['state'] == 'RUNNING' and ops[1]['code'] == 'PLAYER_DIAGNOSTIC_ARGUMENT'
closed(ops[2]['closed'])
gui_before_path = BASE / 'R17/frame-image-gui-baseline/run-H4N1Mp/result.json'
gui_before = read(gui_before_path)
g = read(next(p for p in gui_before['artifactHashes'] if p.endswith('observations.json')))
assert gui_before['status'] == 'FAIL' and g['status'] == 'FAIL' and len(g['cases']) == 2 and all(c['status'] == 'FAIL' for c in g['cases'])
failure_paths = [baseline_path, BASE/'R17/frame-image-source-baseline/run-0UpLOd/result.json', frozen_path, gui_before_path,
                 BASE/'R17/frame-image-workbench/run-fCUSRs/result.json', WORK/'checks-jqz5zkki/result.json']
assert all(read(p)['status'] == 'FAIL' for p in failure_paths)
prior_path = BASE / 'r17-frame-upload-workbench/workbench-audit-pxs9o4ja/audit.json'
assert sha(prior_path) == 'bb732e9e73b02a0a921e39b410a3fee6fcf46aad3514ca74c682580a2c5a444c'
prior = read(prior_path)
for p, h in prior['protected'].items():
    assert sha(p) == h

docs = [ROOT/'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json', ROOT/'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json', ROOT/'docs/ENGINE-FRAMEWORK-WORKFLOW.md']
status, assembly = map(read, docs[:2])
before_status, before_assembly = copy.deepcopy(status), copy.deepcopy(assembly)
assert 'currentFrameImageSource' not in status and len(assembly['cases']) == 24 and all(c['mappingStatus'] == 'STATIC_MAPPING_NOT_RUN' for c in assembly['cases'])
out = Path(tempfile.mkdtemp(prefix='image-source-audit-', dir=WORK))
for p in docs:
    (out/('before-'+p.name)).write_bytes(p.read_bytes())
limits = [
    'Current SDK10/catalog3 UI image membership and stable source bytes verified; this does not authenticate an event or establish a unique draw or causal authoring attribution. Engine/font records have no fabricated authored-file links.',
    'Image metadata source reads do not decode; the explicit byte port uses the native PNG/JPEG inspector and renderer hash check. Raw64MiB boundary is not valid decoded-image capacity qualification. Actual Workbench image inspection verifies256RGBA pixels and metadata, not browser fetch(blob:) bytes; CSP unchanged.',
    'Selected-animation derived uploads, renderer construction before a request and other uninstrumented upload positions remain uncovered. Observer overhead, complete workload/capacity/performance qualification, R16 memory dependency, P65-02 inherited failures and R18 closure remain pending.',
    'Second physical audio output DEFERRED_NOT_RUN. Original48tasks192cases, R17 original24 STATIC_MAPPING_NOT_RUN, formal33/48 unchanged.'
]
visual = [WORK/'gui-lDhmx0/frame-minimum-150.png', WORK/'run-FJmW2T/controller-0/verified-ui-image.png', WORK/'run-FJmW2T/controller-0/unsaved-script-preserved.png']
audit = dict(identity='r17-frame-image-source-audit/1', status='SCOPED_CURRENT_UI_IMAGE_SOURCE_AND_WORKBENCH_VERIFIED', prior=ref(prior_path),
             contract=ref(ROOT/'docs/design/R17-FRAME-IMAGE-SOURCE-v1.json'), prepared=ref(prepared_path), evidence={k:ref(p) for k,p in paths.items()},
             actualDependencyGuard=ref(guard_path), failures=list(map(ref, failure_paths)), replayBuildFailure=ref(WORK/'replay-build-failure.json'),
             historicalGuiBaselineAfter=dict(evidence=ref(BASE/'R17/frame-image-gui-baseline/run-wt3cHS/result.json'), currentAcceptance=False, reason='Predates final frame-image-resource-document source; superseded by current25case GUI and actual Workbench evidence.'),
             baselineInterpretation='Original font-path failures are harness failures. Archived preimplementation host replay reaches RUNNING then rejects the missing command and closes normally; original GUI fails both image port/action assertions. All failed attempts retained. Later Workbench observer blob fetch was blocked by existing CSP; observer corrected to full pixel verification, without policy change.',
             counts=counts, visualInspection=dict(status='INSPECTED', images=list(map(ref, visual)), finding='260px/150percent panel remains readable; real image preview displays four-color fixture and current-source metadata; real Monaco unsaved marker retained.'),
             hashes=bindings, protected=prior['protected'], recorder=ref(Path(__file__)), limitations=limits, qualification='NOT_RUN', formalAdmission=False)
write(out/'audit.json', audit)
entry = dict(status=audit['status'], contract=audit['contract'], audit=ref(out/'audit.json'), remaining=limits, qualification='NOT_RUN', formalAdmission=False)
status['currentFrameImageSource'] = entry
assembly['references']['frameImageSource'] = entry
note = 'UI图片当前文件核验与Workbench打开已完成局部验证：源文件9项、字节端口5项、文档18项、受控Electron25项及继承回归64项通过；源码服务/MCP/独立应用MCP三条路径核验运行中与关闭后的文件，实际Workbench拒绝变更文件、显示全部256像素并保留未保存脚本。合计9次有凭据正常关闭和1次项目退役；类型/lint/UI/实际依赖守卫通过。原始失败及修正后的证据均保留，完整成本和性能资格未完成，正式33/48不变。'
assembly['remainingWork']['system-resource-cost-attribution'] += ' ' + note
for c in assembly['cases']:
    if c['id'] in ['P88-02-C1', 'P88-02-C3', 'P88-02-C4']:
        c['reconciliation'] += ' ' + note
status['next'] = '继续所选动画派生与其他未覆盖上传成本归因，再推进观察器开销及完整工作量/容量/性能资格；保留R16依赖、第二真实音频暂缓、原始48任务192案例和正式33/48。'
write(docs[1], assembly)
status['currentOriginalCaseAssembly']['sha256'] = sha(docs[1])
write(docs[0], status)
heading, newline, rest = docs[2].read_text(encoding='utf8').partition('\n')
docs[2].write_text(heading+newline+'\n2026-10-14 R17图片当前源核验：'+note+' 见[独立审核](../'+(out/'audit.json').relative_to(ROOT).as_posix()+')。\n'+rest, encoding='utf8')
actual, mapped = map(read, docs[:2])
actual.pop('currentFrameImageSource')
for k in ['next', 'currentOriginalCaseAssembly']:
    actual[k] = before_status[k]
assert actual == before_status
mapped['references'].pop('frameImageSource')
mapped['remainingWork'] = before_assembly['remainingWork']
for c, old in zip(mapped['cases'], before_assembly['cases'], strict=True):
    if c['id'] in ['P88-02-C1', 'P88-02-C3', 'P88-02-C4']:
        assert c['reconciliation'] == old['reconciliation']+' '+note
        c['reconciliation'] = old['reconciliation']
assert mapped == before_assembly
for p, h in prior['protected'].items():
    assert sha(p) == h
write(out/'registration.json', dict(audit=entry['audit'], docs={str(p):sha(p) for p in docs}, protected=prior['protected'], formalAdmission=False))
print(json.dumps(dict(audit=entry['audit'], counts=counts)))
