"""Verify the six-session GUI build pilot without granting latency qualification."""
import json
import math
import sys
import tempfile
from pathlib import Path
from r17_gui_build_package_oracle import file_sha, read, verify_package

ROOT = Path(__file__).resolve().parents[2]


def ref(p):
    p = Path(p).resolve()
    return {'path': str(p), 'sha256': file_sha(p)}


def checked(item):
    assert ref(item['path']) == item
    return read(item['path'])


def geometry(value):
    assert value['fullyVisible'] and value['hit']
    box, clip = value['rect'], value['clip']
    assert all(math.isfinite(n) for n in [*box.values(), *clip.values()])
    assert box['width'] > 0 and box['height'] > 0
    assert clip['left'] <= box['left'] < box['right'] <= clip['right']
    assert clip['top'] <= box['top'] < box['bottom'] <= clip['bottom']


path = Path(sys.argv[1]).resolve()
matrix = read(path)
assert matrix['identity'] == 'r17-gui-cold-build-observer/2'
assert matrix['mode'] == 'SIX_FRESH_GUI_BUILD_PILOT'
assert matrix['status'] == 'COLLECTED_SIX_GUI_COLD_BUILD_SESSIONS_REQUIRES_REVIEW'
assert not matrix['changedInputs'] and not matrix.get('coordinatorError')
assert matrix['qualification'] == 'NOT_RUN' and matrix['formalAdmission'] is False
profile_path = ROOT / 'docs/testing/R17-GUI-COLD-BUILD-OBSERVER-v2.json'
profile = checked(matrix['profile'])
assert matrix['profile'] == ref(profile_path)
assert len(matrix['cells']) == profile['pilot']['sessions'] == 6
assert [(c['preset'], c['buildProfile']) for c in matrix['cells']] == [(p, b) for p in profile['presets'] for b in profile['profiles']]
prerequisite = checked(matrix['prerequisite'])
assert prerequisite['status'] == 'SCOPED_CAPTURE_PAIR_COLLECTION_VERIFIED'
assert prerequisite['coverage']['cells'] == 18 and prerequisite['coverage']['verifiedUndos'] == 15552 and prerequisite['coverage']['requiredSkips'] == 0
for item in [prerequisite[k] for k in ['matrix', 'profile', 'contract', 'verifier']] + prerequisite['sourceOracles']:
    assert ref(item['path']) == item
paired = read(prerequisite['matrix']['path'])
assert paired['status'] == 'COLLECTED_CAPTURE_PAIR_FULL_REQUIRES_REVIEW' and not paired['changedInputs']
assert paired['identity'] == 'r17-workbench-capture-cost-pair/2' and paired['mode'] == 'FULL_PER_SLOT_PAIR'
assert prerequisite['coverage']['forward'] == 15552 and prerequisite['coverage']['actions'] == 108864
assert prerequisite['coverage']['fullCaptureCells'] == prerequisite['coverage']['commonOnlyCells'] == 9
assert prerequisite['profile'] == ref(ROOT / profile['prerequisitePair'])
assert paired['prerequisite']['productRevision'] == profile['productRevision']
revision = checked(profile['productRevision'])
assert revision['status'] == 'SCOPED_CURRENT_PRODUCT_REVISION_VERIFIED'
assert revision['prepared'] == ref(ROOT / profile['prepared'])
pair_observer = read(prerequisite['contract']['path'])
assert (ROOT / pair_observer['prepared']).resolve() == (ROOT / profile['prepared']).resolve()
for bindings in [paired['bindings'], matrix['bindings']]:
    for p, expected in bindings.items():
        assert file_sha(p) == expected, p
for p, item in matrix['sources'].items():
    assert file_sha(item['path']) == item['sha256'] == matrix['bindings'][p]
for p, expected in matrix['artifacts'].items():
    assert file_sha(p) == expected, p
assert {Path(p).resolve() for p in matrix['artifacts']} == {p.resolve() for p in path.parent.rglob('*') if p.is_file() and p.resolve() != path}
fixture = read(ROOT / profile['fixture'])
prepared = read(ROOT / profile['prepared'])
reports, late = [], []
previous_exit = -math.inf
for cell in matrix['cells']:
    result_path = Path(cell['result']).resolve()
    assert result_path.parent.parent == path.parent and file_sha(result_path) == cell['sha256']
    row, folder = read(result_path), result_path.parent
    assert row['status'] == cell['status'] == 'PASS'
    assert (row['preset'], row['buildProfile'], row['id']) == (cell['preset'], cell['buildProfile'], cell['id'])
    assert row['id'] == row['preset'] + '-' + row['buildProfile'] == folder.name
    assert row['applicationExit'] == {'code': 0, 'signal': None} and not row['forcedCleanup'] and row['projectClose']['ok']
    assert not any(row.get(k) for k in ['error', 'cleanupError', 'deliveryError'])
    assert isinstance(row['mainPid'], int) and row['mainPid'] > 0
    assert row['launchStartedMs'] >= previous_exit
    assert row['exitMonotonicMs'] >= row['launchStartedMs'] + row['launchToSampledResultMs']
    previous_exit = row['exitMonotonicMs']
    assert [row['viewport']['width'], row['viewport']['height']] == profile['limits']['contentSize']
    assert row['viewport']['devicePixelRatio'] > 0
    job = read(folder / 'job.json')
    assert Path(job['folder']).resolve() == folder and Path(job['root']).resolve() == folder / 'project'
    assert Path(job['appRoot']).resolve() == Path(prepared['applicationRoot']).resolve()
    assert Path(job['observerContract']).resolve() == profile_path
    assert Path(row['command'][0]).resolve() == Path(prepared['runtimeExecutable']).resolve()
    assert Path(row['command'][1]).resolve() == ROOT / 'scripts/engine/r17-build-observer-main-v2.mjs'
    assert Path(row['command'][2]).resolve() == folder / 'job.json'
    assert len(row['command']) == 4 and row['command'][3].startswith('--remote-debugging-port=')
    assert not (folder / 'observer-error.json').exists()
    registrations = [json.loads(s) for s in (folder / 'preload-registrations.jsonl').read_text().splitlines()]
    assert registrations and all(any(p['id'] == r['id'] and p['type'] == 'frame' and Path(p['filePath']).resolve() == ROOT / 'scripts/engine/r17-build-delivery-preload.cjs' for p in r['preloads']) for r in registrations)
    journal_path = folder / 'renderer-delivery.jsonl'
    events = [json.loads(s) for s in journal_path.read_text(encoding='utf8').splitlines()]
    assert [e['kind'] for e in events] == ['ready', 'start', 'end']
    ready, start, end = events
    assert ready['sandboxed'] and ready['contextIsolated']
    assert ready['senderId'] == start['senderId'] == end['senderId']
    assert ready['timeOrigin'] == start['timeOrigin'] == end['timeOrigin']
    assert start['sequence'] == end['sequence'] == 1
    assert start['channel'] == end['channel'] == 'studio:game-build:run'
    assert start['args'] == end['args'] == [row['buildProfile']]
    assert start['startedMs'] == end['startedMs'] <= end['receivedMs']
    assert end['ok'] and json.loads(end['replyJson']) == {'ok': True, 'value': row['report']}
    assert len(end['replyJson'].encode('utf8')) <= profile['limits']['replyBytes']
    close = read(folder / 'observer-close.json')
    assert close == row['observerClose'] == {'status': 'CLOSED', 'deliveryBytes': journal_path.stat().st_size}
    assert close['deliveryBytes'] <= profile['limits']['deliveryJournalBytes']
    t = row['timing']
    assert t['beforeDelivery'] == row['deliveryBefore'] == {'sequence': 0, 'last': None, 'observerError': None}
    receipt = {k: v for k, v in end.items() if k not in ['kind', 'senderId', 'receivedInMainMs']}
    assert t['receipt'] == receipt and row['deliveryAfter'] == {'sequence': 1, 'last': receipt, 'observerError': None}
    assert t['report'] == row['report'] and t['visibility'] == 'visible'
    assert t['endpoint'] == 'ACTUAL_BUILD_REPLY_AND_MATCHING_VISIBLE_REPORT'
    assert t['rendererTimeOrigin'] == receipt['timeOrigin']
    times = [t['startedMs'], receipt['startedMs'], receipt['receivedMs'], t['settledMs'], t['firstAnimationFrameMs'], t['secondAnimationFrameMs']]
    assert all(math.isfinite(n) for n in times) and times == sorted(times)
    geometry(t['buttonGeometry']); geometry(t['resultGeometry'])
    seed = next(s for s in fixture['presets'] if s['preset'] == row['preset'])
    project = folder / 'project'
    ignored = {'.git', '.aigame', 'node_modules', 'dist', 'out'}
    actual = {p.relative_to(project).as_posix(): file_sha(p) for p in project.rglob('*') if p.is_file() and not (set(p.relative_to(project).parts[:-1]) & ignored)}
    assert actual == row['initial'] == row['finalSource'] == seed['sourceHashes']
    package = verify_package(row['report'], project, row['buildProfile'])
    assert {p: item['sha256'] for p, item in package['packageFiles'].items()} == row['packageFiles']
    durations = {endpoint: t[endpoint] - t['startedMs'] for endpoint in ['settledMs', 'firstAnimationFrameMs', 'secondAnimationFrameMs']}
    durations['actualReplyMs'] = receipt['receivedMs'] - t['startedMs']
    durations['callerLaunchToSampledResultMs'] = row['launchToSampledResultMs']
    assert all(math.isfinite(n) and n >= 0 for n in durations.values())
    assert row['buildDeadlineExceeded'] == (durations['secondAnimationFrameMs'] > profile['limits']['buildDeadlineMs'])
    assert row['launchDeadlineExceeded'] == (durations['callerLaunchToSampledResultMs'] > profile['limits']['buildDeadlineMs'])
    if row['buildDeadlineExceeded'] or row['launchDeadlineExceeded']:
        late.append({'cell': row['id'], 'durations': durations})
    reports.append({'id': row['id'], 'result': ref(result_path), 'journal': ref(journal_path), 'screenshot': ref(folder / 'visible-report.png'), 'durations': durations, 'package': package})
out = Path(tempfile.mkdtemp(prefix='pilot-verified-', dir=path.parent.parent))
report = {'status': 'SCOPED_SIX_GUI_COLD_BUILD_OBSERVER_VERIFIED', 'matrix': ref(path), 'profile': ref(profile_path), 'verifier': ref(__file__), 'packageOracle': ref(ROOT / 'scripts/engine/r17_gui_build_package_oracle.py'), 'coverage': {'cells': 6, 'actualBuildReplies': 6, 'expandedArchives': 6, 'normalExits': 6, 'requiredSkips': 0}, 'cells': reports, 'deadlineFindings': late, 'qualification': 'NOT_RUN', 'formalAdmission': False, 'limitations': 'Six functional observer sessions only, no100sample latency qualification or observer equivalence. Complete report content matches the actual returned report; heading geometry does not claim all report lines were simultaneously visible. Actual startup and reply are separate clocks/endpoints; no subtracted stage attribution. Scripted activation and animation callbacks are not physical input/compositor presentation. Package contents are byte-verified, not re-executed here.'}
(out / 'verification.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
print(json.dumps({'verification': ref(out / 'verification.json'), 'coverage': report['coverage'], 'deadlineFindings': len(late)}))
