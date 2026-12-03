"""Necessary frame/commit coverage checks, independent of device provenance."""
import math


def counter(value):
    return type(value) is int and 0 <= value <= 2**53-1


def check_cell(cell, warm_count, measured_count, issue, address):
    ledger = cell.get('simulation')
    if not isinstance(ledger, dict):
        issue('MISSING_SIMULATION_LEDGER', address+'/simulation')
        return []
    before, boundary, after = (ledger.get(k) for k in ('beforeTick', 'measurementStartTick', 'afterTick'))
    if not all(counter(v) for v in (before, boundary, after)) or not before <= boundary < after:
        issue('INVALID_COMMIT_BOUNDARIES', address+'/simulation')
        return []
    commits = ledger.get('commits')
    if not isinstance(commits, list):
        issue('MISSING_SIMULATION_LEDGER', address+'/simulation/commits')
        commits = []
    if len(commits) != after-before:
        issue('INCOMPLETE_COMMIT_LEDGER', address+'/simulation/commits')
    simulation = []
    for index, row in enumerate(commits):
        loc = address+'/simulation/commits/'+str(index)
        if not isinstance(row, dict):
            issue('INVALID_COMMIT', loc)
            continue
        tick = row.get('tick')
        if not counter(tick) or tick != before+index+1:
            issue('DROPPED_OR_REORDERED_TICK', loc+'/tick')
        value = row.get('simulationMs')
        if type(value) not in (int, float) or not math.isfinite(value) or value < 0:
            issue('INVALID_RAW_SIMULATION', loc+'/simulationMs')
        elif counter(tick) and boundary < tick <= after:
            simulation.append(value)
    if len(simulation) != after-boundary:
        issue('INCOMPLETE_MEASURED_SIMULATION', address+'/simulation')

    warm = cell.get('warmupFrames')
    frames = cell.get('frames')
    if not isinstance(warm, list) or len(warm) != warm_count:
        issue('MISSING_WARMUP_FRAMES', address+'/warmupFrames')
    warm = warm if isinstance(warm, list) else []
    frames = frames if isinstance(frames, list) else []
    if len(frames) != measured_count:
        issue('MISSING_FRAME_SAMPLES', address+'/frames')
    seen, prior_tick, prior_frontier = set(), before, before
    for group, rows, offset in [('warmupFrames', warm, 0), ('frames', frames, warm_count)]:
        for index, row in enumerate(rows):
            loc = address+'/'+group+'/'+str(index)
            if not isinstance(row, dict):
                issue('INVALID_FRAME', loc)
                continue
            if not counter(row.get('ordinal')) or row['ordinal'] != offset+index+1:
                issue('DROPPED_OR_REORDERED_FRAME', loc+'/ordinal')
            present = row.get('presentId')
            if not isinstance(present, str) or not present or present in seen:
                issue('MISSING_OR_DUPLICATE_PRESENT', loc+'/presentId')
            else:
                seen.add(present)
            tick, frontier = row.get('tick'), row.get('committedThrough')
            if not counter(tick) or not counter(frontier):
                issue('INVALID_FRAME_TICK', loc)
                continue
            if not before <= tick <= after or not before <= frontier <= after:
                issue('FRAME_OUTSIDE_COMMIT_LEDGER', loc)
            if tick > frontier:
                issue('FRAME_AHEAD_OF_COMMIT_FRONTIER', loc)
            if tick < prior_tick:
                issue('RETROGRADE_DISPLAY_TICK', loc)
            if frontier < prior_frontier:
                issue('RETROGRADE_COMMIT_FRONTIER', loc)
            prior_tick, prior_frontier = tick, frontier
        if rows and isinstance(rows[-1], dict):
            expected = boundary if group == 'warmupFrames' else after
            if rows[-1].get('committedThrough') != expected:
                issue('COMMIT_BOUNDARY_MISMATCH', address+'/'+group)
    return simulation
