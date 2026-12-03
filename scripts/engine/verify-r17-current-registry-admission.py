"""Audit the executed registry delta, preserving original actor identities."""
import difflib
import hashlib
import json
from pathlib import Path
import re
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT/'artifacts/engine-functional/r17-current-registry-admission'
MANIFEST = BASE/'prepared-7rQOlF/manifest.json'
GATES = [
    'studio-frame-publication/run-ipWp0L',
    'controller-preview-backend/run-xlr3o6',
    'preview-cancellation/run-a9OXDg',
    'resource-worker-interruption/run-pFFZ6J',
]
bindings = {}


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def bind(path, expected=None):
    path = (ROOT/path).resolve()
    digest = hashlib.file_digest(path.open('rb'), 'sha256').hexdigest()
    assert expected is None or digest == expected, str(path)
    bindings[str(path)] = digest
    return dict(path=str(path), sha256=digest)


def raw(gate, suffix):
    paths = [p for p in gate['artifactHashes'] if p.endswith(suffix)]
    assert len(paths) == 1, suffix
    return read(paths[0])


def main():
    manifest = read(MANIFEST)
    bind(MANIFEST); bind(__file__)
    for p, h in manifest['bindings'].items():
        bind(p, h)
    reports = []
    for actor, name in zip(manifest['actors'], GATES, strict=True):
        original = Path(actor['original']['path'])
        source = original.read_text(encoding='utf8')
        for edit in actor['edits']:
            assert source.count(edit['before']) == edit['count']
            source = source.replace(edit['before'], edit['after'])
        source = re.sub(r'''from (['"])(\.{1,2}/[^'"]+)\1''',
                        lambda m: 'from '+json.dumps((original.parent/m[2]).resolve().as_uri()), source)
        assert source == Path(actor['actor']['path']).read_text(encoding='utf8')
        gate_path = ROOT/'artifacts/engine-functional/R18'/name/'result.json'
        gate = read(gate_path); reports.append(gate)
        bind(gate_path)
        assert gate['status'] == 'PASS' and gate['failures'] == gate['skips'] == gate['changedInputs'] == []
        assert len(gate['cases']) == actor['expectedCases']
        assert all(c['status'] == 'PASS' for c in gate['cases'])
        assert actor['actor']['path'].replace('\\', '/') in (ROOT/gate['command'].removeprefix('node ')).as_posix()
        for field in ['hashes', 'artifactHashes']:
            for p, h in gate[field].items():
                bind(p, h)

    first = reports[0]
    verified = raw(first, '\\verified.json')
    assert [s['tick'] for s in verified['snapshots']] == [1, 3, 5, 7]
    assert len(verified['finals']) == 1
    final = verified['finals'][0]
    assert final['status'] == 'COMPLETE' and final['afterTick'] == 7
    for s in verified['snapshots']:
        c = s['commitObservation']
        assert c['session'] == final['session'] and c['revision'] == final['revision']
        assert c['committedThrough'] == s['tick'] and c['status'] == 'OPEN'
    assert first['cases'][1]['details'] == dict(defaultOff=True, publicSelectionRefused=True)
    assert first['cases'][2]['details'] == dict(invalidSelections=4, retirementPreserved=True)
    registry = raw(first, '\\registry.json')
    assert len(registry['finals']) == 1 and registry['finals'][0]['status'] == 'COMPLETE'
    assert registry['snapshot']['commitObservation']['session'] == registry['finals'][0]['session']
    concurrent = raw(first, '\\concurrent-verified.json')
    assert concurrent['frontier']['committedThrough'] == 0
    assert concurrent['after']['committedThrough'] == 1
    assert concurrent['after']['cutId'] > concurrent['during']['cutId']
    for preset in ['3d', 'mixed']:
        rows = raw(reports[1], '\\'+preset+'.json')
        assert len(rows) == 4
        assert all(r['actors'] == 32 and r['corners'] == 384 and r['missingFontRejected'] and r['publicFontInjectionRejected'] for r in rows)
        row = raw(reports[2], '\\'+preset+'.json')
        assert row['status'] == 'PASS' and row['calls'] == row['completed'] == 4
        assert row['sourcePreserved'] and row['recoveryResults'] == 2
        assert len(row['rejected']) == 19
        assert all(r['status'] == 'rejected' and r['code'] == 'MODEL_IMPORT_PREVIEW_REQUEST' for r in row['rejected'])
        for key, text in [('overload', 'queue is full'), ('duplicate', 'already active'), ('queuedCancel', 'cancelled')]:
            assert text in row[key]['message']
        row = raw(reports[3], preset+'-observations.json')
        assert row['status'] == 'PASS' and row['sourcePreserved'] and row['busyRejected']
        assert len(row['boundaryWitnesses']) == len(row['cancellations']) == len(row['recoveries']) == 2
        assert len({r['pid'] for r in row['boundaryWitnesses']}) == 2
        for witness in row['boundaryWitnesses']:
            bind(witness['path'], witness['sha256']); assert witness['bytes'] > 0
        assert all(c['closedConfirmed'] and c['status'] == 'rejected' and c['code'] == 'MODEL_IMPORT_PREVIEW_CANCELLED' for c in row['cancellations'])
        assert all(r['defaultWorker'] and r['closedConfirmed'] and r['actorCount'] == 32 and r['vertexCount'] == 384 for r in row['recoveries'])

    # Source maps give the exact previous source epoch, not a guessed Git base.
    old_delivery_path = ROOT/'artifacts/engine-functional/r17-ordinary-approval-isolation/desktop-c0uv3zyo/prepared.json'
    delivery = read(old_delivery_path); bind(old_delivery_path)
    target = 'studio/workspace/studio-command-registry.ts'
    previous = None
    for mp in (Path(delivery['applicationRoot'])/'dist/electron').glob('**/*.map'):
        data = read(mp)
        for name, content in zip(data.get('sources', []), data.get('sourcesContent', [])):
            if content and name.replace('\\', '/').endswith('/'+target) and hashlib.sha256(content.encode()).hexdigest() == delivery['sources'][target]:
                bind(mp, delivery['hashes'][str(mp)]); previous = content; break
        if previous is not None:
            break
    assert previous is not None
    current = (ROOT/target).read_text(encoding='utf8'); bind(target)
    out = Path(tempfile.mkdtemp(prefix='verified-', dir=BASE))
    (out/'registry-before.ts').write_bytes(previous.encode())
    diff = ''.join(difflib.unified_diff(previous.replace('\r', '').splitlines(True), current.splitlines(True), fromfile='recorded-registry', tofile='current-registry'))
    (out/'registry.diff').write_text(diff, encoding='utf8')
    bind(out/'registry-before.ts'); bind(out/'registry.diff')
    record = dict(identity=manifest['identity'], status='VERIFIED_CURRENT_REGISTRY_ADMISSION_SCOPE',
                  originalCasesCompleted=[], gateCases=11, gates=[str(ROOT/'artifacts/engine-functional/R18'/n/'result.json') for n in GATES],
                  deltaScope='Trusted optional commit collector and explicit preview font forwarding; current default-off/refusal, full-resource cancellation/read-boundary interruption and recovery executed. Queue delivery delay is not worker interruption; the separate actual-read actor covers that boundary.',
                  bindings=bindings, qualification='NOT_RUN', formalAdmission=False)
    (out/'record.json').write_text(json.dumps(record, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
    print(json.dumps(dict(record=bind(out/'record.json'), gateCases=11)))


if __name__ == '__main__':
    main()
