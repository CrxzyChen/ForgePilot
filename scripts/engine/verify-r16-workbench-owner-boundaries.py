"""Reuse recorded ordinary mixed-workload boundaries; never infer RSS qualification."""
import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-workbench-audio-residency'
PREPARED = BASE / 'prepared-zcUE74'
RECEIPT = BASE / 'verified-58xc6262/record.json'
RECEIPT_SHA = '87a97bce6b3125325441fbaab1c45c4bbbac7145d99643ce41b149befca25137'
FONT = 'NativeUiPinned_b8d7a285f42eaba2878dc9555a25b8fea229635824a002afd834f5ffc2baecb1'


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def require(value, code):
    if not value:
        raise ValueError(code)


spec = importlib.util.spec_from_file_location('owners', ROOT / 'scripts/engine/review-r16-memory-owners.py')
owners = importlib.util.module_from_spec(spec)
spec.loader.exec_module(owners)


def inspect(rows):
    # Reuse original strict PID+birth, raw counter and same-DPI trend validation.
    reviewed = owners.review_cycles(rows)
    root = (reviewed['parent']['pid'], reviewed['parent']['birth'])
    persistent = None
    retired = set()
    retirements = []
    verified_exclusions = []
    for cycle, row in enumerate(rows):
        before, after = row['beforeCloseTree'], row['afterCloseTree']
        require(before['status'] == 'MEASURED' and not before['uncertainAncestry'], 'UNVERIFIED_BEFORE_TREE')
        require((before['rootPid'], before['rootBirth']) == root, 'BEFORE_ROOT_IDENTITY')
        ids = [owners.owner(p) for p in before['processes']]
        require(len(set(ids)) == len(ids) and len({p[0] for p in ids}) == len(ids) and
                root in ids, 'DUPLICATE_BEFORE_OWNER')
        excluded = set()
        for rejected in before['rejectedAncestry']:
            parent = [p for p in before['processes'] if p['pid'] == rejected['parent']]
            birth = rejected['snapshotBirth']
            require(rejected['reason'] == 'PARENT_PID_REUSED' and len(parent) == 1 and
                    isinstance(birth, str) and birth.isascii() and birth.isdigit() and
                    str(int(birth)) == birth and owners.FILETIME_EPOCH <= int(birth) < int(root[1]) and
                    int(birth) < int(parent[0]['birthFileTime100ns']) and
                    rejected['parentSnapshotBirth'] == parent[0]['birthFileTime100ns'] and
                    type(rejected['pid']) is int and rejected['pid'] > 0 and
                    rejected['pid'] not in {p[0] for p in ids} and rejected['pid'] not in excluded,
                    'INVALID_FOREIGN_PID_EXCLUSION')
            excluded.add(rejected['pid'])
            verified_exclusions.append({'cycle': cycle, **rejected})
        for metric in ('rssBytes', 'privateBytes'):
            require(owners.counter(before[metric]) and
                    all(owners.counter(p[metric]) for p in before['processes']) and
                    sum(p[metric] for p in before['processes']) == before[metric], 'BEFORE_COUNTERS')
        require(set(ids).isdisjoint(retired), 'REAPPEARED_RETIRED_OWNER')
        live = {owners.owner(p) for p in before['processes'] if p['name'] == 'electron.exe'}
        closed = {owners.owner(p) for p in after['processes']}
        require(len(live) == 6 and root in live and closed == live and
                all(p['name'] == 'electron.exe' for p in after['processes']), 'LIVE_SESSION_AFTER_CLOSE')
        if persistent is None:
            persistent = live
        require(live == persistent, 'PERSISTENT_OWNER_REPLACED')
        native = [p for p in before['processes'] if p['name'] != 'electron.exe']
        require(sorted(p['name'] for p in native) ==
                ['conhost.exe', 'conhost.exe', 'game-runtime.exe', 'ui-runtime-v2.exe'], 'NATIVE_OWNER_COVERAGE')
        hosts = [p for p in native if p['name'] != 'conhost.exe']
        require(all(p['parent'] == root[0] for p in hosts), 'NATIVE_OWNER_PARENT')
        consoles = [p for p in native if p['name'] == 'conhost.exe']
        require(sorted(p['parent'] for p in consoles) == sorted(p['pid'] for p in hosts), 'CONSOLE_OWNER_PARENT')
        retired.update(owners.owner(p) for p in native)
        require(type(row['closeMs']) in (int, float) and 0 <= row['closeMs'] <= 2000, 'CLOSE_DEADLINE')
        require(row['retiredObserver'] == {'width': 0, 'height': 0} and
                all(type(v) is int for v in row['retiredObserver'].values()), 'RETAINED_OBSERVER_CANVAS')
        live_fonts = [f for f in row['liveFonts'] if f['family'].startswith('NativeUiPinned_')]
        require(live_fonts == [{'family': FONT, 'status': 'loaded'}], 'MISSING_LIVE_FONT')
        require(all(not f['family'].startswith('NativeUiPinned_') for f in row['closedFonts']), 'RETAINED_REGISTERED_FONT')
        retirements.append({'cycle': cycle, 'nativeOwners': [
            {'pid': p['pid'], 'birth': p['birthFileTime100ns'], 'name': p['name']} for p in native]})
    return {'cycles': 39, 'persistentProcessIdentities': len(persistent),
            'retiredSessionProcessIdentities': len(retired), 'runtimeSessions': 39,
            'uiSessions': 39, 'consoleChildren': 78, 'unregisteredFontBoundaries': 39,
            'zeroObserverCanvasBoundaries': 39, 'closeMaxMs': max(r['closeMs'] for r in rows),
            'verifiedForeignPidExclusions': verified_exclusions,
            'retirements': retirements}, reviewed


def main():
    require(sha(RECEIPT) == RECEIPT_SHA, 'CHANGED_AUDIO_RECEIPT')
    receipt = read(RECEIPT)
    require(receipt['qualification'] == 'NOT_RUN' and receipt['formalAdmission'] is False, 'SCOPE')
    raw = PREPARED / 'studio/cycles.json'
    bindings = {str(RECEIPT): RECEIPT_SHA, str(Path(__file__).resolve()): sha(__file__),
                str(Path(owners.__file__).resolve()): sha(owners.__file__)}
    # Exact raw material and collection/launch records must belong to the verified run.
    for path in [raw, PREPARED / 'result.json', PREPARED / 'prepared.json',
                 PREPARED / 'studio/resource-audit.json']:
        expected = receipt['bindings'].get(str(path))
        require(expected is not None and sha(path) == expected, 'UNBOUND_OR_CHANGED_INPUT:' + str(path))
        bindings[str(path)] = expected
    collection = read(PREPARED / 'result.json')
    require(collection['window']['launch']['terminalExitCode'] == 0 and
            collection['changedInputs'] == [] and collection['failure'] is None, 'FAILED_COLLECTION')
    rows = read(raw)
    summary, review = inspect(rows)
    require(review['parent'] == {k: collection['window']['launch'][k] for k in ['pid', 'birth']}, 'LAUNCH_IDENTITY')
    controls = []
    def retain_process(candidate):
        row = candidate[9]
        process = copy.deepcopy(next(p for p in row['beforeCloseTree']['processes'] if p['name'] == 'ui-runtime-v2.exe'))
        tree = row['afterCloseTree']
        tree['processes'].append(process)
        for metric in ['rssBytes', 'privateBytes']:
            tree[metric] += process[metric]

    def reappear_process(candidate):
        tree = candidate[9]['beforeCloseTree']
        before = next(p for p in candidate[8]['beforeCloseTree']['processes'] if p['name'] == 'ui-runtime-v2.exe')
        target = next(p for p in tree['processes'] if p['name'] == 'ui-runtime-v2.exe')
        for metric in ['rssBytes', 'privateBytes']:
            tree[metric] += before[metric] - target[metric]
        target.clear()
        target.update(before)

    mutations = [
        ('missing-cycle', lambda a: a.pop(), 'All original 39 cycles'),
        ('missing-native-session', lambda a: a[9]['beforeCloseTree']['processes'].__delitem__(4), 'BEFORE_COUNTERS'),
        ('retained-font', lambda a: a[9]['closedFonts'].append({'family': FONT, 'status': 'loaded'}), 'RETAINED_REGISTERED_FONT'),
        ('missing-font-positive-control', lambda a: a[9].__setitem__('liveFonts', []), 'MISSING_LIVE_FONT'),
        ('retained-canvas', lambda a: a[9]['retiredObserver'].__setitem__('width', 1), 'RETAINED_OBSERVER_CANVAS'),
        ('boolean-canvas-zero', lambda a: a[9]['retiredObserver'].__setitem__('width', False), 'RETAINED_OBSERVER_CANVAS'),
        ('late-close', lambda a: a[9].__setitem__('closeMs', 2001), 'CLOSE_DEADLINE'),
        ('uncertain-before-ancestry', lambda a: a[9]['beforeCloseTree']['uncertainAncestry'].append({'pid': 1}), 'UNVERIFIED_BEFORE_TREE'),
        ('wrong-before-birth', lambda a: a[9]['beforeCloseTree'].__setitem__('rootBirth', '1'), 'BEFORE_ROOT_IDENTITY'),
        ('closed-session-renamed', lambda a: a[9]['afterCloseTree']['processes'][1].__setitem__('name', 'ui-runtime-v2.exe'), 'LIVE_SESSION_AFTER_CLOSE'),
        ('foreign-exclusion-child-newer', lambda a: a[16]['beforeCloseTree']['rejectedAncestry'][0].__setitem__('snapshotBirth', a[16]['beforeCloseTree']['rootBirth']), 'INVALID_FOREIGN_PID_EXCLUSION'),
        ('foreign-exclusion-wrong-parent', lambda a: a[16]['beforeCloseTree']['rejectedAncestry'][0].__setitem__('parentSnapshotBirth', '1'), 'INVALID_FOREIGN_PID_EXCLUSION'),
        ('foreign-exclusion-unknown-reason', lambda a: a[16]['beforeCloseTree']['rejectedAncestry'][0].__setitem__('reason', 'IGNORED'), 'INVALID_FOREIGN_PID_EXCLUSION'),
        ('actual-retained-session-with-correct-sums', retain_process, 'LIVE_SESSION_AFTER_CLOSE'),
        ('reappeared-retired-session-with-correct-sums', reappear_process, 'REAPPEARED_RETIRED_OWNER'),
        ('duplicate-before-owner', lambda a: a[9]['beforeCloseTree']['processes'].append(copy.deepcopy(a[9]['beforeCloseTree']['processes'][0])), 'DUPLICATE_BEFORE_OWNER'),
    ]
    for name, mutate, code in mutations:
        candidate = copy.deepcopy(rows)
        mutate(candidate)
        try:
            inspect(candidate)
        except ValueError as error:
            require(code in str(error), 'WRONG_CONTROL_FAILURE:' + name + ':' + str(error))
            controls.append({'id': name, 'status': 'REJECTED', 'reason': str(error)})
        else:
            raise ValueError('ACCEPTED_CORRUPTION:' + name)
    folder = ROOT / 'artifacts/engine-functional/r16-workbench-owner-boundaries'
    folder.mkdir(exist_ok=True)
    for name in ['attempt-1.json', 'verifier-attempt-1.py']:
        bindings[str(folder / name)] = sha(folder / name)
    historical = ROOT / 'artifacts/engine-functional/r16-workbench-ui-retention/prepared-dyk1zY/prepared.json'
    historical_receipt = ROOT / 'artifacts/engine-functional/r16-workbench-ui-retention/record-3cqntlr0/record.json'
    require(sha(historical_receipt) == 'b8e5074e8193f617c1516349e83159ad368e32495617194c44b3eb69dbee5ff8', 'CHANGED_UI_RECEIPT')
    require(read(historical_receipt)['bindings'][str(historical)] == sha(historical), 'CHANGED_UI_PREPARATION')
    bindings[str(historical)] = sha(historical)
    bindings[str(historical_receipt)] = sha(historical_receipt)
    prior = {str((ROOT / p).resolve()): digest for p, digest in read(historical)['sources'].items()}
    source_review = []
    paths = ['studio/electron/renderer/' + name for name in
             ['native-ui-view-v2.ts', 'native-ui-resources-v2.ts', 'native-ui-surface-v2.ts',
              'native-ui-glyph-cache-v2.ts', 'native-ui-input.ts', 'native-ui-viewport.ts',
              'Workbench.tsx', 'runtime-publication-port.ts']]
    paths += ['studio/presentation/native-ui-publication-v2.ts',
              'studio/workspace/runtime-publication-subscription.ts']
    for name in paths:
        path = str((ROOT / name).resolve())
        current = sha(path)
        require(current == receipt['bindings'].get(path), 'CURRENT_SOURCE_CHANGED:' + name)
        require(path in prior, 'MISSING_HISTORICAL_SOURCE:' + name)
        bindings[path] = current
        source_review.append({'path': path, 'historicalUiSha256': prior[path],
                             'currentMixedSha256': current,
                             'comparison': 'EXACT_SOURCE_REUSE' if prior[path] == current else 'CHANGED_REQUIRES_AFFECTED_EVIDENCE'})
    out = Path(tempfile.mkdtemp(prefix='verified-', dir=folder))
    record = {'identity': 'r16-workbench-owner-boundaries/1',
              'status': 'PASS_SCOPED_RECORDED_OWNER_BOUNDARIES', 'summary': summary,
              'controls': controls, 'failures': [], 'skips': [], 'bindings': bindings,
              'uiOwnerSourceApplicability': source_review,
              'uiEvidenceInterpretation': 'Exact unchanged modules support reuse of their historical unit behavior only. Changed View/Workbench/transport prevents promoting historical UI-only weak-owner observations to current mixed-workload or memory qualification.',
              'qualification': 'NOT_RUN', 'formalAdmission': False,
              'scope': 'Same recorded ordinary mixed39cycle parent: native session process absence, font registration and observer canvas at close boundaries. No new execution.',
              'remaining': ['UI bitmap/glyph/storage owner counters in current mixed Workbench',
                            'Host clock lifetime is not represented in these before-close process snapshots',
                            'Native allocator/driver capacity is not proven by process or font registration counters',
                            'Independent bounded-memory trend, whole-run peaks, observer equivalence and repetitions'],
              'interpretation': 'The six persistent process identities are allowed host owners, not leaked sessions. '
                                'Font unregistration does not evict the deliberately retained single immutable font face. '
                                'These endpoint samples cannot establish all-time resource peaks or bounded RSS.'}
    (out / 'record.json').write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'path': str(out / 'record.json'), 'sha256': sha(out / 'record.json'),
                      'summary': {k: v for k, v in summary.items() if k not in ['retirements', 'verifiedForeignPidExclusions']},
                      'verifiedForeignPidExclusions': len(summary['verifiedForeignPidExclusions']),
                      'controls': len(controls)}, ensure_ascii=False))


if __name__ == '__main__':
    main()
