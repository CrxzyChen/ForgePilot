"""Verify immutable real capture and apply independent corruption controls."""
import copy
import hashlib
import json
import pathlib
import sys
import tempfile
from r18_studio_draw_ledger import AdmissionError, assemble

ROOT = pathlib.Path(__file__).resolve().parents[2]
source = pathlib.Path(sys.argv[1]).resolve()
raw = json.loads(source.read_text(encoding='utf-8'))
assert raw['status'] == 'PASS' and raw['sourcePreserved'] is True
assert raw['exit'] == {'code': 0, 'signal': None} and not raw['retirement']['alive']
assert raw['ledger']['finalCount'] == 1
draws, ledger = raw['draws'], raw['ledger']['report']
result = assemble(draws, ledger)
assert len(result['measuredSimulation']) == len({c['tick'] for c in result['measuredSimulation']})
assert result['simulation']['commits'] + result['retiredTailCommits'] == ledger['commits']
assert all('presentId' not in row for row in result['warmupDraws'] + result['measuredDraws'])
controls = []


def reject(name, change, expected):
    d, l = copy.deepcopy(draws), copy.deepcopy(ledger)
    change(d, l)
    try:
        assemble(d, l)
    except AdmissionError as error:
        assert error.code == expected, (name, error.code, expected)
        controls.append({'id': name, 'status': 'PASS', 'code': error.code, 'address': error.address})
    else:
        raise AssertionError('Accepted corruption: ' + name)


reject('missing-draw', lambda d,l:d['frames'].pop(), 'INCOMPLETE_DRAW_ROWS')
reject('duplicate-draw-id', lambda d,l:d['frames'][1].update(drawId=d['frames'][0]['drawId']), 'DRAW_ID')
reject('draw-present-alias', lambda d,l:d['frames'][0].update(presentId=d['frames'][0]['drawId']), 'DRAW_IS_NOT_PRESENT')
reject('reordered-draw', lambda d,l:d['frames'][0].update(ordinal=2), 'DRAW_ORDER')
reject('foreign-native-session', lambda d,l:l.update(session='session:foreign'), 'FOREIGN_OWNER')
reject('foreign-revision', lambda d,l:l.update(revision='foreign'), 'FOREIGN_OWNER')
reject('boolean-generation', lambda d,l:d['owner'].update(generation=True), 'FOREIGN_OWNER')
reject('future-display', lambda d,l:d['frames'][0].update(tick=l['afterTick']+1), 'DRAW_COMMIT_BOUNDARY')
reject('retrograde-cut', lambda d,l:d['frames'][1].update(cutId=0), 'RETROGRADE_DRAW_CUT')
reject('invalid-duration', lambda d,l:d['frames'][0].update(drawEndMs=-1), 'DRAW_CLOCK')
reject('missing-commit', lambda d,l:l['commits'].pop(), 'INCOMPLETE_COMMITS')
reject('duplicate-commit', lambda d,l:l['commits'][1].update(tick=l['commits'][0]['tick']), 'DROPPED_OR_REORDERED_COMMIT')
reject('nonfinite-simulation', lambda d,l:l['commits'][0].update(simulationMs=float('nan')), 'INVALID_SIMULATION_TIME')
reject('boolean-simulation', lambda d,l:l['commits'][0].update(simulationMs=True), 'INVALID_SIMULATION_TIME')
reject('truncated-ledger', lambda d,l:l.update(status='TRUNCATED',omitted=1), 'INCOMPLETE_LEDGER')
reject('unclosed-ledger', lambda d,l:l.update(closed=False), 'INCOMPLETE_LEDGER')
reject('boolean-omitted', lambda d,l:l.update(omitted=False), 'INCOMPLETE_LEDGER')
reject('missing-attempt', lambda d,l:d.update(attempts=d['attempts']+1), 'INVALID_ATTEMPT_ACCOUNTING')

out = pathlib.Path(tempfile.mkdtemp(prefix='verified-', dir=source.parent.parent))
(out / 'assembly.json').write_text(json.dumps(result, indent=2), encoding='utf-8')
files = [source, pathlib.Path(__file__).resolve(), ROOT/'scripts/engine/r18_studio_draw_ledger.py',
         ROOT/'docs/testing/R18-STUDIO-CONTINUOUS-COLLECTION-v1.json', out/'assembly.json']
summary = {'identity': 'r18-studio-continuous-verification/1', 'status': 'PASS_STRUCTURAL_COLLECTION',
           'draws': len(draws['frames']), 'warmupDraws': 600, 'measuredDraws': 3600,
           'allCommits': len(ledger['commits']), 'measuredCommits': len(result['measuredSimulation']),
           'tailCommits': len(result['retiredTailCommits']), 'elapsedMs': raw['elapsedMs'],
           'repeatedDisplayedTicks': sum(a['tick'] == b['tick'] for a,b in zip(draws['frames'],draws['frames'][1:])),
           'coalescedDisplayedTransitions': sum(b['tick'] > a['tick']+1 for a,b in zip(draws['frames'],draws['frames'][1:])),
           'controls': controls, 'qualification': 'NOT_RUN', 'formalAdmission': False,
           'sourceHashes': {str(p):hashlib.sha256(p.read_bytes()).hexdigest() for p in files},
           'remaining': result['missingQualification']}
(out/'record.json').write_text(json.dumps(summary, indent=2), encoding='utf-8')
print(json.dumps({'record': str(out/'record.json'), 'draws': summary['draws'], 'commits':summary['allCommits'],
                  'measuredCommits': summary['measuredCommits'], 'controls': len(controls)}))
