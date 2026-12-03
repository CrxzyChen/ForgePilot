"""One current ordinary mixed UI ownership run, with offline verification mode."""
import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import sys
import tempfile
import traceback
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(path, value):
    Path(path).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def require(value, code):
    if not value:
        raise ValueError(code)


def work(w, closed):
    require(w['closed'] is closed, 'VIEW_CLOSE_STATE')
    s, r, v = w['surface'], w['resources'], w['viewport']
    g, f = s['glyphs'], r['sharedFont']
    fields = [(s, ['nodes', 'spareNodes']), (g, ['entries', 'bytes', 'leases', 'metricContexts', 'metricPairs', 'measurementPixels']),
              (r, ['images', 'decodedBytes']), (f, ['entries', 'registeredOwners', 'pendingLoads', 'realizations']),
              (w['input'], ['pending']), (v, ['active', 'pending'])]
    for obj, keys in fields:
        require(all(k in obj and type(obj[k]) is int and obj[k] >= 0 for k in keys), 'MISSING_OR_INVALID_COUNTER')
    require(f['entries'] == f['realizations'] == 1 and f['pendingLoads'] == 0, 'FONT_CACHE_IDENTITY')
    if closed:
        require(w['sequence'] is None and r['closed'] is True and r['ready'] is False and
                r['fontRegistered'] is False and v['closed'] is True, 'INCOMPLETE_UI_CLOSE')
        for obj, keys in fields:
            for key in keys:
                if obj is f and key in ['entries', 'realizations']:
                    continue
                require(obj[key] == 0, 'RETAINED_UI_COUNTER:' + key)
    else:
        require(s['nodes'] == 24 and r['images'] == 1 and r['decodedBytes'] == 1024 and
                r['ready'] is True and r['closed'] is False and r['fontRegistered'] is True and
                f['registeredOwners'] == 1 and 0 < g['entries'] <= 2048 and
                0 < g['bytes'] <= 32 * 1048576 and g['leases'] > 0, 'MISSING_LIVE_UI_RESOURCES')


def inspect(rows):
    require(len(rows) == 39, 'INCOMPLETE_CYCLES')
    known = {}
    for i, c in enumerate(rows):
        ready, closed = c['uiReady'], c['uiClosed']
        require(c['cycle'] == ready['cycle'] == closed['cycle'] == i, 'CYCLE_IDENTITY')
        live = [o for o in ready['owners'] if o['work']['closed'] is False]
        require(len(live) == 1, 'LIVE_OWNER_COUNT')
        owner = live[0]
        require(type(owner['id']) is int and owner['id'] > 0 and owner['id'] not in known and
                owner['id'] == c['uiOwnerId'] and owner['cycle'] == i, 'OWNER_IDENTITY')
        known[owner['id']] = i
        work(owner['work'], False)
        require(ready['created'] == closed['created'] == len(known) <= 128 and
                len(closed['retired']) <= 256, 'OBSERVER_CAPACITY')
        matched = set()
        for event in closed['retired']:
            require(event['id'] in known and event['cycle'] == known[event['id']], 'RETIREMENT_IDENTITY')
            require(event['status'] == 'FULFILLED', 'FAILED_RETIREMENT')
            work(event['work'], True)
            matched.add(event['id'])
        require(matched == set(known), 'MISSING_RETIREMENT')
        seen = set()
        for owner in closed['owners']:
            require(owner['id'] in known and owner['id'] not in seen and owner['cycle'] == known[owner['id']], 'CLOSED_OWNER_IDENTITY')
            seen.add(owner['id'])
            work(owner['work'], True)
    require(sum(c['completedFrames'] for c in rows) == 4680 and
            rows[-1]['audioClosed']['starts'] == rows[-1]['audioClosed']['stops'] == 1248, 'WORKLOAD_CHANGED')
    return {'cycles': len(rows), 'matchedRetiredUiOwners': len(known), 'distinctFrames': 4680,
            'committedTicks': sum(c['committedTicks'] for c in rows), 'audioStartStopPairs': 1248,
            'maximumObservedGlyphEntries': max(c['uiReady']['owners'][-1]['work']['surface']['glyphs']['entries'] for c in rows),
            'maximumObservedGlyphBytes': max(c['uiReady']['owners'][-1]['work']['surface']['glyphs']['bytes'] for c in rows)}


def verify(path):
    result = read(path)
    require(result['status'] == 'PASS_SCOPED_MIXED_UI_OWNERS' and not result['failure'] and not result['changedInputs'], 'FAILED_COLLECTION')
    bindings = {**result['bindings'], **result['artifactHashes'], str(path): sha(path)}
    for source, digest in bindings.items():
        require(sha(source) == digest, 'CHANGED_INPUT:' + source)
    folder = Path(result['window']['directory'])
    rows = read(folder / 'cycles.json')
    summary = inspect(rows)
    require(summary == result['summary'], 'SUMMARY_MISMATCH')
    actor = (folder / 'probe.mjs').read_bytes().decode('utf-8')
    for patch in reversed(read(path.parent / 'patches.json')['actor']):
        require(actor.count(patch['after']) == 1, 'ACTOR_PATCH_IDENTITY')
        actor = actor.replace(patch['after'], patch['before'])
    source = Path(read(folder / 'method.json')['source'])
    require(actor == source.read_bytes().decode('utf-8'), 'ORIGINAL_ASSERTIONS_CHANGED')
    patches = read(path.parent / 'patches.json')
    observation = patches['observer']
    require(sha(observation['source']) == observation['sourceHash'], 'OBSERVER_SOURCE_CHANGED')
    require((path.parent / 'instrumented-view.ts').read_bytes().decode('utf-8') ==
            Path(observation['source']).read_bytes().decode('utf-8') + observation['appended'], 'OBSERVER_TRANSFORM_CHANGED')
    build = (path.parent / 'build.mjs').read_bytes().decode('utf-8')
    for patch in reversed(patches['build']):
        require(build.count(patch['after']) == 1, 'BUILD_PATCH_IDENTITY')
        build = build.replace(patch['after'], patch['before'])
    require(build == (ROOT / 'scripts/build-electron.mjs').read_bytes().decode('utf-8'), 'BUILD_SOURCE_CHANGED')
    controls = []
    mutations = [('missing-cycle', lambda a: a.pop(), 'INCOMPLETE_CYCLES'),
                 ('missing-close-callback', lambda a: a[0]['uiClosed'].__setitem__('retired', []), 'MISSING_RETIREMENT'),
                 ('rejected-close', lambda a: a[0]['uiClosed']['retired'][0].__setitem__('status', 'REJECTED'), 'FAILED_RETIREMENT'),
                 ('wrong-owner', lambda a: a[0]['uiClosed']['retired'][0].__setitem__('id', 100), 'RETIREMENT_IDENTITY'),
                 ('missing-glyph-counter', lambda a: a[0]['uiClosed']['retired'][0]['work']['surface']['glyphs'].pop('bytes'), 'MISSING_OR_INVALID_COUNTER'),
                 ('boolean-zero', lambda a: a[0]['uiClosed']['retired'][0]['work']['resources'].__setitem__('decodedBytes', False), 'MISSING_OR_INVALID_COUNTER'),
                 ('missing-live-positive', lambda a: a[0]['uiReady']['owners'][0]['work']['surface']['glyphs'].__setitem__('entries', 0), 'MISSING_LIVE_UI_RESOURCES')]
    for label, section, key in [('glyph-storage', 'glyphs', 'bytes'), ('glyph-lease', 'glyphs', 'leases'),
                                 ('measurement-canvas', 'glyphs', 'measurementPixels'), ('image-storage', 'resources', 'decodedBytes'),
                                 ('registered-font', 'sharedFont', 'registeredOwners'), ('pending-input', 'input', 'pending'),
                                 ('active-viewport', 'viewport', 'active'), ('spare-paint', 'surface', 'spareNodes')]:
        def mutate(a, section=section, key=key):
            w = a[0]['uiClosed']['retired'][0]['work']
            target = w['surface']['glyphs'] if section == 'glyphs' else w['resources']['sharedFont'] if section == 'sharedFont' else w[section]
            target[key] = 1
        mutations.append((label, mutate, 'RETAINED_UI_COUNTER'))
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
    out = Path(tempfile.mkdtemp(prefix='verified-', dir=path.parent.parent))
    record = {'identity': 'r16-mixed-ui-owners-verification/1', 'status': 'PASS_SCOPED_MIXED_UI_RETIREMENT',
              'summary': summary, 'controls': controls, 'failures': [], 'skips': [], 'bindings': bindings,
              'qualification': 'NOT_RUN', 'formalAdmission': False,
              'scope': 'Actual current mixed Workbench UI owner live/closed scalar resource counters and fulfilled dispose callbacks; original assertions unchanged.',
              'remaining': ['Independent bounded-memory trend', 'Whole-run resource and physical-memory peaks', 'Observer equivalence', 'Three-repetition qualification', 'GPU/driver allocations and deferred physical devices'],
              'limits': ['Boundary resource counters do not prove JS wrapper collection or driver allocation release.', 'Pinned font cache intentionally retains one immutable face; registered owners retire to zero.']}
    write(out / 'record.json', record)
    print(json.dumps({'record': str(out / 'record.json'), 'sha256': sha(out / 'record.json'), 'summary': summary, 'controls': len(controls)}), flush=True)


def run(path):
    cfg = read(path)
    require(cfg['identity'] == 'r16-mixed-ui-capacity/1' and len(cfg['windows']) == 1 and cfg['windows'][0]['mode'] == 'off', 'PREPARATION_IDENTITY')
    bindings = dict(cfg['hashes'])
    for source, digest in bindings.items():
        require(sha(source) == digest, 'CHANGED_INPUT:' + source)
    helper = ROOT / 'scripts/engine/run-r16-memory-observer-pair.py'
    for source in [path, Path(__file__).resolve(), helper]:
        bindings[str(source)] = sha(source)
    observer_check = ROOT / 'artifacts/engine-functional/r16-mixed-ui-owners/observer-check-vVdQva/result.json'
    require(sha(observer_check) == '442512a2aafbc2344c22cde385e1af71ae3da0b182af8a89229f5b9ec93f43d3', 'OBSERVER_CONTROL_RECEIPT')
    checked = read(observer_check)
    require(checked['status'] == 'PASS' and len(checked['cases']) == 6 and not checked['failures'] and not checked['skips'], 'OBSERVER_CONTROLS')
    for source, digest in checked['bindings'].items():
        require(sha(source) == digest, 'CHANGED_OBSERVER_CONTROL:' + source)
        bindings[source] = digest
    bindings[str(observer_check)] = sha(observer_check)
    with (path.parent / 'execution-start.json').open('x', encoding='utf-8') as stream:
        json.dump({'identity': cfg['identity'], 'preparedSha256': sha(path)}, stream)
    spec = importlib.util.spec_from_file_location('original_lifecycle', helper)
    runner = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(runner)
    row = summary = failure = None
    try:
        row = runner.run_window(cfg['windows'][0], cfg)
        require(row['status'] == 'PASS_PAIRED_ARM', str(row['failure']))
        folder = Path(row['directory'])
        audit = read(folder / 'resource-audit.json')
        require(audit['observedResourceAndWorkChecks'] == 'PASS' and not audit['failures'], 'ORIGINAL_RESOURCE_ASSERTIONS')
        require(row['launch']['exitCode'] == row['launch']['terminalExitCode'] == 0, 'ABNORMAL_EXIT')
        summary = inspect(read(folder / 'cycles.json'))
        for dpi in [1, 1.5, 2]:
            with Image.open(folder / f'capture-pair-{dpi}-cdp.png') as a, Image.open(folder / f'capture-pair-{dpi}-electron.png') as b:
                require(a.size == b.size and a.convert('RGBA').tobytes() == b.convert('RGBA').tobytes(), 'PIXEL_PAIR_MISMATCH')
    except Exception:
        failure = traceback.format_exc()
    changed = [p for p, h in bindings.items() if not Path(p).is_file() or sha(p) != h]
    artifacts = {str(p): sha(p) for p in Path(cfg['windows'][0]['directory']).iterdir() if p.is_file()}
    result = {'identity': cfg['identity'], 'status': 'FAIL' if failure or changed else 'PASS_SCOPED_MIXED_UI_OWNERS',
              'window': row, 'summary': summary, 'failure': failure, 'changedInputs': changed,
              'bindings': bindings, 'artifactHashes': artifacts, 'qualification': 'NOT_RUN', 'formalAdmission': False}
    write(path.parent / 'result.json', result)
    print(json.dumps({'result': str(path.parent / 'result.json'), 'status': result['status'], 'summary': summary, 'failure': failure}), flush=True)
    return int(result['status'] == 'FAIL')


if __name__ == '__main__':
    path = Path(sys.argv[2]).resolve()
    if sys.argv[1] == 'verify':
        verify(path)
    elif sys.argv[1] == 'run':
        raise SystemExit(run(path))
    else:
        raise ValueError('Expected run or verify')
