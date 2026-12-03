import copy
import hashlib
import json
import math
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
digest = lambda s: hashlib.sha256(s.encode('utf-8')).hexdigest()
gate_path = (ROOT / sys.argv[1]).resolve()
gate = read(gate_path)
assert gate['status'] == 'PASS' and len(gate['cases']) == 36
assert gate['failures'] == gate['skips'] == gate['changedInputs'] == []
bindings = {str(gate_path): sha(gate_path)}
for p, h in {**gate['hashes'], **gate['artifactHashes']}.items():
    path = (ROOT / p).resolve()
    assert sha(path) == h, str(path)
    bindings[str(path)] = h
profile = read(ROOT / 'docs/testing/R17-SAMPLE-PERSISTENCE-COST-v1.json')
assert read(ROOT / profile['policy'])['identity'] == 'engine-acceptance-policy/2'
original = (ROOT / profile['originalActor']).read_bytes().decode('utf-8')
def source_slice(start, end):
    assert original.count(start) == original.count(end) == 1
    return original[original.index(start):original.index(end)]
put_source = source_slice('const put = (name, value)', 'const preactor = put(')
group_source = source_slice('function groups() {', 'const transcript = join(out,')
expected_labels = []
for rep in profile['repetitions']:
    for ei, entry in enumerate(profile['entries']):
        for pi, preset in enumerate(profile['presets']):
            modes = profile['captureModes'] if (rep + ei + pi) % 2 == 0 else list(reversed(profile['captureModes']))
            expected_labels += [f'{rep}-{entry}-{preset}-{mode}' for mode in modes]
assert [c['id'] for c in gate['cases']] == expected_labels
assert all(c['status'] == 'PASS' for c in gate['cases'])
raw_root = Path(next(p for p in gate['artifactHashes'] if p.endswith('-process.json'))).parent
rows = [read(raw_root / (label + '.json')) for label in expected_labels]
oracle_gate = read(ROOT / profile['oracle'])
oracle_path = next(p for p in oracle_gate['artifactHashes'] if p.endswith('observations.json'))
assert sha(oracle_path) == oracle_gate['artifactHashes'][oracle_path]
oracle = read(oracle_path)
expected_hashes = {r['preset']: [h['sha256'] for h in r['first']['hashes']] for r in oracle if r.get('first')}
order = [('cold', 'runtime.sdk.describe', 0)] + [(phase, category, i) for phase, count in [('warm', 8), ('measured', 100)] for i in range(count) for category in profile['categories']]

def statistics(values):
    a = sorted(values)
    return dict(n=len(a), p50=a[math.ceil(len(a)*.5)-1], p95=a[math.ceil(len(a)*.95)-1], max=a[-1])

def validate(row, saved):
    assert row['status'] == 'PASS' and len(row['trace']) == len(saved['samples']) == 325
    assert row['originalClientSha256'] == sha(ROOT / profile['originalClient'])
    assert row['originalActorSha256'] == digest(original)
    assert row['putSourceSha256'] == digest(put_source) and row['groupSourceSha256'] == digest(group_source)
    assert saved['qualification'] == 'NOT_RUN'
    assert len(saved['distinctReplaySessions']) == len(set(saved['distinctReplaySessions'])) == 108
    assert [(s['phase'], s['category'], s['index']) for s in saved['samples']] == order
    previous = -1
    for i, (t, s) in enumerate(zip(row['trace'], saved['samples'])):
        assert t['requestId'] == s['requestId'] == i + 1
        assert (t['phase'], t['category'], t['index']) == order[i]
        assert t['sampleCount'] == i + 1 and t['sessionCount'] == max(0, (i - 1) // 3)
        assert t['flushed'] == (row['capture'] == 'sync')
        assert s['wireStatus'] == 'PASS'
        assert previous <= t['outerStart'] <= s['startedAt'] <= s['receivedAt'] <= t['returnedAt'] <= t['flushStart'] <= t['flushEnd']
        assert abs(s['ms'] - (s['receivedAt'] - s['startedAt'])) < 1e-9
        assert all(math.isfinite(t[k]) for k in ['outerStart', 'returnedAt', 'flushStart', 'flushEnd'])
        previous = t['flushEnd']
    final = row['finalFlush']
    assert final['sampleCount'] == 325 and final['sessionCount'] == 108
    assert previous <= final['start'] <= final['end']
    assert len(row['groups']) == len(saved['groups']) == 6
    for g, old in zip(row['groups'], saved['groups']):
        selected = [t for t in row['trace'] if t['phase'] == g['phase'] and t['category'] == g['category']]
        samples = [s for s in saved['samples'] if s['phase'] == g['phase'] and s['category'] == g['category']]
        assert len(samples) == (8 if g['phase'] == 'warm' else 100)
        assert g['parse'] == statistics([s['ms'] for s in samples])
        assert g['completeReturn'] == statistics([t['returnedAt'] - t['outerStart'] for t in selected])
        assert g['flush'] == statistics([t['flushEnd'] - t['flushStart'] for t in selected])
        assert g['throughFlush'] == statistics([t['flushEnd'] - t['outerStart'] for t in selected])
        assert all(old[k] == g['parse'][k] for k in ['n', 'p50', 'p95', 'max'])
        assert (old['phase'], old['category'], old['mode'], old['preset'], old['repetition']) == (g['phase'], g['category'], row['entry'], row['preset'], row['repetition'])
        assert old['exceedances'] == sum(s['ms'] > 1000 for s in samples)
        assert old['completeReplies'] == len(samples) and old['targetMs'] == 1000
        assert old['timingStatus'] == ('WITHIN_TARGET' if g['parse']['p95'] <= 1000 else 'EXCEEDS_TARGET')

groups, sessions, pids, descriptors = [], [], [], {}
total_bytes = 0
for row in rows:
    saved = read(row['samplePath'])
    validate(row, saved)
    assert sha(row['samplePath']) == row['sampleSha256']
    assert sha(row['transcript']) == row['transcriptSha256']
    assert str(Path(row['samplePath'])) in bindings and str(Path(row['transcript'])) in bindings
    process = read(raw_root / (row['label'] + '-process.json'))
    assert process['exitCode'] == 0 and process['pid'] == row['observerPid']
    job_path = raw_root / (row['label'] + '-job.json')
    job = read(job_path)
    assert all(row[k] == v for k, v in job.items())
    assert process['args'] == [str(ROOT / 'scripts/engine/measure-r17-sample-persistence-cost.mjs'), '--child', str(job_path)]
    launch = read(row['transcript'] + '-launch.json')
    assert launch['mode'] == row['entry'] and launch['timeoutMs'] == 90000
    assert launch['launch']['cwd'] == row['root']
    pids.append(launch['pid'])
    lines = Path(row['transcript']).read_bytes().splitlines(keepends=True)
    assert len(lines) == 325
    byte_count = sum(len(line) for line in lines)
    assert byte_count == sum(s['bytes'] for s in saved['samples']) <= profile['observerWireBytesPerProcess']
    total_bytes += byte_count
    replay_sessions = []
    for line, sample in zip(lines, saved['samples']):
        reply = json.loads(line)
        assert reply['id'] == sample['requestId'] and not reply['result'].get('isError', False)
        value = reply['result']['structuredContent']
        assert len(line) == sample['bytes']
        assert digest(json.dumps(value, ensure_ascii=False, separators=(',', ':'))) == sample['valueSha256']
        if sample['category'] == 'replay.run':
            assert value['status'] == 'completed' and value['passed'] is True and value['comparison'] == 'CHECKED'
            assert value['tick'] == 24 and value['fullHistoryRetained'] == 0
            assert [h['sha256'] for h in value['hashes']] == expected_hashes[row['preset']] == row['expected']
            assert all(h['matched'] is True for h in value['hashes'])
            replay_sessions.append(value['sessionId'])
        else:
            key = (row['preset'], sample['category'])
            descriptors.setdefault(key, value)
            assert descriptors[key] == value
            if sample['category'] == 'runtime.sdk.describe':
                assert value['sdkVersion'] == 'game-sdk/2' and value['state'] == 'selection-checked'
                assert value['implementation'] == 'partial' and value['qualification'] == 'NOT_EVALUATED' and value['evidence']['status'] == 'NOT_BOUND'
            else:
                assert all(any(c['type'] == t for c in value) for t in row['selectedTypes'])
    assert replay_sessions == saved['distinctReplaySessions']
    sessions.extend(replay_sessions)
    for p, h in row['sourceHashes'].items():
        path = Path(row['root']) / p
        assert sha(path) == h and bindings[str(path)] == h
    for g in row['groups']:
        if g['phase'] != 'measured':
            continue
        trace = [t for t in row['trace'] if t['phase'] == g['phase'] and t['category'] == g['category']]
        selected = [s for s in saved['samples'] if s['phase'] == g['phase'] and s['category'] == g['category']]
        groups.append(dict(entry=row['entry'], preset=row['preset'], capture=row['capture'], repetition=row['repetition'], **g,
                           parseAbove1000=sum(s['ms'] > 1000 for s in selected), returnAbove1000=sum(t['returnedAt'] - t['outerStart'] > 1000 for t in trace)))
assert len(rows) == len(pids) == len({r['label'] for r in rows}) == 36
# Windows may reuse a PID after exit. Freshness follows the bound, sequential
# spawn/job/normal-exit records and private cwd, not globally unique PID numbers.
assert len(sessions) == len(set(sessions)) == 3888 and len(groups) == 108
contrasts = []
for rep in profile['repetitions']:
    for entry in profile['entries']:
        for preset in profile['presets']:
            for category in profile['categories']:
                selected = {g['capture']: g for g in groups if (g['repetition'], g['entry'], g['preset'], g['category']) == (rep, entry, preset, category)}
                contrasts.append(dict(repetition=rep, entry=entry, preset=preset, category=category, **{
                    metric + 'P95SyncMinusFinalOnlyMs': selected['sync'][metric]['p95'] - selected['final-only'][metric]['p95']
                    for metric in ['parse', 'completeReturn', 'flush', 'throughFlush']}))
controls = []
for name, mutate in [
    ('dropped-tail', lambda r, s: s['samples'].pop()),
    ('altered-original-flush', lambda r, s: r.update(groupSourceSha256='0'*64)),
    ('hidden-sync-flush', lambda r, s: r['trace'][0].update(flushed=True)),
    ('moved-request-endpoint', lambda r, s: s['samples'][0].update(ms=s['samples'][0]['ms']+1)),
    ('wrong-group-p95', lambda r, s: r['groups'][3]['throughFlush'].update(p95=0)),
    ('lost-replay-session', lambda r, s: s['distinctReplaySessions'].pop()),
    ('wrong-session-prefix', lambda r, s: r['trace'][3].update(sessionCount=1)),
    ('missing-final-persistence', lambda r, s: r.update(finalFlush=None)),
]:
    row = copy.deepcopy(next(r for r in rows if r['capture'] == 'final-only'))
    saved = read(row['samplePath'])
    mutate(row, saved)
    try:
        validate(row, saved)
    except (AssertionError, KeyError, TypeError):
        controls.append(name)
    else:
        raise AssertionError('Accepted corruption ' + name)
bindings[str(Path(__file__).resolve())] = sha(__file__)
out = Path(tempfile.mkdtemp(prefix='record-', dir=raw_root.parent))
record = dict(identity='r17-sample-persistence-cost-record/1', status='SCOPED_CUMULATIVE_SAMPLE_PERSISTENCE_RECORDED',
    gate=str(gate_path), cells=36, measuredGroups=108, measuredReplies=10800, warmReplies=864, coldReplies=36, completeReplies=11700,
    independentReplays=3888, matchedTicks=93312, transcriptBytes=total_bytes, groups=groups, withinRepetitionContrasts=contrasts,
    processLaunches=dict(observer=36, mcp=36, distinctObserverPidNumbers=len({r['observerPid'] for r in rows}), distinctMcpPidNumbers=len(set(pids)), identityScope='Per-job bound spawn/exit records and private cwd; numeric PIDs may be reused after termination.'),
    corruptionControls=controls, bindings=bindings,
    dimensions=dict(
        functional=dict(status='PASS', scope='Selected query descriptors, source preservation and all 93312 committed replay Tick hashes in both capture modes; not full original-case admission.'),
        workCapacity=dict(status='PASS', scope='Each observer has exactly 325 samples, 108 unique completed replay sessions and a complete wire transcript within the frozen byte cap.', fullProjectAndProcessMemoryQualification='NOT_RUN'),
        performance=dict(status='RECORDED', parseGroupsWithinTarget=sum(g['parse']['p95'] <= 1000 for g in groups), returnGroupsWithinTarget=sum(g['completeReturn']['p95'] <= 1000 for g in groups), measuredGroups=108, fullQualification='NOT_RUN'),
        diagnostic=dict(status='RECORDED', scope='Per-category parse/caller-return/original-flush/through-flush timing and descriptive within-repetition contrasts; no observer adoption or causal disk-only claim.')),
    scope='Actual source/private packaged MCP queries and 24-Tick independent replays, three presets and three fresh-process repetitions. Original cumulative persistence/statistics functions loaded verbatim; sync flush after every reply versus bounded final-only test control. Original request and caller-return timestamps separated from flush intervals.',
    limitations=['Group P95 contrasts are descriptive, not isolated filesystem causal costs or confidence intervals; query/replay categories and repetitions remain separate.',
                 'Read-only checks of completed rows occurred during earlier cells. Ordinary workstation/background activity was not disabled or certified absent; all timing samples remain included.',
                 'Both modes still synchronously persist wire transcripts. Does not measure combined removal of all observers or RSS/GUI/build disturbance.',
                 'Final-only changes crash-time sample durability and is not adopted. Original actor/client and historical reports unchanged.',
                 'Replay equality covers recorded committed Tick hashes, not complete solver internals or physical device/GUI evidence. No full memory or round qualification.'],
    staticVerification=dict(lintExitCode=0, toolChunk='a7bcd5'), qualification='NOT_RUN', formalAdmission=False, formalProgress='33/48')
path = out / 'record.json'
path.write_text(json.dumps(record, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
print(json.dumps(dict(path=str(path), sha256=sha(path), bindings=len(bindings), controls=len(controls),
                     maxReturnP95Ms=max(g['completeReturn']['p95'] for g in groups),
                     maxSyncFlushP95Ms=max(g['flush']['p95'] for g in groups if g['capture']=='sync'))), flush=True)
