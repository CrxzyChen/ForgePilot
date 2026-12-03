"""Check the archive oracle using retained real builds and explicit corrupt fixtures."""
import copy
import hashlib
import json
import tempfile
import warnings
import zipfile
from pathlib import Path
from r17_gui_build_package_oracle import file_sha, verify_archive, verify_package

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r17-workbench-authoring-cost'
out = Path(tempfile.mkdtemp(prefix='gui-build-package-checked-', dir=BASE))


def ref(p):
    p = Path(p).resolve()
    return {'path': str(p), 'sha256': file_sha(p)}


path = ROOT / 'artifacts/engine-functional/r17-workbench-authoring-journey/run-PAIrrg/observations.json'
rows = json.loads(path.read_text(encoding='utf8'))
real = []
for row in rows:
    assert row['status'] == 'PASS'
    result = verify_package(row['build'], row['root'], 'development')
    real.append({'preset': row['id'], 'report': row['build'], 'result': result})
assert [r['preset'] for r in real] == ['2d', '3d', 'mixed']

# Deliberately small non-executable data fixtures test malformed ZIP handling.
# They are never labelled native packages or evidence of real Release behavior.
controls = []
payload = {'run.exe': b'not an executable', 'data.bin': b'fixed archive bytes'}
expected = {p: {'sha256': hashlib.sha256(b).hexdigest(), 'bytes': len(b)} for p, b in payload.items()}


def archive(name, members):
    p = out / (name + '.zip')
    with warnings.catch_warnings():
        warnings.simplefilter('ignore', UserWarning)
        with zipfile.ZipFile(p, 'w', zipfile.ZIP_STORED) as z:
            for key, value in members:
                z.writestr(key, value)
    return p


valid = [('fixture/' + p, b) for p, b in payload.items()]
ok = archive('valid-fixture', valid)
assert verify_archive(ok, 'fixture', expected) == {'archiveFiles': 2, 'expandedBytes': sum(map(len, payload.values()))}
symlink = zipfile.ZipInfo('fixture/run.exe')
symlink.create_system = 3
symlink.external_attr = 0o120777 << 16
for name, members in [
    ('duplicate-name', valid + [valid[0]]),
    ('missing-file', valid[:1]),
    ('extra-file', valid + [('fixture/extra.bin', b'extra')]),
    ('wrong-content-same-size', [('fixture/run.exe', b'x' * len(payload['run.exe'])), valid[1]]),
    ('wrong-length', [('fixture/run.exe', payload['run.exe'] + b'x'), valid[1]]),
    ('path-traversal', valid + [('fixture/../escape.bin', b'escape')]),
    ('unexpected-directory', valid + [('fixture/unexpected/', b'')]),
    ('symlink', [(symlink, payload['run.exe']), valid[1]]),
]:
    target = archive(name, members)
    try:
        verify_archive(target, 'fixture', expected)
    except AssertionError:
        controls.append({'name': name, 'archive': ref(target)})
    else:
        raise AssertionError('Accepted corrupt archive: ' + name)

for name, mutate in [
    ('wrong-build-profile', lambda r: r.update(profile='release')),
    ('wrong-target', lambda r: r.update(target='other')),
    ('escaped-output-root', lambda r: r.update(outputDirectory=str(out))),
    ('wrong-build-identity', lambda r: r.update(buildId='invalid')),
    ('different-persisted-report', lambda r: r.update(gameVersion='99.99.99')),
]:
    report = copy.deepcopy(rows[0]['build'])
    mutate(report)
    try:
        verify_package(report, rows[0]['root'], 'development')
    except AssertionError:
        controls.append({'name': name, 'method': 'Altered in-memory report, retained product files untouched'})
    else:
        raise AssertionError('Accepted invalid report: ' + name)
assert len(controls) == 13
report = {'status': 'SCOPED_GUI_BUILD_PACKAGE_ORACLE_CHECKED', 'sources': [ref(__file__), ref(ROOT / 'scripts/engine/r17_gui_build_package_oracle.py')], 'realEvidence': ref(path), 'realDevelopmentPackages': real, 'rejectedControls': controls, 'scope': 'Three retained real Development packages checked byte-for-byte, including every expanded ZIP member. Small synthetic ZIP negatives and in-memory report mutations test rejection. No new GUI build, actual Release package, timing, capacity, standalone execution or full-case qualification.', 'runtimePilot': 'NOT_RUN', 'qualification': 'NOT_RUN', 'formalAdmission': False}
(out / 'result.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
print(json.dumps({'result': ref(out / 'result.json'), 'realDevelopmentPackages': len(real), 'rejectedControls': len(controls)}))
