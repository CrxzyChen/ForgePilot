"""Verify the ordinary main's policy at readiness through the real bootstrap."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
original_path = ROOT / 'scripts/engine-product/check-studio-startup-workbench.py'
original = original_path.read_text(encoding='utf8'); source = original; edits = []
out = Path(tempfile.mkdtemp(prefix='compositor-workbench-method-', dir=ROOT / 'artifacts/engine-product/N08'))


def change(before, after):
    global source
    assert source.count(before) == 1, before
    source = source.replace(before, after); edits.append(dict(before=before, after=after))


change('ROOT = Path(__file__).resolve().parents[2]', 'ROOT = Path(' + repr(str(ROOT)) + ')')
change("prefix='startup-workbench-'", "prefix='compositor-workbench-'")
change("entry.write_text(prefix+before_entry,encoding='utf8')", """prefix += "app.once('ready',()=>writeFileSync("+json.dumps(str(out/'compositor-policy.json'))+",JSON.stringify({ready:app.isReady(),value:app.commandLine.getSwitchValue('force-gpu-mem-available-mb'),versions:process.versions})));\\n"
entry.write_text(prefix+before_entry,encoding='utf8')""")
change("'studio-startup-workbench', 'ACTUAL_BOOTSTRAP_WORKBENCH_FUNCTIONAL_NOT_MEMORY_QUALIFICATION'", "'studio-compositor-workbench', 'ORDINARY_COMPOSITOR_BOOTSTRAP_NOT_NUMERIC_QUALIFICATION'")
change("    const cycles = read(join(out, 'cycles.json'));\"\"\")", """    const compositor=read(join(out,'compositor-policy.json'));assert.equal(compositor.ready,true);assert.equal(compositor.value,'128');
    const cycles = read(join(out, 'cycles.json'));\"\"\")""")
change("counters,transport,startup,bootstrapPid:child.pid", "counters,transport,startup,compositor,bootstrapPid:child.pid")
change("for p in [Path(__file__).resolve(),build_path,", "for p in [" + ','.join('Path(' + repr(str(p)) + ')' for p in [Path(__file__).resolve(), original_path, out / 'method.json', ROOT / 'docs/development/contracts/N08-STUDIO-COMPOSITOR-CAPACITY.json']) + ',Path(__file__).resolve(),build_path,')
reverse = source
for edit in reversed(edits):
    assert reverse.count(edit['after']) == 1
    reverse = reverse.replace(edit['after'], edit['before'])
assert reverse == original
entry = out / 'check.py'; entry.write_text(source, encoding='utf8')
compile(source, str(entry), 'exec')
(out / 'method.json').write_text(json.dumps(dict(identity='studio-compositor-workbench-specialization/1', original=str(original_path),
    originalSha256=sha(original_path), generated=str(entry), generatedSha256=sha(entry), edits=edits,
    assertionsPreserved=True, qualification='NOT_RUN'), indent=2), encoding='utf8')
run = subprocess.run([sys.executable, '-X', 'utf8', str(entry), *sys.argv[1:]], cwd=ROOT, capture_output=True,
    text=True, encoding='utf8', creationflags=subprocess.CREATE_NO_WINDOW)
(out / 'process.json').write_text(json.dumps(dict(exit=run.returncode, stdout=run.stdout, stderr=run.stderr), indent=2), encoding='utf8')
print(run.stdout); print(run.stderr, file=sys.stderr)
print(json.dumps(dict(method=str(out / 'method.json'), exit=run.returncode)))
sys.exit(run.returncode)
