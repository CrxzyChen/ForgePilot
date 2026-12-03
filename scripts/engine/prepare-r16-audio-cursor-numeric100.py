"""Derive only actual96DPI placement/geometry from the frozen150 cursor method."""
import hashlib, importlib.util, json, tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PARENT = ROOT / 'artifacts/engine-functional/r16-player-audio-cursor-numeric150/prepared-0ziankst'
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))

def sha(p):
    with Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()

def write(p, value):
    Path(p).write_bytes((json.dumps(value, indent=2)+'\n').encode('utf8'))

previous = read(PARENT / 'contract.json')
previous_method = read(previous['method'])
previous_audit = read(PARENT / 'audit-v2-result.json')
assert previous_audit['status'] == 'PASS_SCOPED_ACTUAL150_AUDIO_CURSOR_NUMERIC_BUDGETS'
for p, h in previous['inputs'].items():
    assert sha(p) == h, p
folder = ROOT / 'artifacts/engine-functional/r16-player-audio-cursor-numeric100'
folder.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='prepared-', dir=folder))
module_spec = importlib.util.spec_from_file_location('existing_monitor_inventory', ROOT / 'scripts/engine/r16-owned-startup-position-v2.py')
module = importlib.util.module_from_spec(module_spec)
module_spec.loader.exec_module(module)
module.signatures()
inventory = module.monitors()
selected = [m for m in inventory if m['dpiResult'] == 0 and m['dpi'] == [96,96]]
assert len(selected) == 1
assert selected[0]['work'][2]-selected[0]['work'][0] >= 1984 and selected[0]['work'][3]-selected[0]['work'][1] >= 1160
write(out / 'inventory-preflight.json', dict(status='PASS_READ_ONLY_EXISTING96DPI', monitors=inventory, newNativeActors=0))

def transform(name, edits):
    source = PARENT / name
    text = source.read_text(encoding='utf8')
    for before, after in edits:
        assert text.count(before) == 1, before
        text = text.replace(before, after)
    if name.endswith('.py'):
        compile(text, str(out / name), 'exec')
    (out / name).write_bytes(text.encode('utf8'))
    return str(source)

python_edits = [["r['dpi'] == [144, 144]", "r['dpi'] == [96, 96]"]]
ts_edits = [["assert.deepEqual(value.selectedMonitor.dpi, [144, 144]);", "assert.deepEqual(value.selectedMonitor.dpi, [96, 96]);"],
            ['launchOwnedPlayerAt144Dpi', 'launchOwnedPlayerAt96Dpi'],
            [str(PARENT).replace('\\','\\\\'), str(out).replace('\\','\\\\')]]
python_original = transform('owned-audio-startup.py', python_edits)
ts_original = transform('owned-audio-startup.ts', ts_edits)
text = (PARENT / 'collector.ts').read_text(encoding='utf8')
edits = [
    [json.dumps(str(PARENT))[1:-1], json.dumps(str(out))[1:-1]],
    ["const base = 'artifacts/engine-functional/r16-player-audio-cursor-numeric150';", "const base = 'artifacts/engine-functional/r16-player-audio-cursor-numeric100';"],
    ["'player-audio-cursor-numeric150',", "'player-audio-cursor-numeric100',"],
    ['ACTUAL144DPI_AUDIO_CURSOR_OPTION_OFF_ON_ORIGINAL600_FRAME_NUMERIC_ONLY', 'ACTUAL96DPI_AUDIO_CURSOR_OPTION_OFF_ON_ORIGINAL600_FRAME_NUMERIC_ONLY'],
    ['launchOwnedPlayerAt144Dpi', 'launchOwnedPlayerAt96Dpi'],
    ['current150-full600-frame-audio-cursor-', 'current100-full600-frame-audio-cursor-'],
    ["assert.equal(ui.dpi, 1.5, 'ACTUAL150_REQUIRED');", "assert.equal(ui.dpi, 1, 'ACTUAL100_REQUIRED');"],
]
patches = []
for before, after in edits:
    count = text.count(before)
    assert count > 0, before
    text = text.replace(before, after)
    patches.append(dict(before=before, after=after, count=count))
(out / 'collector.ts').write_bytes(text.encode('utf8'))
write(out / 'method.json', dict(identity='r16-audio-cursor-numeric100-method/1', previousCollector=str(PARENT / 'collector.ts'),
    previousCollectorSha256=sha(PARENT / 'collector.ts'), generatedCollector=str(out / 'collector.ts'),
    generatedSha256=sha(out / 'collector.ts'), patches=patches, pythonHelperOriginal=python_original,
    pythonHelperEdits=python_edits, tsHelperOriginal=ts_original, tsHelperEdits=ts_edits,
    parent150Method=str(PARENT / 'method.json'), parent150MethodSha256=sha(PARENT / 'method.json')))
policy = dict(previous)
policy.update(identity='r16-player-audio-cursor-numeric100/1', out=str(out), method=str(out / 'method.json'),
    work=previous['work'] | dict(actualDpi=96),
    rawAccountingEdits=[p for p in previous['rawAccountingEdits'] if p[0] not in ["assert ui['dpi'] == 1", '== (1280, 720)', 'dpi=1, identity=']],
    ownershipEdits=[["assert start['selectedMonitor']['dpi'] == [144, 144]", "assert start['selectedMonitor']['dpi'] == [96, 96]"]],
    priorRecord=str(PARENT / 'record-k0rjgpjs/record.json'),
    preservedRunnerFailure=str(PARENT / 'runner-v1-syntax-failure.json'),
    historicalAuditFailures=[str(PARENT / n) for n in ['audit-v1-control-failure.json','record-v1-guard-failure.json']],
    limits='Selected audio-recorder option numerical budgets at one actual100% display only. Existing actual150% evidence retained separately. No acoustic phase/physical second output,actual200%,profiler-off,whole observer neutrality,StudioRSS/GPU or formal qualification.',
    parent150Contract=str(PARENT / 'contract.json'), parent150Audit=str(PARENT / 'audit-v2-result.json'))
inputs = dict(previous['inputs'])
for p in [Path(__file__), PARENT / 'contract.json', PARENT / 'audit-v2-result.json', PARENT / 'method.json',
          PARENT / 'collector.ts', PARENT / 'owned-audio-startup.py', PARENT / 'owned-audio-startup.ts',
          out / 'collector.ts', out / 'owned-audio-startup.py', out / 'owned-audio-startup.ts', out / 'method.json', out / 'inventory-preflight.json']:
    inputs[str(p)] = sha(p)
policy['inputs'] = inputs
write(out / 'contract.json', policy)
print(json.dumps(dict(root=str(out), status=policy['status'], actualDpi=96, inputBindings=len(inputs), nativeActors=0)))
