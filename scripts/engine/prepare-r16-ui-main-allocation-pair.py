"""Freeze current full Studio versus its exact two-file UI admission preimage."""
import hashlib, json, re, subprocess, tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PRIOR = ROOT / 'artifacts/engine-functional/r16-ui-json-owner/branded-gtlk332g'
TEMPLATE = ROOT / 'artifacts/engine-functional/r16-current-ui-allocation-share/run-5rj5zl_3'
ORIGINAL = ROOT / 'artifacts/engine-functional/r16-ui-audio-workbench-lifecycle/run-V3Vd31'
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
adoption = read(PRIOR / 'adoption.json')
previous = read(PRIOR / 'record-0xy03q83/record.json')
sources = previous['port']['productSources']
for row in sources:
    assert sha(ROOT / row['path']) == row['sha256'], row['path']
for p, h in previous['protectedHashes'].items():
    assert sha(ROOT / p) == h, p
base = ROOT / 'artifacts/engine-functional/r16-ui-main-allocation-pair'
base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='prepared-', dir=base))
source_overrides = []
for row, name in zip(sources, ['native-ui-publication-v2', 'native-ui-host-v2']):
    before = PRIOR / ('product-before-' + name + '.ts')
    assert sha(before) == row['beforeSha256']
    snapshot = out / (name + '-before.ts')
    snapshot.write_bytes(before.read_bytes())
    source_overrides.append(dict(source=str(ROOT / row['path']), before=str(snapshot), **row))

original = (ORIGINAL / 'probe.mjs').read_text(encoding='utf8')
template = read(TEMPLATE / 'specialization.json')
back = (TEMPLATE / 'probe.mjs').read_text(encoding='utf8')
for edit in reversed(template['edits']):
    assert back.count(edit['after']) == 1
    back = back.replace(edit['after'], edit['before'])
assert back == original
apps = {arm: out / arm / 'app' for arm in ['B', 'C']}
runs = []
for index, arm in enumerate(['B', 'C', 'C', 'B', 'B', 'C']):
    run = out / ('parent-' + str(index + 1) + '-' + arm)
    run.mkdir()
    probe = original
    edits = []
    for edit in template['edits']:
        after = edit['after']
        if edit['before'].startswith('const out='):
            after = 'const out=' + json.dumps(str(run)) + ',root=' + json.dumps(str(run / 'project')) + ',appRoot=' + json.dumps(str(apps[arm])) + ';'
        assert probe.count(edit['before']) == 1
        probe = probe.replace(edit['before'], after)
        edits.append(dict(before=edit['before'], after=after))
    (run / 'probe.mjs').write_bytes(probe.encode('utf8'))
    runs.append(dict(index=index, arm=arm, out=str(run), probe=str(run / 'probe.mjs'), root=str(run / 'project'), edits=edits))

build = (ROOT / 'scripts/build-electron.mjs').read_text(encoding='utf8')
build_edits = []
for match in list(re.finditer(r"from (['\"])(\.[^'\"]+)\1", build)):
    before = match.group(0)
    after = 'from ' + json.dumps((ROOT / 'scripts' / match.group(2)).resolve().as_uri())
    assert build.count(before) == 1
    build = build.replace(before, after)
    build_edits.append(dict(before=before, after=after))
for arm in ['B', 'C']:
    arm_out = out / arm
    arm_out.mkdir()
    text = build
    if arm == 'B':
        header = """import {readFileSync as pairRead,writeFileSync as pairWrite} from 'node:fs';
const pairSources=new Map(SOURCES),pairLoads=[];
const pairPlugin={name:'frozen-ui-two-file-preimage',enforce:'pre',load(id){const path=pairSources.get(id.split('?')[0].replaceAll('\\\\','/').toLowerCase());if(path){pairLoads.push({id,path});pairWrite(LOADS,JSON.stringify(pairLoads,null,2));return pairRead(path,'utf8');}}};
""".replace('SOURCES', json.dumps([[r['source'].replace('\\', '/').lower(), r['before']] for r in source_overrides])).replace('LOADS', json.dumps(str(arm_out / 'loads.json')))
        before = 'plugins: [mikktspaceBundlePlugin(), ...(options.plugins ?? [])],'
        after = 'plugins: [pairPlugin, mikktspaceBundlePlugin(), ...(options.plugins ?? [])],'
        assert text.count(before) == 1
        text = header + text.replace(before, after)
    (arm_out / 'build.mjs').write_bytes(text.encode('utf8'))

contract = dict(identity='r16-current-ui-main-allocation-pair/1', status='FROZEN_BEFORE_BUILD_OR_ACTORS', out=str(out),
    sources=source_overrides, buildEdits=build_edits, arms={a: dict(app=str(apps[a]), build=str(out / a / 'build.mjs'), buildRoot=str(apps[a] / 'dist/electron')) for a in ['B', 'C']},
    order=['B', 'C', 'C', 'B', 'B', 'C'], runs=runs, originalProbe=str(ORIGINAL / 'probe.mjs'), sourceProject=str(ORIGINAL / 'project'),
    baseline='Exact pre-adoption validator and host only; all other build source and runtime bytes current and identical.',
    candidate='Current adopted product source, normal build with no source override.',
    sampling=dict(warmupCycles=1, measuredCycles=[1, 2], samplingInterval=32768, stackDepth=64, includeObjectsCollectedByMajorGC=True, includeObjectsCollectedByMinorGC=True),
    work=dict(cyclesPerParent=3, distinctFramesPerCycle=120, audioPairsPerCycle=32, dpis=[1, 1.5, 2], liveTransitionFrame=60, minimumCommittedTicksPerCycle=120, originalPerCycleAssertionsChanged=False),
    decision=dict(primary='Median estimated main allocation bytes per actual committed tick over cycles1/2', minimumReductionPercent=5,
        rawMedianMaximumIncreasePercent=5, directionRequiredPairs=2, pairs=[[0, 1], [3, 2], [4, 5]],
        interpretation='Engineering materiality for this diagnostic only; no calibrated statistical significance, CPU, retained memory or RSS gate.',
        noSelection='All six scheduled independent parents and failures retained. No repeat, pruning, post-hoc metric or tolerance change.'),
    classification=dict(rule='Every sample counted once; nearest mapped Studio caller and any ancestor in the frozen UI runtime source list. All roots/unknowns explicit.', uiSourcePaths=read(TEMPLATE / 'analysis.json')['classification']['uiSourcePaths']),
    previousRecord=str(PRIOR / 'record-0xy03q83/record.json'), protectedHashes=previous['protectedHashes'],
    productChanged=False, resourceOrProtocolChanged=False, qualification='NOT_RUN', memoryLeakRootCause='UNRESOLVED',
    limits='V8 sampling may induce GC. Cumulative sampled allocation is not retained memory, natural RSS or full R16 qualification. Tick normalization has fixed open/close/capture overhead; raw bytes and durations remain visible.')
(out / 'contract.json').write_text(json.dumps(contract, indent=2) + '\n', encoding='utf8')
files = [Path(__file__), ROOT / 'scripts/engine/run-r16-ui-main-allocation-pair.ts', ROOT / 'scripts/engine/analyze-r16-ui-main-allocation-pair.mjs', ROOT / 'scripts/engine/evidence.ts', ROOT / 'scripts/engine/lifecycle-record-writes.ts', TEMPLATE / 'specialization.json', TEMPLATE / 'probe.mjs', TEMPLATE / 'analysis.json', ORIGINAL / 'probe.mjs', PRIOR / 'adoption.json', Path(contract['previousRecord']), ROOT / 'scripts/build-electron.mjs', ROOT / 'package-lock.json', ROOT / 'target/debug/game-runtime.exe', ROOT / 'target/debug/ui-runtime-v2.exe', ROOT / 'target/debug/studio-host-clock.exe', out / 'contract.json']
tracked = subprocess.run(['rg', '--files', 'studio', 'lib', 'schemas', 'templates', 'scripts', 'assets', 'third-party'], cwd=ROOT, capture_output=True, text=True, check=True).stdout.splitlines()
files.extend(ROOT / p for p in tracked if Path(p).suffix in ['.ts', '.tsx', '.js', '.mjs', '.json', '.wasm', '.ttf', '.woff2', '.css', '.html'])
files.extend(p for p in (ORIGINAL / 'project').rglob('*') if p.is_file())
files.extend(p for p in out.rglob('*') if p.is_file())
(out / 'input-bindings.json').write_text(json.dumps({str(p.resolve()): sha(p) for p in files}, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(out=str(out), contract=str(out / 'contract.json'), inputs=len(set(files)))))
