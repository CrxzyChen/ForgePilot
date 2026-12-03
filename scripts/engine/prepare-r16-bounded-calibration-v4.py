"""Prepare six fresh V4 parents, reusing unchanged application bytes without rebuilding."""
import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
from r16_calibration_v4_controller import controller_source

ROOT = Path(__file__).resolve().parents[2]
def read(path): return json.loads(Path(path).read_text(encoding='utf-8-sig'))
def sha(path):
    with Path(path).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()
def write(path, value): Path(path).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')

def main():
    old_path = ROOT / 'artifacts/engine-functional/r16-bounded-calibration-observer/prepared-Fi5u2e/prepared.json'
    prior = read(old_path)
    failed_path = old_path.parent / 'result.json'
    failed = read(failed_path)
    assert failed['status'] == 'FAIL' and not failed['changedInputs'] and len(failed['notRunArms']) == 4
    checks_path = ROOT / 'artifacts/engine-functional/r16-timeline-writer/checks-maizcl3y/result.json'
    checks = read(checks_path)
    assert checks['status'] == 'PASS' and len(checks['cases']) == 8 and not checks['failures'] and not checks['skips']
    hashes = {}
    def bind(path, expected=None):
        path = Path(path).resolve(); digest = sha(path)
        assert expected is None or digest == expected, str(path)
        hashes[str(path)] = digest
    for document in [prior, checks]:
        for field in ['hashes', 'artifactHashes']:
            for path, digest in document.get(field, {}).items(): bind(path, digest)
    for path in [old_path, failed_path, checks_path]: bind(path)
    out = Path(tempfile.mkdtemp(prefix='prepared-v4-', dir=old_path.parent.parent))
    for name in ['prepare-r16-bounded-calibration-v4.py', 'run-r16-bounded-calibration-v4.py',
                 'r16_calibration_v4_controller.py', 'audit-r16-bounded-calibration-v4.py',
                 'audit-r16-bounded-calibration.py', 'run-r16-bounded-calibration.py']:
        bind(ROOT / 'scripts/engine' / name)
    spec = importlib.util.spec_from_file_location('original_v3_owner', ROOT / 'scripts/engine/run-r16-memory-observer-pair.py')
    owner = importlib.util.module_from_spec(spec); spec.loader.exec_module(owner)
    source, edits = controller_source(owner)
    (out / 'active-controller-v4.py').write_text(source, encoding='utf-8'); bind(out / 'active-controller-v4.py')
    write(out / 'controller-method.json', {'source': str(Path(owner.__file__)), 'sourceHash': sha(owner.__file__),
        'candidate': str(out / 'active-controller-v4.py'), 'candidateHash': sha(out / 'active-controller-v4.py'), 'edits': edits})
    bind(out / 'controller-method.json')
    windows = []
    for row in prior['windows']:
        old_dir = Path(row['directory']); directory = out / old_dir.name
        directory.mkdir()
        project = directory / 'project'; project.mkdir()
        prefix = str(old_dir / 'project') + '\\'
        fixture = [(Path(p), h) for p, h in prior['hashes'].items() if p.startswith(prefix)]
        assert len(fixture) == 77
        for path, digest in fixture:
            bind(path, digest)
            target = project / path.relative_to(old_dir / 'project')
            target.parent.mkdir(parents=True, exist_ok=True); shutil.copyfile(path, target); bind(target)
        method = copy.deepcopy(read(old_dir / 'method.json'))
        replacements = [(str(old_dir), str(directory)), (str(old_dir / 'project'), str(project)),
            (str(old_path.parent / f"schedule-{row['repetition']}.json"), str(out / f"schedule-{row['repetition']}.json"))]
        for edit in method['edits']:
            for before, after in replacements:
                edit['after'] = edit['after'].replace(json.dumps(before), json.dumps(after))
            edit['after'] = edit['after'].replace('Parent starts v3 observer', 'Parent starts v4 observer').replace('Parent keeps v3 observer', 'Parent keeps v4 observer')
        code = Path(method['source']).read_text(encoding='utf-8-sig')
        assert sha(method['source']) == method['sourceHash']
        for edit in method['edits']:
            assert code.count(edit['before']) == 1; code = code.replace(edit['before'], edit['after'])
        labels = method['repetitionLabelReplacement']
        assert code.count('repetition:2') == labels['count']
        code = code.replace('repetition:2', 'repetition:' + str(labels['to']))
        entry = directory / 'probe.mjs'; entry.write_text(code, encoding='utf-8'); bind(entry)
        syntax = subprocess.run([prior['node'], '--check', str(entry)], capture_output=True, creationflags=subprocess.CREATE_NO_WINDOW)
        assert syntax.returncode == 0, syntax.stderr
        method.update(candidate=str(entry), candidateHash=sha(entry), observerIdentity='r16-owned-memory-timeline/4')
        write(directory / 'method.json', method); bind(directory / 'method.json')
        windows.append({**row, 'directory': str(directory), 'entry': str(entry)})
    plan = {**read(prior['plan']), 'status': 'FROZEN_BEFORE_V4_COLLECTION',
        'observer': 'V4 same100ms native sampling with bounded FIFO disk publication; all rows sealed before admission.',
        'rationale': 'Preserve failed V3 idle24missing slots. Controlled blocked-flush baseline and8candidate checks justify changing logging ownership. Unique cause of the historical OS gaps remains unproven; no favorable rerun selection.',
        'previousFailedMatrix': str(failed_path), 'writerControls': str(checks_path),
        'applicationReuse': {'root': prior['applicationRoot'], 'scope': 'All original application/source/binary bindings reverified; no product delta or rebuild.'},
        'numericTolerance': None, 'qualification': 'NOT_RUN', 'formalAdmission': False}
    write(out / 'plan.json', plan); bind(out / 'plan.json')
    for p, h in hashes.items(): assert sha(p) == h, p
    prepared = {**prior, 'observerIdentity': 'r16-owned-memory-timeline/4', 'windows': windows,
        'hashes': hashes, 'plan': str(out / 'plan.json')}
    write(out / 'prepared.json', prepared)
    print(json.dumps({'prepared': str(out / 'prepared.json'), 'windows': len(windows), 'applicationRebuilt': False}))

if __name__ == '__main__': main()
