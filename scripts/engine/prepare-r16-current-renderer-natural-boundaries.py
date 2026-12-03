"""Freeze one new precise natural Renderer diagnostic after the original OS reads."""
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
PAIR = ROOT / 'artifacts/engine-functional/r16-node-cap4-memory-pair/prepared-qywfh_vp'
DEFAULT = ROOT / 'artifacts/engine-functional/r16-current-player-default-suite/prepared-hn38izm3'
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def sha(p):
    with Path(p).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


old, pair_audit, default_audit = read(PAIR / 'contract.json'), read(PAIR / 'audit-result.json'), read(DEFAULT / 'audit-result.json')
assert pair_audit['status'] == 'PASS_INDEPENDENT_FIXED_PAIR_DIAGNOSTIC_ONLY'
assert default_audit['status'] == 'PASS_CURRENT_PLAYER_DEFAULT_302_ONLY'
hashes = dict(pair_audit['hashes'])
for p, h in default_audit['hashes'].items():
    assert p not in hashes or hashes[p] == h
    hashes[p] = h
for p, h in hashes.items():
    assert sha(p) == h, p
source = next(a for a in old['actors'] if a['mode'] == 'cap4')
prior_cycles = [read(Path(source['actor']) / f'cycle-{i}.json') for i in range(39)]
assert len({tuple(c['rendererHeap'].values()) for c in prior_cycles[9:]}) == 1
parent = ROOT / 'artifacts/engine-functional/r16-current-renderer-natural-boundaries'
parent.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='prepared-', dir=parent))
actor = out / 'cap4'
actor.mkdir()
project = actor / 'project'
shutil.copytree(source['project'], project)
text = Path(source['probe']).read_text(encoding='utf8')
edits = []


def patch(before, after):
    global text
    assert text.count(before) == 1, before
    text = text.replace(before, after)
    edits.append(dict(before=before, after=after))


patch(next(line for line in text.splitlines() if line.startswith('const out=')),
      f'const out={json.dumps(str(actor))},root={json.dumps(str(project))},appRoot={json.dumps(old["app"])};')
anchor = "write('main-spaces-'+cycle,{cycle,pid:process.pid,spaces:getHeapSpaceStatistics(),memory:process.memoryUsage(),forcedGc:false,sampling:false});"
patch(anchor, anchor + "const preciseStartedAt=performance.now();const rendererNaturalHeap=await win.webContents.debugger.sendCommand('Runtime.getHeapUsage');const rendererDom=await win.webContents.debugger.sendCommand('Memory.getDOMCounters');write('renderer-natural-'+cycle,{cycle,parent:sample.parent,afterOriginalOsReads:true,startedAt:preciseStartedAt,completedAt:performance.now(),rendererNaturalHeap,rendererDom,forcedGc:false,heapProfiler:false,rssQualification:false});")
patch('current-source-cap4-39-original-full-Workbench-cycles', 'current-source-cap4-39-original-cycles-with-natural-renderer-boundaries')
patch('CURRENT DEFAULT/CAP4 SINGLE-PAIR MEMORY DIAGNOSTIC;', 'CURRENT PRECISE NATURAL RENDERER ATTRIBUTION DIAGNOSTIC;')
probe = actor / 'probe.mjs'
probe.write_bytes(text.encode('utf8'))
syntax = subprocess.run(['node', '--check', str(probe)], capture_output=True)
assert syntax.returncode == 0, syntax.stderr.decode('utf8')
(out / 'syntax-check.json').write_bytes((json.dumps(dict(exitCode=0, stdout=syntax.stdout.decode('utf8'), stderr=syntax.stderr.decode('utf8'))) + '\n').encode('utf8'))
runner = ROOT / 'scripts/engine/run-r16-node-cap4-memory-pair.py'
for p in [Path(__file__).resolve(), runner, probe, PAIR / 'audit-result.json', DEFAULT / 'audit-result.json',
          DEFAULT / 'record-j11wevy3/record.json', *[p for p in project.rglob('*') if p.is_file()]]:
    hashes[str(p)] = sha(p)
spec = dict(identity='r16-current-cap4-natural-renderer-boundaries/1', status='FROZEN_BEFORE_MEMORY_ACTORS',
    out=str(out), actors=[dict(mode='cap4', actor=str(actor), project=str(project), probe=str(probe), edits=edits)],
    electron=old['electron'], flag=old['flag'], app=old['app'], buildRoot=old['buildRoot'], originalProbe=source['probe'], hashes=hashes,
    work=dict(parents=1, order=['cap4'], cyclesPerParent=39, fixedWarmCycles=9, fixedMeasuredCycles=30, distinctFramesPerCycle=120, voices=32, dpis=[1, 1.5, 2], originalPerCycleAssertionsChanged=False),
    hypothesis='The prior current cap4 parent showed Renderer RSS growth at all three final DPIs while quantized performance.memory returned a single constant pair for all measured cycles. Those counters cannot establish stable precise live memory. Collect precise natural V8/embedder/backing counters and DOM identities in one new current-source parent to distinguish the unobserved boundaries.',
    newMetric='Runtime.getHeapUsage and Memory.getDOMCounters once after every original RSS read and Main space read. No heap snapshot, profiler, forced GC, pressure, or trimming. No extra resource wrapper or strong reference is added to Renderer.',
    comparisonPolicy='Only first3/last3 medians and Theil-Sen of fixed10 measured samples per final DPI within this single actor. Keep all9warm+30measured records. Do not subtract overlapping counters, assert all native allocations measured, compare as a causal pair against the old actor, or infer performance qualification.',
    rationale='This new diagnostic fills a missing current precise counter; it is not a replay of the previously passing uninstrumented memory pair. Original functional assertions/120 frames/32 voices/DPI transitions and retirements remain byte-identical after the four declared probe edits are reversed.',
    priorQuantizedPairAudit=str(PAIR / 'audit-result.json'), priorRecord=str(DEFAULT / 'record-j11wevy3/record.json'),
    disallowed=['forcedGC', 'heapProfiler', 'heapSnapshots', 'GCtracing', 'memoryPressure', 'workingSetTrimming', 'humanWindowActivation', 'systemDpiChange', 'originalOracleBudgetChange', 'productFlagAdoption'],
    productChanged=False, productConfigurationAdopted=False, qualification='NOT_RUN', formalAdmission=False)
with (out / 'contract.json').open('x', encoding='utf8') as stream:
    json.dump(spec, stream, indent=2)
print(json.dumps(dict(out=str(out), status=spec['status'], actors=1, cycles=39, bindings=len(hashes))))
