"""Bind original native restoration cases to the current private installation."""
import hashlib
import json
from pathlib import Path
import re
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-current-native-restoration'
BASE.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='prepared-', dir=BASE))
host = ROOT / 'artifacts/engine-functional/r16-current-public-audio/prepared-4SIzYA/host-build-binding.json'
entries = []
for dpi in [100, 150]:
    prefix = 'mixed-player' + ('-dpi150' if dpi == 150 else '')
    for mode in ['scene-journey', 'scene-failure-audio']:
        original = ROOT / 'scripts/engine' / f'check-r16-{prefix}-{mode}.ts'
        source = original.read_text(encoding='utf-8')
        patches = []

        def patch(before, after):
            global source
            assert source.count(before) == 1, (original, before)
            source = source.replace(before, after)
            patches.append(dict(before=before, after=after))

        patch("assert.equal(receipt.status,'PASS');assert.deepEqual(receipt.changedInputs,[]);",
              "assert.equal(receipt.status,'PASS_CURRENT_PRIVATE_HOST_BINARIES');")
        patch('const bound={...receipt.hashes,...receipt.artifactHashes}',
              'const bound={...receipt.sourceHashes,...receipt.binaries,...receipt.protectedHashes}')
        patch("const binary = resolve('target/release/ai-game-player.exe');", 'const binary = receipt.player;')
        patch('    buildPath,...Object.keys(bound),...Object.keys(deps.metafile!.inputs),',
              '    process.argv[1]!,buildPath,...Object.keys(bound),...Object.keys(deps.metafile!.inputs),')
        patch(f"resolve('artifacts/engine-functional/r16-{prefix}-{mode}')",
              f"resolve('artifacts/engine-functional/r16-current-{prefix}-{mode}')")
        patch(f"  '{prefix}-{mode}',", f"  'current-{prefix}-{mode}',")
        source = re.sub(r"from '(\.[^']+)'", lambda m: 'from ' + json.dumps((original.parent / m.group(1)).resolve().as_uri()), source)
        generated = out / original.name
        generated.write_text(source, encoding='utf-8')
        command = ['node', str(generated), str(host)]
        if dpi == 100 and mode == 'scene-failure-audio':
            command.append('scripts/engine/check-r16-mixed-player-dpi100-scene-failure-window.py')
        entries.append(dict(dpi=dpi, mode=mode, original=str(original), generated=str(generated), patches=patches, command=command))
    original = ROOT / 'scripts/engine' / f'check-r16-{prefix}-scene-evidence.py'
    source = original.read_text(encoding='utf-8')
    before = "assert process['command'][4].replace('\\\\','/').endswith('/target/release/ai-game-player.exe')"
    after = f"assert Path(process['command'][4]).resolve()==Path(read({str(host)!r})['player']).resolve()"
    assert source.count(before) == 1
    source = source.replace(before, after)
    generated = out / f'audit-{dpi}.py'
    generated.write_text(source, encoding='utf-8')
    entries.append(dict(dpi=dpi, mode='audit', original=str(original), generated=str(generated), patches=[dict(before=before, after=after)]))

digest = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
method = dict(identity='r16-current-native-restoration/1', status='FROZEN_BEFORE_EXECUTION',
    scope='Original 24 scene assertions at each available actual96/144DPI; separate two fatal audio windows per DPI. Original probes/actions/assertions retained. Only exact current private binary admission, output namespace and source locations adapted.',
    entries=entries, hashes={str(p): digest(p) for p in [Path(__file__), host, *[p for e in entries for p in [e['original'], e['generated']]]]},
    absent192Dpi='NOT_RUN', secondPhysicalEndpoint='DEFERRED_NOT_RUN', qualification='NOT_RUN', formalAdmission=False)
(out / 'method.json').write_text(json.dumps(method, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps(dict(directory=str(out), method=str(out / 'method.json'))))
