"""Structural draw/commit assembly. Draw IDs never become presentation IDs."""
import math


class AdmissionError(ValueError):
    def __init__(self, code, address):
        self.code, self.address = code, address
        super().__init__(code + ':' + address)


def require(value, code, address):
    if not value:
        raise AdmissionError(code, address)


def counter(v):
    return type(v) is int and 0 <= v <= 2**53 - 1


def duration(v):
    return type(v) in (int, float) and math.isfinite(v) and v >= 0


def assemble(draws, ledger):
    require(isinstance(draws, dict) and isinstance(ledger, dict), 'INVALID_ENVELOPE', '/')
    require(draws.get('version') == 'studio-viewport-draw-observation/1' and
            draws.get('status') == 'CAPTURED' and draws.get('targetFrames') == 4200 and
            draws.get('failure') is None and counter(draws.get('failedDraws')) and draws['failedDraws'] == 0,
            'INCOMPLETE_DRAW_CAPTURE', '/draws')
    require(ledger.get('version') == 'studio-native-commit-ledger/1' and
            ledger.get('status') == 'COMPLETE' and ledger.get('closed') is True and
            counter(ledger.get('omitted')) and ledger['omitted'] == 0 and ledger.get('failure') is None and
            ledger.get('capacity') == 43200, 'INCOMPLETE_LEDGER', '/ledger')
    owner = draws.get('owner')
    require(isinstance(owner, dict) and isinstance(owner.get('session'), str) and
            owner['session'].startswith('session:') and len(owner['session']) > 8 and
            isinstance(owner.get('revision'), str) and bool(owner['revision']) and
            counter(owner.get('generation')) and owner['generation'] > 0 and
            owner['session'] == ledger.get('session') and owner['revision'] == ledger.get('revision'),
            'FOREIGN_OWNER', '/draws/owner')
    before, after = ledger.get('beforeTick'), ledger.get('afterTick')
    require(counter(before) and counter(after) and before < after, 'INVALID_BOUNDARIES', '/ledger')
    commits = ledger.get('commits')
    require(isinstance(commits, list) and len(commits) == after - before and len(commits) <= 43200,
            'INCOMPLETE_COMMITS', '/ledger/commits')
    for i, row in enumerate(commits):
        loc = '/ledger/commits/' + str(i)
        require(isinstance(row, dict) and counter(row.get('tick')) and row['tick'] == before + i + 1,
                'DROPPED_OR_REORDERED_COMMIT', loc)
        require(duration(row.get('simulationMs')), 'INVALID_SIMULATION_TIME', loc)
    frames = draws.get('frames')
    require(isinstance(frames, list) and len(frames) == 4200, 'INCOMPLETE_DRAW_ROWS', '/draws/frames')
    require(counter(draws.get('attempts')) and 4200 <= draws['attempts'] <= 43200 and
            counter(draws.get('pending')) and draws['attempts'] == 4200 + draws['pending'],
            'INVALID_ATTEMPT_ACCOUNTING', '/draws')
    seen, prior_tick, prior_frontier, prior_cut, prior_end = set(), before, before, 0, 0
    for i, row in enumerate(frames):
        loc = '/draws/frames/' + str(i)
        require(isinstance(row, dict) and counter(row.get('ordinal')) and row['ordinal'] == i + 1,
                'DRAW_ORDER', loc)
        ident = row.get('drawId')
        require(isinstance(ident, str) and bool(ident) and ident not in seen, 'DRAW_ID', loc)
        require('presentId' not in row, 'DRAW_IS_NOT_PRESENT', loc)
        seen.add(ident)
        tick, frontier, cut = row.get('tick'), row.get('committedThrough'), row.get('cutId')
        require(all(counter(n) for n in [tick, frontier, cut]) and before <= tick <= frontier <= after,
                'DRAW_COMMIT_BOUNDARY', loc)
        require(tick >= prior_tick and frontier >= prior_frontier and cut >= prior_cut,
                'RETROGRADE_DRAW_CUT', loc)
        start, end = row.get('drawStartMs'), row.get('drawEndMs')
        require(duration(start) and duration(end) and prior_end <= start <= end,
                'DRAW_CLOCK', loc)
        require(type(row.get('reusedPixels')) is bool, 'DRAW_REUSE_FLAG', loc)
        prior_tick, prior_frontier, prior_cut, prior_end = tick, frontier, cut, end
    boundary, end = frames[599]['committedThrough'], frames[-1]['committedThrough']
    require(boundary < end, 'EMPTY_MEASURED_COMMITS', '/simulation')
    selected = [dict(c) for c in commits if c['tick'] <= end]
    measured = [dict(c) for c in selected if c['tick'] > boundary]
    require(len(measured) == end - boundary, 'INCOMPLETE_MEASURED_COMMITS', '/simulation')
    return {'version': 'studio-draw-ledger-assembly/1', 'status': 'PASS_STRUCTURAL_COLLECTION',
            'owner': dict(owner), 'warmupDraws': frames[:600], 'measuredDraws': frames[600:],
            'simulation': {'beforeTick': before, 'measurementStartTick': boundary,
                           'afterTick': end, 'commits': selected},
            'measuredSimulation': measured, 'retiredTailCommits': [dict(c) for c in commits if c['tick'] > end],
            'ledgerAfterTick': after, 'qualification': 'NOT_RUN', 'formalAdmission': False,
            'missingQualification': ['actual presentation association', 'fullframe/GPU/input provenance',
                                     'observer and reference-machine admission', 'memory qualification']}
