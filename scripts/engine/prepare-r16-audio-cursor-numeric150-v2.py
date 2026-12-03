"""Freeze the missing cursor-recorder numeric comparison, preserving budgets."""
import ast, hashlib, importlib.util, json, tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))

def sha(p):
    with Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()

def write(p, value):
    Path(p).write_bytes((json.dumps(value, indent=2) + '\n').encode('utf8'))

folder = ROOT / 'artifacts/engine-functional/r16-player-audio-cursor-numeric150'
folder.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='prepared-', dir=folder))
old = ROOT / 'artifacts/engine-functional/r16-player-ui-counter-numeric150-startup-continuation/prepared-fd8e087p/collector.ts'
build_path = ROOT / 'artifacts/engine-functional/R16/release-player-build/run-tLtCKl/result.json'
build = read(build_path)
assert build['status'] == 'PASS' and not build['changedInputs'] and not build['skips']
bound = build['hashes'] | build['artifactHashes']
snapshots = {
    'crates/player/src/animation_layer_resource.rs': 'artifacts/engine-functional/r16-original-player-motion-math-tests/diagnostic-fix-pukddh4f/animation_layer_resource.before.rs',
    'crates/player/src/main.rs': 'artifacts/engine-functional/r16-model-read-diagnostic/fix-9a1hbcbd/main-before.rs',
    'studio/resource-validation/native-ui-publication-v2.ts': 'artifacts/engine-functional/r16-ui-json-owner/branded-gtlk332g/product-before-native-ui-publication-v2.ts',
    'studio/runtime-host/native-ui-host-v2.ts': 'artifacts/engine-functional/r16-ui-json-owner/branded-gtlk332g/product-before-native-ui-host-v2.ts',
    'studio/runtime-host/native-session-host.ts': 'artifacts/engine-functional/r16-host-snapshot-header/prepared-ij91pf73/before.ts',
}
aliases = []
for path, expected in bound.items():
    actual = sha(ROOT / path)
    if actual != expected:
        assert path in snapshots, path
        snapshot = ROOT / snapshots[path]
        assert sha(snapshot) == expected
        aliases.append(dict(source=path, recordedSha256=expected, currentSha256=actual, snapshot=str(snapshot)))
assert len(aliases) == 5
# Read-only inventory: no window, process launch or OS display configuration.
module_spec = importlib.util.spec_from_file_location('owned_inventory', ROOT / 'scripts/engine/r16-owned-startup-position-v2.py')
module = importlib.util.module_from_spec(module_spec)
module_spec.loader.exec_module(module)
module.signatures()
inventory = module.monitors()
selected = [r for r in inventory if r['dpiResult'] == 0 and r['dpi'] == [144, 144]]
assert len(selected) == 1
assert selected[0]['work'][2] - selected[0]['work'][0] >= 1984
assert selected[0]['work'][3] - selected[0]['work'][1] >= 1160
write(out / 'inventory-preflight.json', dict(status='PASS_READ_ONLY_EXISTING144DPI', monitors=inventory, newNativeActors=0))

helper_python = (ROOT / 'scripts/engine/r16-owned-startup-position-v2.py').read_text(encoding='utf8')
python_edits = [
    ["ROOT = Path(__file__).resolve().parents[2]", "ROOT = Path('D:/game-creator')"],
    ["    arguments = [str(binary), '--package', str(package), '--native-window-input-trace',\n                 '--native-audio-cursor-trace', '--profile-frames', str(request['sampledFrames'])]",
     "    assert type(request['audioObserved']) is bool\n    arguments = [str(binary), '--package', str(package), '--native-window-input-trace',\n                 *(['--native-audio-cursor-trace'] if request['audioObserved'] else []),\n                 '--profile-frames', str(request['sampledFrames'])]"],
    ["observed=request['observed'], outputMode=request['mode'])", "observed=request['observed'], audioObserved=request['audioObserved'], outputMode=request['mode'])"],
]
for before, after in python_edits:
    assert helper_python.count(before) == 1
    helper_python = helper_python.replace(before, after)
compile(helper_python, str(out / 'owned-audio-startup.py'), 'exec')
(out / 'owned-audio-startup.py').write_bytes(helper_python.encode('utf8'))
helper_ts = (ROOT / 'scripts/engine/r16-owned-startup-position-v2.ts').read_text(encoding='utf8')
ts_edits = [
    ["from './evidence.ts'", "from '../../../../scripts/engine/evidence.ts'"],
    ["  observed: boolean; selectedMonitor:", "  observed: boolean; audioObserved: boolean; selectedMonitor:"],
    ["  assert.deepEqual(args, ['--package', args[1], '--native-window-input-trace',\n    '--native-audio-cursor-trace', '--profile-frames', '1320']);",
     "  const audioObserved = args.includes('--native-audio-cursor-trace');\n  assert.deepEqual(args, ['--package', args[1], '--native-window-input-trace',\n    ...(audioObserved ? ['--native-audio-cursor-trace'] : []), '--profile-frames', '1320']);"],
    ["output: resolve(native), sampledFrames: 1320, observed,", "output: resolve(native), sampledFrames: 1320, observed, audioObserved,"],
    ["'scripts/engine/r16-owned-startup-position-v2.py'", json.dumps(str(out / 'owned-audio-startup.py'))],
    ["    validateOwnedStartup(launch, broker.pid, requestHash, observed);", "    validateOwnedStartup(launch, broker.pid, requestHash, observed);\n    assert.equal(launch.audioObserved, audioObserved);"],
]
for before, after in ts_edits:
    assert helper_ts.count(before) == 1, before
    helper_ts = helper_ts.replace(before, after)
(out / 'owned-audio-startup.ts').write_bytes(helper_ts.encode('utf8'))

collector = old.read_text(encoding='utf8')
policy_path = str(out / 'contract.json')
preflight = '''const policy = JSON.parse(readFileSync(POLICY_PATH, 'utf8'));
assert.equal(policy.status, 'FROZEN_BEFORE_FIRST_NATIVE_ACTOR');
const originalBound = { ...receipt.hashes, ...receipt.artifactHashes } as Record<string, string>;
let aliasCount = 0;
for (const [p, h] of Object.entries(originalBound)) {
  const alias = policy.sourceAliases.find((a: {source:string}) => a.source === p);
  if (alias) { assert.equal(h, alias.recordedSha256); assert.equal(hashFile(alias.snapshot), h); assert.equal(hashFile(p), alias.currentSha256); aliasCount++; }
  else assert.equal(hashFile(p), h, p);
}
assert.equal(aliasCount, 5);
const bound = Object.fromEntries(Object.keys(originalBound).map(p => [p, hashFile(p)])) as Record<string,string>;
for(const[p,h]of Object.entries(policy.inputs))assert.equal(hashFile(p),h,p);'''.replace('POLICY_PATH', json.dumps(policy_path))
begin = "        assert.equal(audio.status, 'complete');"
end = "        assert.equal(live.size, 0, 'Cursor remained live after retired device close');"
start = collector.index(begin)
stop = collector.index(end, start) + len(end)
audio_body = collector[start:stop]
adapted_audio = "        let starts: Cursor[] = [], stops: Cursor[] = [];\n        if (observed) {\n" + audio_body.replace('const starts =', 'starts =').replace('const stops =', 'stops =') + "\n        } else assert.equal(audio, undefined, 'CURSOR_TRACE_MUST_BE_ABSENT_WHEN_OFF');\n"
adapted_audio += "        for(const line of stderr.split('\\n')) { let value; try {value=JSON.parse(line);}catch{continue;} assert(!(value.kind==='native-audio-output/1'&&value.status==='failed'), 'AUDIO_OUTPUT_FAILURE'); }"
patches = [
    ["from '../../../../scripts/engine/r16-owned-startup-position-v2.ts'", "from './owned-audio-startup.ts'"],
    ["r16-player-ui-counter-numeric150-startup-continuation", "r16-player-audio-cursor-numeric150"],
    ["'player-ui-counter-numeric150-startup-continuation',", "'player-audio-cursor-numeric150',"],
    ["CURRENT144DPI_STARTUP_UI_COUNTER_OFF_ON_ORIGINAL600_FRAME_NUMERIC_LAYER_NOT_FULL_QUALIFICATION", "ACTUAL144DPI_AUDIO_CURSOR_OPTION_OFF_ON_ORIGINAL600_FRAME_NUMERIC_ONLY"],
    ["[1, 2].flatMap", "[0, 1, 2].flatMap"],
    ["current150-full600-frame-ui-counter-", "current150-full600-frame-audio-cursor-"],
    ["const args = ['--package', packagePath, '--native-window-input-trace', '--native-audio-cursor-trace', '--profile-frames', '1320'];",
     "const args = ['--package', packagePath, '--native-window-input-trace', ...(observed ? ['--native-audio-cursor-trace'] : []), '--profile-frames', '1320'];"],
    ["      if (observed) env.AI_GAME_PLAYER_OBSERVE_UI_WORK = '1';", "      // UI work instrumentation is absent in both cursor-recording arms."],
    ["'scripts/engine/r16-owned-startup-position-v2.py'", json.dumps(str(out / 'owned-audio-startup.py'))],
    ["'scripts/engine/r16-owned-startup-position-v2.ts'", json.dumps(str(out / 'owned-audio-startup.ts'))],
    ["'docs/testing/R16-PLAYER-UI-COUNTER-NUMERIC150-STARTUP-CONTINUATION.json'", json.dumps(policy_path)],
    ["assert(r && audio); assert.equal(r.framesPresented, 1320);", "assert(r); assert.equal(!!audio, observed); assert.equal(r.framesPresented, 1320);"],
    ["assert.equal(ui.work !== null, observed); assert.equal(ui.glyphWork !== null, observed);", "assert.equal(ui.work !== null, false); assert.equal(ui.glyphWork !== null, false);"],
    [audio_body, adapted_audio],
    ["starts: starts.length, stops: stops.length,", "starts: observed ? starts.length : null, stops: observed ? stops.length : null,"],
]
patches.append(["const bound = { ...receipt.hashes, ...receipt.artifactHashes } as Record<string, string>;\nfor (const [p, h] of Object.entries(bound)) assert.equal(hashFile(p), h, p);", preflight])
recorded_patches = []
for before, after in patches:
    count = collector.count(before)
    assert count > 0, before
    collector = collector.replace(before, after)
    recorded_patches.append(dict(before=before, after=after, count=count))
collector_path = out / 'collector.ts'
collector_path.write_bytes(collector.encode('utf8'))
write(out / 'method.json', dict(identity='r16-audio-cursor-numeric150-method/1', previousCollector=str(old), previousCollectorSha256=sha(old),
                               generatedCollector=str(collector_path), generatedSha256=sha(collector_path), patches=recorded_patches,
                               pythonHelperOriginal=str(ROOT / 'scripts/engine/r16-owned-startup-position-v2.py'), pythonHelperEdits=python_edits,
                               tsHelperOriginal=str(ROOT / 'scripts/engine/r16-owned-startup-position-v2.ts'), tsHelperEdits=ts_edits))
previous_policy = read(ROOT / 'docs/testing/R16-PLAYER-UI-COUNTER-NUMERIC150-STARTUP-CURRENT.json')
raw_edits = [
    ["assert raw['uiWorkEnvironment'] == ('1' if observed else None)", "assert raw['uiWorkEnvironment'] is None"],
    ["audio = next(row for row in output if row['kind'] == 'native-audio-cursor-trace/1')", "audio = next((row for row in output if row['kind'] == 'native-audio-cursor-trace/1'), None)"],
    ["assert (ui['work'] is not None) is observed and (ui['glyphWork'] is not None) is observed", "assert ui['work'] is None and ui['glyphWork'] is None"],
    ["    cursors(audio, submitted[-1]['tick'])", "    if observed:\n        cursors(audio, submitted[-1]['tick'])\n    else:\n        assert audio is None"],
    ["starts=32, stops=32, dpi=1", "starts=32 if observed else None, stops=32 if observed else None, dpi=1"],
]
geometry = previous_policy['rawAccountingGeometry']
# Geometry replacement of return scalars follows the separately declared option projection.
geometry = [p if p[0] != 'starts=32, stops=32, dpi=1' else ['dpi=1, identity=', 'dpi=1.5, identity='] for p in geometry]
raw_source = (ROOT / previous_policy['rawAccounting']).read_text(encoding='utf8')
raw_tree = ast.parse(raw_source)
function = ast.get_source_segment(raw_source, next(n for n in raw_tree.body if isinstance(n, ast.FunctionDef) and n.name == 'validate'))
for before, after in raw_edits + geometry:
    assert function.count(before) == 1, before
    function = function.replace(before, after)
compile(function, 'frozen_raw_projection', 'exec')
inputs = {str(ROOT / p): sha(ROOT / p) for p in bound}
for p in [old, build_path, Path(__file__), out / 'owned-audio-startup.py', out / 'owned-audio-startup.ts',
          out / 'collector.ts', out / 'method.json', out / 'inventory-preflight.json', ROOT / previous_policy['rawAccounting'],
          ROOT / previous_policy['originalCursorAudit'], ROOT / 'scripts/engine/check-r16-player-ui-counter-numeric150-startup-current.py']:
    inputs[str(p)] = sha(p)
for alias in aliases:
    inputs[alias['snapshot']] = sha(alias['snapshot'])
policy = dict(identity='r16-player-audio-cursor-numeric150/1', status='FROZEN_BEFORE_FIRST_NATIVE_ACTOR',
              method=str(out / 'method.json'), out=str(out), build=str(build_path), inputs=inputs, sourceAliases=aliases,
              work=dict(nativeWindows=6, pairs=3, actualDpi=144, uiItems=200, retainedRows=20, voices=32, clips=4,
                        sampledPresentationsPerWindow=1320, fixedWarmup=120, selectedSampledFrames=600, osObservationFrames=[160,400,640,880,1200]),
              selection='Only --native-audio-cursor-trace differs. UI work absent and --native-window-input-trace/--profile-frames1320 retained in both. No profiler-off or whole-observer-off claim.',
              originalAssertions='All unchanged numerical and owned-startup checks retained. The complete original32start/32stop/live-set cursor assertions remain verbatim in enabled arms; disabled arms must expose no cursor report. Disabled cursor ownership and endpoint identity are NOT_RUN, never inferred from absent records.',
              rawAccounting=previous_policy['rawAccounting'], rawAccountingEdits=raw_edits + geometry,
              originalCursorAudit=previous_policy['originalCursorAudit'], cursorCapacityPredicate=previous_policy['cursorCapacityPredicate'],
              originalBudgets=read(ROOT / 'docs/design/R16-MEASUREMENT-CONTRACT.json')['budgets'],
              sourceScope='Exact unchanged Release binary from its frozen build epoch. Five source differences explicitly mapped to preserved preimages: two diagnostic Rust error-context additions and three TS-only host/validation optimizations. No fresh current-source native Release build is claimed. Fixture/compiler actual current-source dependencies bound by generated collector.',
              failurePolicy='One shot. All six results retained; stop subsequent native launches after first failure. No retry or favorable-window substitution.',
              limits='Selected audio-recorder option numerical budgets at one actual150% display only. No acoustic phase/physical second output/allDPI,profiler-off,whole observer neutrality,StudioRSS/GPU or formal qualification.',
              priorRecord=str(ROOT / 'artifacts/engine-functional/r16-host-snapshot-header/prepared-ij91pf73/record-qxuw5yfi/record.json'),
              preservedPreflightFailure=str(ROOT / 'artifacts/engine-functional/r16-player-audio-cursor-numeric150/prepared-ffzvxka7/preflight-failure.json'), productChanged=False, qualification='NOT_RUN', formalAdmission=False)
write(out / 'contract.json', policy)
print(json.dumps(dict(root=str(out), sourceAliases=5, originalInputs=len(inputs), newNativeActors=0, status=policy['status'])))
