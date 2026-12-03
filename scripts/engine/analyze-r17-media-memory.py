"""Fixed-cadence media baseline; boundary trends do not establish leak freedom."""
import copy
import hashlib
import json
import os
from pathlib import Path
import platform
import statistics
import subprocess
import sys
import tempfile
import winreg

ROOT = Path(__file__).resolve().parents[2]
source = Path(sys.argv[1]).resolve()


def read(p): return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p): return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def rows(p): return [json.loads(line) for line in Path(p).read_text(encoding='utf8').splitlines()]


receipt = read(source)
profile_path = ROOT / 'docs/testing/R17-MEDIA-MEMORY-BASELINE-v1.json'
profile = read(profile_path)
gate = read(receipt['actorReceipt'])
for report in [receipt, gate]:
    for p, h in {**report.get('hashes', {}), **report.get('artifactHashes', {})}.items(): assert sha(p) == h, p
prepared_path = next(p for p in receipt['hashes'] if p.endswith('prepared.json'))
prepared = read(prepared_path)
for p, h in {**prepared['sources'], **prepared['copied'], **prepared['hashes']}.items(): assert sha(p) == h, p
samples = rows(source.parent / 'samples.jsonl')
events = rows(source.parent / 'process-events.jsonl')
cohorts = []
unavailable = [r['slot'] for r in samples if r['sample']['status'] != 'MEASURED']
late = [r['slot'] for r in samples if r['startedNs'] - r['dueNs'] > 100_000_000]
overlong = [r['slot'] for r in samples if r['endedNs'] - r['startedNs'] > 100_000_000]


def trend(values):
    slopes = [(values[j] - values[i]) / (j - i) for i in range(len(values)) for j in range(i + 1, len(values))]
    first = statistics.median(values[:3]); last = statistics.median(values[-3:])
    return dict(firstThreeMedian=first, lastThreeMedian=last, medianDifference=last-first, theilSenBytesPerRequest=statistics.median(slopes))


for label in profile['cases']:
    raw = read(source.parent / (label + '.json'))
    assert raw['code'] == 0 and not raw['killed'] and raw['sourceUnchanged'] and raw['archiveUnchanged']
    assert raw['qualification'] == raw['packageExecution'] == 'NOT_RUN'
    request_rows = raw['requests']; assert len(request_rows) == 32
    root, = [r for r in receipt['roots'].values() if r['label'] == label]
    by_key = {}
    for sample in samples:
        if sample['sample']['status'] != 'MEASURED': continue
        obs = sample['sample']['observation']
        for p in obs['processes']:
            if p['parent'] == root['pid'] and p['name'].lower() == 'electron.exe' and int(p['birthFileTime100ns']) >= int(root['birth']):
                key = f"{p['pid']}:{p['birthFileTime100ns']}"
                assert key in receipt['productOwnerKeys']
                by_key.setdefault(key, []).append(dict(slot=sample['slot'], beforeUnixNs=int(obs['beforeUnixNs']), afterUnixNs=int(obs['afterUnixNs']), **p))
    key, = by_key; owners = by_key[key]
    boundaries = []
    for i, r in enumerate(request_rows):
        assert r['request'] == i + 1 and r['warm'] == (i < 8)
        assert r['hash'] == r['expected']['hash'] and r['bytes'] == r['expected']['bytes']
        assert r['bytes'] > 4 * 33554432 // 3 and r['idleEndedAt'] - r['finishedAt'] >= 200
        completed, = [e for e in events if e['kind'] == 'reply-complete' and e['label'] == label and e['request'] == i+1]
        ended, = [e for e in events if e['kind'] == 'idle-end' and e['label'] == label and e['request'] == i+1]
        assert completed['finishedAt'] == r['finishedAt'] and ended['idleEndedAt'] == r['idleEndedAt']
        candidates = [p for p in owners if p['beforeUnixNs'] >= r['finishedAt'] * 1_000_000 and p['afterUnixNs'] <= r['idleEndedAt'] * 1_000_000]
        assert candidates, ('Missing fixed reply-boundary sample', label, i+1)
        chosen = candidates[0]  # First scheduled complete sample, never minimum RSS.
        boundaries.append(dict(request=i+1, warm=i<8, slot=chosen['slot'], rssBytes=chosen['rssBytes'], privateBytes=chosen['privateBytes'], eligibleSlots=[p['slot'] for p in candidates], finishedAt=r['finishedAt'], idleEndedAt=r['idleEndedAt']))
    warm = boundaries[7]; measured = boundaries[8:]
    lifetime_available = all(p['lifetimeRssPeakStatus'] == 'AVAILABLE' for p in owners)
    sampled_peak = max(p['rssBytes'] for p in owners)
    lifetime_peak = max(p['peakRssBytes'] for p in owners) if lifetime_available else None
    growth = max(p['rssBytes'] - warm['rssBytes'] for p in measured)
    cohorts.append(dict(label=label, controlKey=key, root=root, controlSamples=len(owners), boundaries=boundaries,
                        sampledPeakRssBytes=sampled_peak, sampledPeakPrivateBytes=max(p['privateBytes'] for p in owners),
                        lifetimePeakStatus='AVAILABLE' if lifetime_available else 'INCONSISTENT_OR_UNAVAILABLE', lifetimePeakRssBytes=lifetime_peak,
                        postWarmMaximumGrowthBytes=growth, postWarmFinalGrowthBytes=measured[-1]['rssBytes']-warm['rssBytes'],
                        measuredRssTrend=trend([p['rssBytes'] for p in measured]), measuredPrivateTrend=trend([p['privateBytes'] for p in measured]),
                        growthInvestigation='ALERT' if growth > profile['limits']['postWarmGrowthInvestigationBytes'] else 'NO_TRIGGER',
                        peakVerdict='FAIL_OBSERVED_PEAK' if max(sampled_peak, lifetime_peak or 0) > profile['limits']['controlPeakRssBytes'] else 'NO_OBSERVED_BREACH_NOT_QUALIFIED'))


def audit(d):
    assert receipt['status'] == 'PASS_SCOPED_DELIVERY' and not receipt['changedInputs']
    assert receipt['coverage']['unavailable'] == receipt['coverage']['late'] == [] and not (unavailable or late or overlong)
    assert gate['status'] == 'PASS' and len(gate['cases']) == 3 and gate['failures'] == gate['skips'] == gate['changedInputs'] == []
    assert [c['id'] for c in gate['cases']] == profile['cases']
    assert all(c['details']['warmRequests'] == 8 and c['details']['measuredRequests'] == 24 and c['details']['repliesHashVerified'] == 32 for c in gate['cases'])
    assert receipt['retirement']['consecutiveEmptySamples'] == 5
    assert len(d) == 3 and len({c['controlKey'] for c in d}) == 3
    for c in d:
        b = c['boundaries']; assert len(b) == 32
        assert [r['request'] for r in b] == list(range(1, 33)) and sum(r['warm'] for r in b) == 8
        assert all(r['eligibleSlots'] and r['slot'] == r['eligibleSlots'][0] for r in b)
        assert c['sampledPeakRssBytes'] >= max(r['rssBytes'] for r in b)
        assert c['postWarmMaximumGrowthBytes'] == max(r['rssBytes'] - b[7]['rssBytes'] for r in b[8:])
        assert c['postWarmFinalGrowthBytes'] == b[-1]['rssBytes'] - b[7]['rssBytes']
        assert c['measuredRssTrend'] == trend([r['rssBytes'] for r in b[8:]])
        assert c['measuredPrivateTrend'] == trend([r['privateBytes'] for r in b[8:]])
        assert c['growthInvestigation'] == ('ALERT' if c['postWarmMaximumGrowthBytes'] > 67108864 else 'NO_TRIGGER')
        assert c['peakVerdict'] == ('FAIL_OBSERVED_PEAK' if max(c['sampledPeakRssBytes'], c['lifetimePeakRssBytes'] or 0) > 1073741824 else 'NO_OBSERVED_BREACH_NOT_QUALIFIED')


audit(cohorts)
controls = []
mutations = {
    'lost-repetition': lambda d: d.pop(),
    'lost-measured-boundary': lambda d: d[0]['boundaries'].pop(),
    'wrong-warmup': lambda d: d[0]['boundaries'][8].update(warm=True),
    'favorable-boundary-selection': lambda d: d[0]['boundaries'][0].update(slot=-1),
    'fake-peak-pass': lambda d: d[0].update(peakVerdict='PASS'),
    'understated-peak': lambda d: d[0].update(sampledPeakRssBytes=0),
    'erased-growth': lambda d: d[0].update(postWarmMaximumGrowthBytes=-999),
    'hidden-slope': lambda d: d[0]['measuredRssTrend'].update(theilSenBytesPerRequest=-999),
}
for name, mutate in mutations.items():
    damaged = copy.deepcopy(cohorts); mutate(damaged)
    try: audit(damaged)
    except AssertionError: controls.append(dict(id=name, rejected=True))
    else: raise AssertionError(name)
with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r'HARDWARE\DESCRIPTION\System\CentralProcessor\0') as k:
    cpu = winreg.QueryValueEx(k, 'ProcessorNameString')[0]
power = subprocess.run(['powercfg', '/getactivescheme'], capture_output=True, creationflags=subprocess.CREATE_NO_WINDOW)
assert power.returncode == 0
base = ROOT / 'artifacts/engine-functional/r17-media-memory-record'; base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=base))
(out / 'power-mode.txt').write_bytes(power.stdout)
record = dict(identity=profile['identity'], status='RECORDED_MEDIA_MEMORY_BASELINE', processReceipt=str(source), actorReceipt=receipt['actorReceipt'], prepared=prepared_path,
              environment=dict(os=platform.platform(), cpu=cpu, logicalProcessors=os.cpu_count(), runtime=prepared['runtimeVersions'], powerModeRaw=str(out/'power-mode.txt'), gpuWork='NONE_ARCHIVED_PNG_ONLY'),
              samples=len(samples), coverage=receipt['coverage'], retirement=receipt['retirement'], cohorts=cohorts, negativeControls=controls,
              functionalChecks=3, requests=dict(warm=24, measured=72, total=96, completeWireHashVerified=96),
              qualification='NOT_RUN', retentionQualification='NOT_RUN', observerEquivalence='NOT_RUN', formalAdmission=False, formalProgress='33/48; R16 3/6; R17 0/6',
              interpretation='Current/lifetime OS memory and fixed post-reply boundaries are diagnostic. No independent lifetime peaks are summed; no forced GC. Positive or zero slope is not proof of leak presence or absence.',
              limitations=profile['limitations'], hashes={str(p): sha(p) for p in [source, Path(receipt['actorReceipt']), Path(prepared_path), profile_path, Path(__file__).resolve(), out/'power-mode.txt']})
target = out / 'record.json'; target.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(record=str(target), sha256=sha(target), samples=len(samples), negativeControls=len(controls), cohorts=[{k:c[k] for k in ['label','sampledPeakRssBytes','lifetimePeakRssBytes','postWarmMaximumGrowthBytes','postWarmFinalGrowthBytes','growthInvestigation','peakVerdict']} for c in cohorts])))
