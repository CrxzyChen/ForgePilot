"""Phase-addressable specialization of the existing memory-infra observer."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
out = Path(tempfile.mkdtemp(prefix='stable-shell-gpu-pairs-method-', dir=ROOT/'artifacts/engine-product/N08'))
records = []


def specialize(name, destination, replacements):
    original_path = ROOT/'scripts/engine-product'/name
    original = source = original_path.read_text(encoding='utf8')
    for before, after in replacements:
        assert source.count(before) == 1, (name, before)
        source = source.replace(before, after)
    reverse = source
    for before, after in reversed(replacements):
        assert reverse.count(after) == 1, (name, after)
        reverse = reverse.replace(after, before)
    assert reverse == original
    destination.write_text(source, encoding='utf8', newline='\n')
    records.append(dict(original=str(original_path), originalSha256=sha(original_path), generated=str(destination), generatedSha256=sha(destination), edits=[dict(before=a, after=b) for a, b in replacements]))


helper = out/'paired-memory.mjs'
selected = "[6, 18, 36].flatMap(cycle => ['before-close', 'after-close'].map(phase => ({cycle, phase})))"
specialize('studio-native-memory-attribution.mjs', helper, [
    ('[6, 7, 8, 18, 19, 20, 36, 37, 38]', selected),
    ('async boundary(cycle) {', 'async boundary(cycle, phase) {'),
    ('if (!selected.includes(cycle)) return;', "if (![6, 18, 36].includes(cycle)) return;\n      if (!['before-close', 'after-close'].includes(phase)) throw Error('NATIVE_MEMORY_BOUNDARY_PHASE');"),
    ('if (stopped || rows.some(row => row.cycle === cycle))', 'if (stopped || selected[rows.length]?.cycle !== cycle || selected[rows.length]?.phase !== phase)'),
    ("const row = { cycle, status:", "const row = { cycle, phase, status:"),
    ("const stem = 'native-memory-' + cycle;", "const stem = 'native-memory-' + cycle + '-' + phase;"),
    ("r.cycle === selected[i] && r.status === 'SEALED'", "r.cycle === selected[i].cycle && r.phase === selected[i].phase && r.status === 'SEALED'"),
])
mode = sys.argv[1]
entry = out/'entry.mjs'
contract = 'N08-STABLE-SHELL-GPU-PAIRS.json'
if mode == 'preflight':
    specialize('check-studio-native-memory-attribution.mjs', entry, [
        ("from '../engine/evidence.ts'", 'from '+json.dumps((ROOT/'scripts/engine/evidence.ts').as_uri())),
        ("from './studio-native-memory-attribution.mjs'", 'from '+json.dumps(helper.as_uri())),
        ("createRequire(import.meta.url)", "createRequire("+json.dumps((ROOT/'package.json').as_uri())+")"),
        ("resolve('scripts/engine-product/studio-native-memory-attribution.mjs')", json.dumps(str(helper))),
        ("for(const cycle of [6,7,8,18,19,20,36,37,38])await observer.boundary(cycle);", "await assert.rejects(observer.boundary(6,'after-close'),/NATIVE_MEMORY_BOUNDARY_ORDER/u);\n await assert.rejects(observer.boundary(6,'unknown'),/NATIVE_MEMORY_BOUNDARY_PHASE/u);\n for(const cycle of [6,18,36])for(const phase of ['before-close','after-close'])await observer.boundary(cycle,phase);\n await assert.rejects(observer.boundary(36,'after-close'),/NATIVE_MEMORY_BOUNDARY_ORDER/u);"),
        ("'studio-native-memory-attribution', 'DIAGNOSTIC", "'stable-shell-gpu-pairs', 'DIAGNOSTIC"),
        ('actual-electron-nine-separately-sealed-single-dump-streams', 'actual-electron-six-phase-addressed-separately-sealed-dumps'),
        ('assert.equal(result.rows.length, 9)', 'assert.equal(result.rows.length, 6)'),
        ("row.cycle + '-trace.json'", "row.cycle + '-' + row.phase + '-trace.json'"),
        ('dumps: 9, sealedFiles: 9', 'dumps: 6, sealedFiles: 6'),
        ('observer.boundary(6),', "observer.boundary(6, 'before-close'),"),
        ('N08-STUDIO-GPU-ALLOCATION-ATTRIBUTION.json', contract),
    ])
elif mode == 'collect':
    replacements = [("from '"+m+"'", 'from '+json.dumps((ROOT/'scripts/engine-product'/m).resolve().as_uri())) for m in ['./studio-observer-async-io.mjs', '../engine/evidence.ts', '../engine/lifecycle-record-writes.ts']]
    replacements += [
        ('N08-STUDIO-GPU-ALLOCATION-ATTRIBUTION.json', contract),
        ('preflight.cases[0].details.dumps, 9', 'preflight.cases[0].details.dumps, 6'),
        ('matrix.windows.length, 2', 'matrix.windows.length, 3'),
        ('matrix.windows[1].numeric.status', 'matrix.windows[2].numeric.status'),
        ('matrix.notRunRepetitions, [3]', 'matrix.notRunRepetitions, []'),
        ('const failed = matrix.windows[1].collected.directory;', 'const failed = matrix.windows[2].collected.directory;'),
        ("resolve('artifacts/engine-product/N08/studio-gpu-attribution-')", "resolve('artifacts/engine-product/N08/stable-shell-gpu-pairs-')"),
        ("resolve('scripts/engine-product/studio-native-memory-attribution.mjs')", json.dumps(str(helper))),
        ("change(\"write('cycle-'+cycle,sample);console.log\", \"write('cycle-'+cycle,sample);await attribution.boundary(cycle);console.log\");", "change(\"const beforeClose=app.getAppMetrics(),closeAt=performance.now();\", \"const beforeClose=app.getAppMetrics(),closeAt=performance.now();await attribution.boundary(cycle,'before-close');\");\nchange(\"write('cycle-'+cycle,sample);console.log\", \"write('cycle-'+cycle,sample);await attribution.boundary(cycle,'after-close');console.log\");"),
    ]
    replacements += [('for (const p of [process.argv[1],', 'for (const p of ['+','.join(json.dumps(str(p)) for p in [Path(__file__).resolve(), out/'method.json'])+',process.argv[1],')]
    specialize('diagnose-studio-gpu-allocations.mjs', entry, replacements)
else:
    raise ValueError(mode)
(out/'method.json').write_text(json.dumps(dict(identity='stable-shell-gpu-pairs-specialization/1', mode=mode, records=records, qualification='NOT_RUN'), indent=2), encoding='utf8')
run = subprocess.Popen(['node', str(entry), *sys.argv[2:]], cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding='utf8', creationflags=subprocess.CREATE_NO_WINDOW)
with (out/'output.txt').open('w', encoding='utf8') as log:
    for line in run.stdout:
        log.write(line); log.flush(); print(line, end='', flush=True)
code = run.wait()
(out/'process.json').write_text(json.dumps(dict(exit=code, qualification='NOT_RUN'), indent=2), encoding='utf8')
sys.exit(code)
