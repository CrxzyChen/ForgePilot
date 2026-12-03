"""Derive native entry adapters while retaining the original fixed-tail body."""
from pathlib import Path
import hashlib
import json

ROOT = Path(__file__).resolve().parents[2]


def change(text, old, new):
    assert text.count(old) == 1, old
    return text.replace(old, new)


def write(path, text):
    target = ROOT / path
    if target.exists():
        assert target.read_text(encoding='utf8') == text, f'Refuse to overwrite bound tool: {path}'
        return
    target.write_text(text, encoding='utf8')


def main():
    profile_path = 'docs/testing/R17-NATIVE-LAUNCHER-TAIL-v1.json'
    base_path = 'scripts/engine/measure-r17-control-tail-v2.mjs'
    baseline = ROOT / base_path
    profile = json.loads((ROOT / 'docs/testing/R17-CONTROL-TAIL-PROFILE-v2.json').read_text())
    profile.update(identity='r17-native-launcher-tail/1', entries=['native-launcher-bundled'],
                   schedule='Repetitions1,2,3; presets2d,3d,mixed; nine fresh native Rust launcher and Electron runtime ownership groups, serially. No additional warmup or sample selection.',
                   delivery='Current private Release Player plus byte-identical ordinary MCP/compute bundle, kernel/world/compute guard and Rust launcher in a copied isolated app root. Exact Electron executable via production engineMcpLaunch; no installation or publication.',
                   preparedBaseline='artifacts/engine-functional/r17-native-launcher-baseline/prepared-3se5II/prepared.json',
                   currentPlayerBuild='artifacts/engine-functional/r16-player-gpu-error-scope-build/prepared-8iip8ij7/build-binding.json',
                   oldPlayerSourceSnapshot='artifacts/engine-functional/r16-player-gpu-close-baseline/run-lfxlgftl',
                   playerSourceReplacement=['crates/player/src/complete_frame_profile.rs', 'crates/player/src/main.rs', 'crates/player/src/window_gpu_profile.rs'])
    for key, path in [('tailActor', base_path), ('nativeAdapter', 'scripts/engine/r17-launcher-envelope-client.mjs')]:
        profile[key] = dict(path=path, sha256=hashlib.sha256((ROOT / path).read_bytes()).hexdigest())
    profile['missingDimensions'].append('Installed distribution qualification; private root only')
    write(profile_path, json.dumps(profile, indent=2) + '\n')
    text = baseline.read_text(encoding='utf8')
    text = change(text, "'./r17-envelope-mcp-client.mjs'", "'./r17-launcher-envelope-client.mjs'")
    text = change(text, "'docs/testing/R17-CONTROL-TAIL-PROFILE-v2.json'", repr(profile_path))
    text = change(text, "const mode=process.argv[2];assert(['source','bundled'].includes(mode),'Select source or bundled');", "const mode=process.argv[2];assert.equal(mode,'native-launcher-bundled');")
    text = change(text, "'artifacts/engine-functional/r17-control-tail'", "'artifacts/engine-functional/r17-native-launcher-tail'")
    begin = text.index('let host={};')
    end = text.index('const deps=await build(', begin)
    text = text[:begin] + """const preparedPath=resolve(process.argv[5]),prepared=readJson(preparedPath);
assert.equal(prepared.status,'PREPARED_NOT_MEASURED');
assert.equal(prepared.identity,profile.identity);
for(const [p,h]of Object.entries(prepared.hashes))assert.equal(hashFile(p),h,p);
assert.equal(hashFile(profile.tailActor.path),profile.tailActor.sha256);
assert.equal(hashFile(profile.baselineActor.path),profile.baselineActor.sha256);
assert.equal(hashFile(profile.nativeAdapter.path),profile.nativeAdapter.sha256);
const host={applicationRoot:prepared.applicationRoot,runtimeExecutable:prepared.runtimeExecutable,env:{AIGAME_STUDIO_ROOT:prepared.applicationRoot}};
sources.push(preparedPath,...Object.keys(prepared.hashes));
""" + text[end:]
    text = change(text, 'identity:profile.identity,mode,repetition,selectedPreset,reference:', 'identity:profile.identity,mode,repetition,selectedPreset,runtimeVersions:prepared.runtimeVersions,reference:')
    text = change(text, " let label={preset:seed.preset,phase:'cold',slot:0},request=0;", " artifacts.push(transcript+'-launch.json');\n let label={preset:seed.preset,phase:'cold',slot:0},request=0;")
    text = change(text, "'P88-01-control-tail-v2'", "'P88-01-native-launcher-tail'")
    # The complete timed actor after launch and all original assertions remain exact.
    original = baseline.read_text(encoding='utf8')
    start, finish = ' let label={preset:seed.preset', "await runEngineGate("
    assert text[text.index(start):text.index(finish)] == original[original.index(start):original.index(finish)]
    write('scripts/engine/measure-r17-native-launcher-tail.mjs', text)
    runner = (ROOT / 'scripts/engine/run-r17-control-tail-matrix.py').read_text(encoding='utf8')
    for old, new in [
        ('frozen18-cell', 'frozen9-cell'),
        ('R17-CONTROL-TAIL-PROFILE-v2.json', 'R17-NATIVE-LAUNCHER-TAIL-v1.json'),
        ('measure-r17-control-tail-v2.mjs', 'measure-r17-native-launcher-tail.mjs'),
        ("parser.add_argument('--bundled-receipt',required=True)", "parser.add_argument('--prepared',required=True)"),
        ("receipt=ROOT/args.bundled_receipt;build=read(receipt);assert build['status']=='PASS'", "receipt=ROOT/args.prepared;build=read(receipt);assert build['status']=='PREPARED_NOT_MEASURED'"),
        ("{**build['hashes'],**build['artifactHashes']}", "build['hashes']"),
        ("'artifacts/engine-functional/r17-control-tail-matrix'", "'artifacts/engine-functional/r17-native-launcher-tail-matrix'"),
        ('P88-01-control-tail-v2', 'P88-01-native-launcher-tail'),
        ("identity='r17-control-tail-matrix/2'", "identity='r17-native-launcher-tail-matrix/1'"),
        ('cells=18', 'cells=9'),
        ("if cell['mode']=='bundled':argv.append(str(receipt))", "argv.append(str(receipt))"),
        ('total=18', 'total=9'),
        ('if index<17:', 'if index<8:'),
    ]:
        runner = change(runner, old, new)
    write('scripts/engine/run-r17-native-launcher-tail-matrix.py', runner)
    print(json.dumps(dict(status='DERIVED_WITH_ORIGINAL_ACTOR_BODY', profile=profile_path)))


if __name__ == '__main__':
    main()
