"""Audit a terminal cold-build matrix; never recollect or replace a cell."""
import copy
import hashlib
import json
import math
from pathlib import Path
import subprocess
import sys
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
KEYS = ['repetition', 'entry', 'preset', 'buildProfile', 'mode']
CELL_AUDITOR = ROOT / 'scripts/engine/audit-r17-cold-build-tail.py'

def read(path): return json.loads(Path(path).read_text(encoding='utf-8'))
def write(path, value): Path(path).write_bytes((json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode())
def sha(path):
    with Path(path).open('rb') as source: return hashlib.file_digest(source, 'sha256').hexdigest()
def key(cell): return tuple(cell[k] for k in KEYS)
def schedule(profile):
    return [(r, e, p, b, m) for r in profile['repetitions'] for e in profile['entries']
            for p in profile['presets'] for b in profile['profiles']
            for m in (['on', 'off'] if r == 2 else ['off', 'on'])]

def check_terminal(matrix, profile):
    assert matrix['identity'] == profile['identity']
    assert matrix['status'] in ['PASS_72_SELECTED_COLD_BUILD_CELLS', 'FUNCTIONAL_COMPLETE_COLD_DEADLINE_EXCEEDED'], 'Matrix is not functionally complete'
    assert not matrix['notRun'] and not matrix['changedInputs']
    assert len(matrix['cells']) == 72 and [key(c) for c in matrix['cells']] == schedule(profile)
    assert all(c['status'] == 'PASS' and c['exitCode'] == 0 for c in matrix['cells'])
    assert len({c['raw'] for c in matrix['cells']}) == len({c['gate'] for c in matrix['cells']}) == 72
    assert matrix['qualification'] == 'NOT_RUN' and matrix['formalAdmission'] is False
    previous_end = None
    for cell in matrix['cells'][1:]:
        assert math.isfinite(cell['startUnix']) and cell['endUnix'] >= cell['startUnix']
        assert isinstance(cell['pid'], int) and cell['pid'] > 0
        if previous_end is not None: assert cell['startUnix'] >= previous_end
        previous_end = cell['endUnix']
        assert cell['command'] == ['node', str(ROOT / 'scripts/engine/measure-r17-cold-build-tail.mjs'),
                                   cell['entry'], cell['preset'], cell['buildProfile'], cell['mode'], str(cell['repetition'])]

def stats(values):
    assert values and all(math.isfinite(v) and v >= 0 for v in values)
    values = sorted(values); n = len(values)
    return {'n': n, 'p50': values[math.ceil(n * .5) - 1], 'p95': values[math.ceil(n * .95) - 1], 'max': values[-1]}

def check_payload(report, reference):
    # Random build IDs, output roots and ZIP metadata intentionally differ.
    # Every executable/content file and the reproducible core must agree.
    assert report['files'] == reference['files'], 'Build payload differs within a fixed entry/preset/profile'
    assert report['reproducibleCoreHash'] == reference['reproducibleCoreHash'], 'Reproducible core differs'

def check_groups(matrix, groups, deadline_count):
    measured = [g for g in groups if g['phase'] == 'measured']
    assert matrix['timingGroups'] == measured
    exceeding = [g for g in measured if g['p95'] > 60000 or g['exceedances']]
    assert matrix['exceedingGroups'] == exceeding and matrix['deadlineExceededAllSamples'] == deadline_count
    expected = 'FUNCTIONAL_COMPLETE_COLD_DEADLINE_EXCEEDED' if exceeding or deadline_count else 'PASS_72_SELECTED_COLD_BUILD_CELLS'
    assert matrix['status'] == expected

def main():
    assert len(sys.argv) in [3, 4], 'matrix.json first-cell-audit.json [existing-audit-directory]'
    matrix_path, first_audit = [Path(p).resolve() for p in sys.argv[1:3]]
    profile_path = ROOT / 'docs/testing/R17-COLD-BUILD-TAIL-v1.json'
    matrix, profile = read(matrix_path), read(profile_path)
    # Refuse a partial matrix before allocating an audit job or launching any child.
    check_terminal(matrix, profile)
    epoch = {str(p): sha(p) for p in [matrix_path, profile_path, CELL_AUDITOR, Path(__file__).resolve(), first_audit]}
    if len(sys.argv) == 4:
        out = Path(sys.argv[3]).resolve(); job = read(out / 'job.json')
        assert out.parent == ROOT / 'artifacts/engine-functional/r17-cold-build-tail'
        assert job['epoch'] == epoch and job['status'] == 'RUNNING'
    else:
        out = Path(tempfile.mkdtemp(prefix='matrix-audit-', dir=ROOT / 'artifacts/engine-functional/r17-cold-build-tail'))
        job = {'identity': 'r17-cold-build-matrix-audit-job/1', 'status': 'RUNNING', 'epoch': epoch, 'audits': []}
        write(out / 'job.json', job)
    bindings = dict(epoch)
    def bind(path, expected=None):
        path = str(Path(path).resolve())
        if path not in bindings: bindings[path] = sha(path)
        if expected is not None: assert bindings[path] == expected, path
        return bindings[path]
    groups, phase_groups, exceedances, all_pids, raw_dirs = [], [], [], set(), set()
    payload_groups = {}
    protected = None; deadline_count = 0; hardware_id = None; previous_close_unix = None
    try:
        for p, h in matrix['bindings'].items(): bind(p, h)
        for index, cell in enumerate(matrix['cells']):
            bind(cell['gate'], cell['gateSha256'])
            if index < len(job['audits']):
                item = job['audits'][index]; audit_path = Path(item['path']); bind(audit_path, item['sha256'])
            elif index == 0:
                audit_path = first_audit
            else:
                stdout, stderr = out / f'{index:02d}.stdout.txt', out / f'{index:02d}.stderr.txt'
                with stdout.open('w', encoding='utf-8') as so, stderr.open('w', encoding='utf-8') as se:
                    done = subprocess.run([sys.executable, '-X', 'utf8', str(CELL_AUDITOR), cell['gate']], cwd=ROOT, stdout=so, stderr=se)
                assert done.returncode == 0, f'Cell audit failed: {stderr}'
                reply = json.loads(stdout.read_text(encoding='utf-8'))
                audit_path = Path(reply['path']); bind(audit_path, reply['sha256'])
            audit = read(audit_path)
            assert audit['status'] == 'PASS_ONE_FIXED_COLD_BUILD_CELL' and audit['gate'] == cell['gate'] and key(audit['cell']) == key(cell)
            assert all(audit[k] == 108 for k in ['processInstances', 'completeReplies', 'preservedArchives', 'expandedArchiveContentsVerified', 'ownedClonesRemoved'])
            assert len(audit['controls']) == 5 and all(c['status'] == 'REJECTED' for c in audit['controls'])
            assert audit['qualification'] == 'NOT_RUN' and audit['formalAdmission'] is False
            for p, h in audit['hashes'].items(): bind(p, h)
            if protected is None: protected = audit['protected']
            assert audit['protected'] == protected
            if index == len(job['audits']):
                job['audits'].append({'cell': {k: cell[k] for k in KEYS}, 'path': str(audit_path), 'sha256': bind(audit_path)})
                write(out / 'job.json', job)
            raw = Path(cell['raw']); assert str(raw) not in raw_dirs; raw_dirs.add(str(raw))
            data, pre = read(raw / 'samples.json'), read(raw / 'preactor.json')
            if hardware_id is None: hardware_id = pre['hardware']['id']
            assert pre['hardware']['id'] == hardware_id
            if index:
                assert pre['actorPid'] == cell['pid']
                for name in ['stdout', 'stderr']: bind(cell[name], cell[name + 'Sha256'])
            assert data['groups'] == audit['groups']
            metadata = {k: cell[k] for k in KEYS}
            groups.extend([{**metadata, **g} for g in audit['groups']])
            cell_misses = 0; durations = {}
            payload_key = (cell['entry'], cell['preset'], cell['buildProfile'])
            for row in data['samples']:
                report = row['reply']['result']['structuredContent']
                if payload_key not in payload_groups:
                    payload_groups[payload_key] = {**{k: cell[k] for k in ['entry', 'preset', 'buildProfile']},
                        'builds': 0, 'files': copy.deepcopy(report['files']), 'reproducibleCoreHash': report['reproducibleCoreHash']}
                check_payload(report, payload_groups[payload_key])
                payload_groups[payload_key]['builds'] += 1
                launch = read(row['wire'] + '-launch.json'); end = row['exit']
                if previous_close_unix is not None: assert launch['launchUnixMs'] >= previous_close_unix
                previous_close_unix = end['closeUnixMs']; all_pids.add(launch['pid'])
                if row['deadlineExceeded']:
                    cell_misses += 1
                    exceedances.append({**metadata, **{k: row[k] for k in ['phase', 'index', 'launchMs', 'requestMs', 'wire']}})
                if cell['mode'] == 'on':
                    occurrences = {}
                    for r in row['cost']['records']:
                        occurrence = occurrences.get(r['phase'], 0); occurrences[r['phase']] = occurrence + 1
                        durations.setdefault((row['phase'], r['phase'], occurrence), []).append(r['durationMs'])
            assert cell['deadlineExceeded'] == cell_misses; deadline_count += cell_misses
            for (sample_phase, phase, occurrence), values in durations.items():
                assert len(values) == (8 if sample_phase == 'warm' else 100)
                phase_groups.append({**metadata, 'samplePhase': sample_phase, 'phase': phase, 'occurrence': occurrence, **stats(values)})
            print(json.dumps({'auditedCells': index + 1, 'totalCells': 72, 'job': str(out / 'job.json')}), flush=True)
        check_groups(matrix, groups, deadline_count)
        pairs = []
        lookup = {tuple(g[k] for k in KEYS) + (g['phase'], g['metric']): g for g in groups}
        for g in groups:
            if g['mode'] != 'off': continue
            on = lookup[(g['repetition'], g['entry'], g['preset'], g['buildProfile'], 'on', g['phase'], g['metric'])]
            pairs.append({**{k: g[k] for k in KEYS if k != 'mode'}, 'phase': g['phase'], 'metric': g['metric'],
                          'offP95Ms': g['p95'], 'onP95Ms': on['p95'], 'p95DeltaMs': on['p95'] - g['p95'],
                          'p95Ratio': on['p95'] / g['p95'] if g['p95'] else None})
        assert len(groups) == 288 and len(pairs) == 144
        assert len(payload_groups) == 12 and all(p['builds'] == 648 for p in payload_groups.values())
        controls = []
        for name in ['partial', 'duplicate-cell', 'nonzero-exit', 'missing-cell', 'changed-input', 'status-hides-deadline']:
            changed = copy.deepcopy(matrix)
            if name == 'partial': changed['status'] = 'RUNNING'
            if name == 'duplicate-cell': changed['cells'][1] = changed['cells'][0]
            if name == 'nonzero-exit': changed['cells'][1]['exitCode'] = 1
            if name == 'missing-cell': changed['cells'].pop()
            if name == 'changed-input': changed['changedInputs'] = ['synthetic-tamper-control']
            if name == 'status-hides-deadline': changed['deadlineExceededAllSamples'] += 1
            try:
                check_terminal(changed, profile); check_groups(changed, groups, deadline_count)
            except AssertionError: controls.append({'id': name, 'status': 'REJECTED'})
            else: raise AssertionError(name)
        reference = next(iter(payload_groups.values()))
        for name in ['payload-hash-mismatch', 'missing-payload-file', 'core-hash-mismatch']:
            changed = copy.deepcopy(reference)
            if name == 'payload-hash-mismatch': changed['files'][next(iter(changed['files']))] = 'synthetic-corruption'
            if name == 'missing-payload-file': changed['files'].pop(next(iter(changed['files'])))
            if name == 'core-hash-mismatch': changed['reproducibleCoreHash'] = 'synthetic-corruption'
            try: check_payload(changed, reference)
            except AssertionError: controls.append({'id': name, 'status': 'REJECTED'})
            else: raise AssertionError(name)
        for p, h in epoch.items(): assert sha(p) == h, p
        for p, h in matrix['bindings'].items(): assert sha(p) == h, p
        for p, h in protected.items(): assert sha(ROOT / p) == h, p
        record = {'identity': 'r17-cold-build-matrix-audit/1',
                  'status': 'PASS_SELECTED_COLD_BUILD_MATRIX' if not deadline_count else 'AUDITED_COLD_BUILD_DEADLINE_EXCEEDANCES',
                  'matrix': str(matrix_path), 'cells': 72, 'builds': 7776, 'warmBuilds': 576, 'measuredBuilds': 7200,
                  'distinctPids': len(all_pids), 'pidReuseCount': 7776 - len(all_pids), 'hardwareId': hardware_id,
                  'cellAudits': job['audits'], 'groups': groups, 'descriptivePairs': pairs, 'phaseGroups': phase_groups,
                  'payloadEquivalenceGroups': list(payload_groups.values()),
                  'deadlineExceededAllSamples': deadline_count, 'exceedances': exceedances,
                  'negativeControls': controls, 'hashes': bindings, 'protected': protected,
                  'qualification': 'NOT_RUN', 'formalAdmission': False,
                  'limits': 'Selected fresh-process MCP cold-build timing and archive validity only. OS caches remain warm. Per-cell and per-occurrence nearest ranks; inclusive phase percentiles must not be added. On/off differences include environment and evidence-persistence effects, not pure overhead or equivalence. Spawn/close instances permit PID reuse; no OS birth claim. No GUI, bounded memory, module/queue, R16 dependency or whole-round qualification.'}
        write(out / 'record.json', record)
        job['status'] = 'COMPLETE'; job['recordSha256'] = sha(out / 'record.json'); write(out / 'job.json', job)
        print(json.dumps({'record': str(out / 'record.json'), 'sha256': job['recordSha256'], 'status': record['status']}), flush=True)
    except BaseException:
        write(out / 'failure.json', {'status': 'AUDIT_FAILED', 'completedCellAudits': len(job['audits']), 'error': traceback.format_exc(), 'qualification': 'NOT_RUN'})
        raise

if __name__ == '__main__': main()
