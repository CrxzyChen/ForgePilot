"""Bind actual GPU failures, repaired executions and ordinary window retirement."""
import hashlib
import json
from pathlib import Path
import re
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
bindings = {}


def bind(name, expected=None):
    path = (ROOT / name).resolve()
    with path.open('rb') as stream:
        value = hashlib.file_digest(stream, 'sha256').hexdigest()
    assert expected is None or value == expected, str(path)
    bindings[str(path)] = value
    return value


def read(name):
    bind(name)
    return json.loads((ROOT / name).read_text(encoding='utf8'))


def main():
    baseline, current, windows, guard = map(Path, sys.argv[1:])
    previous = read(baseline / 'before.json')
    assert read(baseline / 'execution.json')['exitCode'] != 0
    bind(baseline / 'cargo.log')
    log = (ROOT / baseline / 'cargo.log').read_text(encoding='utf8')
    assert 'test result: FAILED. 0 passed; 4 failed; 0 ignored;' in log
    baseline_names = re.findall(r"thread 'sprite_resource_budget_tests::([^']+)'", log)
    assert len(set(baseline_names)) == 4
    changed = []
    for row in previous['inputs']:
        bind(Path(row['snapshot']), row['sha256'])
        if bind(Path(row['path'])) != row['sha256']:
            changed.append(row['path'])
    assert sorted(changed) == sorted(['crates/player/src/main.rs', 'crates/player/src/native_sprite_instances.rs', 'crates/player/src/renderer_diagnostics.rs'])
    checks = read(current)
    assert checks['status'] == 'PASS' and checks['changedInputs'] == []
    for name, digest in {**checks['hashes'], **checks['gpuArtifacts']}.items():
        bind(Path(name), digest)
    bind(Path(checks['binary']['path']), checks['binary']['sha256'])
    counts = {}
    for row in checks['commands']:
        assert row['status'] == 'PASS' and row['exitCode'] == 0
        bind(Path(row['log']), row['logSha256'])
        content = Path(row['log']).read_text(encoding='utf8')
        if row['name'] != 'build':
            summaries = re.findall(r'test result: ok\. (\d+) passed; (\d+) failed; (\d+) ignored;', content)
            assert len(summaries) == 1 and summaries[0][1:] == ('0', '0')
            counts[row['name']] = int(summaries[0][0])
            if row['name'] == 'sprite_resource_budget_tests':
                for name in baseline_names:
                    assert f'test sprite_resource_budget_tests::{name} ... ok' in content
    assert counts == {'sprite_resource_budget_tests': 4, 'native_sprite_gpu_tests': 2,
                      'native_mesh_instances::tests': 1, 'native_primitive_instances::tests': 2,
                      'renderer_diagnostics::tests': 6}
    actual = {p.parent.name: read(p) for p in Path(current).parent.glob('gpu/*/result.json')}
    assert set(actual) == {'accounting', 'budget', 'retirement', 'scene'}
    assert actual['accounting']['actualSpriteBytes'] == 160 and actual['accounting']['actualOwnedBytes'] == 224
    assert actual['accounting']['legacy']['ownedResourcePayloadBytes'] == 64
    assert actual['budget']['rejectedBytes'] == 143 and actual['budget']['oneSpriteExact'] == 144 and actual['budget']['twoSpritesExact'] == 224
    assert actual['retirement']['retired']['bufferReleases'] == 4
    assert actual['retirement']['rebuilt']['bufferAllocations'] == 8
    assert actual['scene']['remainingSlots'] == 0 and actual['scene']['work']['bufferReleases'] == 4
    window = read(windows)
    assert window['status'] == 'PASS' and len(window['cases']) == 2
    for name, digest in {**window['hashes'], **window['artifacts']}.items():
        bind(Path(name), digest)
    for case in window['cases']:
        assert case['status'] == 'PASS' and case['exitCode'] == 0 and case['readerErrors'] == []
        assert case['terminal']['complete'] and case['terminal']['succeeded'] and case['terminal']['outstandingContexts'] == 0
        assert case['close']['status'] == 'CLOSED' and all(case['close']['data'][k] for k in ['teardownComplete','workerReleased','audioReleased','rendererReleased','windowReleased'])
        assert len(case['rendererSnapshots']) == 2
        for sample in case['rendererSnapshots']:
            assert sample['format'] == 'native-player-renderer-resources/1'
            assert sample['ownedResourcePayloadBytes'] == sample['staticAssetPayloadBytes'] + sum(sample['dynamicPayloadBytes'].values())
            assert 'sprite-instance-buffers' in sample['unaccountedCategories']
    architecture = read(guard)
    assert architecture['status'] == 'PASS' and len(architecture['cases']) == 4
    assert all(c['status'] == 'PASS' for c in architecture['cases'])
    assert not architecture.get('failures') and not architecture.get('skips') and not architecture.get('changedInputs')
    for field in ['hashes', 'artifactHashes']:
        for name, digest in architecture.get(field, {}).items():
            bind(Path(name), digest)
    for name in [Path(__file__), baseline/'post-baseline-overlap.json', Path('lib/roadmap.ts'), Path('docs/design/ENGINE-FUNCTIONAL-PLAN.json')]:
        bind(name)
    plan = read(Path('docs/design/ENGINE-FUNCTIONAL-PLAN.json'))
    assert plan['accepted'] == 33
    out = Path(tempfile.mkdtemp(prefix='record-', dir=ROOT/'artifacts/engine-functional/r16-sprite-resource-budget'))
    result = dict(identity='r16-sprite-resource-budget-repair/1', status='SCOPED_CAPACITY_AND_RETIREMENT_REPAIR_VERIFIED',
                  contract='docs/design/R16-SPRITE-RESOURCE-BUDGET-v1.json', baseline=str(baseline), checks=str(current), windows=str(windows), guard=str(guard),
                  baselineFailures=4, executedTests=counts, ignoredInSelectedExecutions=0, ordinaryWindowJourneys=2, ordinaryResourceReads=4,
                  productChanges=changed, hashes=bindings,
                  limits=['Resources/1 explicitly retains its sprite exclusion; no new Studio/MCP sprite category delivery is claimed.',
                          'Payload accounting and owner retirement are not driver VRAM, total memory trend or GPU timing qualification.',
                          'Historical private Release and isolated Workbench source epochs remain historical after this native change.',
                          'Post-baseline mutable-source verification overlapped the intended product edit and failed; its record is preserved. Frozen baseline sources and expected-only changes are independently checked here.',
                          'Second physical audio endpoint remains DEFERRED_NOT_RUN.'],
                  qualification='NOT_RUN', formalAdmission=False, formalProgress='33/48')
    (out/'record.json').write_text(json.dumps(result, indent=2)+'\n')
    print(json.dumps(dict(path=str(out/'record.json'), sha256=bind(out/'record.json'), tests=sum(counts.values()), bindings=len(bindings))))


if __name__ == '__main__':
    main()
