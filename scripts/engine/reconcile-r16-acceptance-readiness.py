"""Inspect selected receipt bindings and explicit diagnostics; never accept cases."""
import hashlib
import json
from pathlib import Path
import re
import tempfile


def resolve_pointer(document, pointer):
    """Resolve an RFC 6901 pointer, including explicitly selected array entries."""
    if not isinstance(pointer, str) or not pointer.startswith('/'):
        raise ValueError(f'Invalid evidence pointer: {pointer!r}')
    value = document
    for part in pointer[1:].split('/'):
        if re.search(r'~(?![01])', part):
            raise ValueError(f'Invalid pointer escape: {pointer}')
        key = part.replace('~1', '/').replace('~0', '~')
        if isinstance(value, list):
            if not re.fullmatch(r'0|[1-9][0-9]*', key):
                raise ValueError(f'Invalid array index: {pointer}')
            value = value[int(key)]
        else:
            value = value[key]
    return value


class EvidenceInspector:
    def __init__(self, root, status):
        self.root = Path(root)
        self.status = status
        self.cache = {}
        self.receipts = {}

    def path(self, path):
        return (self.root / path).resolve()

    def sha(self, path):
        path = self.path(path)
        if path not in self.cache:
            self.cache[path] = hashlib.sha256(path.read_bytes()).hexdigest() if path.is_file() else None
        return self.cache[path]

    def inspect(self, pointer):
        value = resolve_pointer(self.status, pointer)
        if not isinstance(value, str) or not value.endswith('result.json'):
            raise ValueError(f'Receipt pointer must select a result.json path: {pointer}')
        if value not in self.receipts:
            data = json.loads(self.path(value).read_text(encoding='utf8'))
            bindings = []
            for name in ['hashes', 'artifactHashes']:
                entries = data.get(name, {})
                if not isinstance(entries, dict):
                    raise ValueError(f'Invalid binding map: {value}: {name}')
                for path, recorded in entries.items():
                    if not isinstance(recorded, str) or not re.fullmatch(r'[0-9a-f]{64}', recorded):
                        raise ValueError(f'Invalid digest: {value}: {name}: {path}')
                    bindings.append(dict(map=name, path=path, recorded=recorded, current=self.sha(path)))
            # Keep both maps: overlapping entries must not hide conflicting hashes.
            changed = [entry for entry in bindings if entry['current'] != entry['recorded']]
            self.receipts[value] = dict(
                path=value, sha256=self.sha(value), recordedStatus=data.get('status'),
                recordedCases=[{'id': c.get('id'), 'status': c.get('status')} for c in data.get('cases', [])],
                declaredSkips=data.get('skips'), recordedChangedInputs=data.get('changedInputs'),
                checkedBindings=len(bindings), currentlyChangedBindings=changed,
                currentCompleteBinding='HISTORICAL_OR_CHANGED' if changed else ('MATCH' if bindings else 'NO_STANDARD_BINDING_MAP'),
                interpretation='Binding integrity only; no formal case coverage or qualification inferred.')
        return {'pointer': pointer, 'receipt': value}

    def diagnostic(self, entry):
        """Diagnostics are explicit and never enter the receipt/pass counts."""
        if set(entry) != {'pointer', 'kind'}:
            raise ValueError(f'Invalid diagnostic declaration: {entry}')
        pointer, kind = entry['pointer'], entry['kind']
        value = resolve_pointer(self.status, pointer)
        if kind == 'json-file':
            if not isinstance(value, str) or not value.endswith('.json') or value.endswith('result.json'):
                raise ValueError(f'Diagnostic must select a non-receipt JSON file: {pointer}')
            json.loads(self.path(value).read_text(encoding='utf8'))
            return dict(pointer=pointer, kind=kind, path=value, sha256=self.sha(value),
                        interpretation='Referenced diagnostic only; no receipt binding or acceptance inferred.')
        if kind == 'inline':
            if not isinstance(value, (dict, list)):
                raise ValueError(f'Inline diagnostic must be structured: {pointer}')
            return dict(pointer=pointer, kind=kind, value=value,
                        interpretation='Status-source snapshot only; not independently verified measurement.')
        raise ValueError(f'Unknown diagnostic kind: {kind}')


def reconcile(root=Path('.')):
    root = Path(root)
    config_path = Path('docs/testing/R16-REMAINING-ACCEPTANCE.json')
    config = json.loads((root / config_path).read_text(encoding='utf8'))
    plan_path, status_path = map(Path, [config['plan'], config['statusSource']])
    plan = json.loads((root / plan_path).read_text(encoding='utf8'))
    status = json.loads((root / status_path).read_text(encoding='utf8'))
    round16 = next(r for r in plan['rounds'] if r['code'] == 'R16')
    formal = {c['id']: c for t in round16['tasks'] if t['id'] in ['P85-01', 'P85-02', 'P86-01', 'P86-02'] for c in t['cases']}
    assert len(formal) == len(config['cases']) == 16
    assert set(formal) == {c['id'] for c in config['cases']}
    assert plan['accepted'] == 32 and round16['accepted'] == status['accepted'] == 2
    assert status['qualification'] == 'NOT_RUN'
    assert all(c['status'] == 'NOT_RUN' for c in formal.values())
    inspector = EvidenceInspector(root, status)
    rows = [dict(**formal[item['id']], supporting=[inspector.inspect(p) for p in item['evidencePointers']],
                 diagnostics=[inspector.diagnostic(d) for d in item.get('diagnosticPointers', [])],
                 remaining=item['gaps']) for item in config['cases']]
    base = root / 'artifacts/engine-functional/r16-acceptance-readiness'
    base.mkdir(parents=True, exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
    result = dict(identity=config['identity'], status='READINESS_ONLY_NOT_ACCEPTANCE', qualification='NOT_RUN',
                  formalProgress=32, roundAccepted=2, caseCount=len(rows), cases=rows,
                  evidence=list(inspector.receipts.values()),
                  hashes={str(p): inspector.sha(p) for p in [Path(__file__).resolve(), config_path, plan_path, status_path]})
    (out / 'result.json').write_text(json.dumps(result, indent=2, ensure_ascii=False), encoding='utf8')
    print(json.dumps({'result': str(out / 'result.json'), 'cases': len(rows), 'selectedReceipts': len(inspector.receipts),
                      'diagnostics': sum(len(row['diagnostics']) for row in rows),
                      'completeBindingsMatch': sum(r['currentCompleteBinding'] == 'MATCH' for r in inspector.receipts.values()),
                      'changed': sum(r['currentCompleteBinding'] == 'HISTORICAL_OR_CHANGED' for r in inspector.receipts.values())}))
    return result


if __name__ == '__main__':
    reconcile()
