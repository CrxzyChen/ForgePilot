"""Narrow, addressed SCM-helper retirement proof; never a memory tolerance."""
import json
from pathlib import Path

from r16_bounded_trend_admission import require

EPOCH_100NS = 116444736000000000
PERIOD = 100_000_000
METRICS = ('rssBytes', 'privateBytes')


def key(process):
    return process['pid'], process['birthFileTime100ns']


def integer(value, code):
    require(type(value) is int and value >= 0, code)
    return value


def unix(value):
    require(isinstance(value, str) and value.isascii() and value.isdecimal(), 'LIFECYCLE_UNIX_TIME')
    return int(value)


def coherent(tree, parent):
    require(tree['status'] == 'MEASURED' and not tree['uncertainAncestry'], 'LIFECYCLE_SNAPSHOT_UNAVAILABLE')
    require((tree['rootPid'], tree['rootBirth']) == parent, 'LIFECYCLE_PARENT')
    rows = tree['processes']
    ids = [key(p) for p in rows]
    require(len(ids) == len(set(ids)) and len({p[0] for p in ids}) == len(ids)
            and parent in ids, 'LIFECYCLE_OWNER_IDENTITY')
    for p in rows:
        require(type(p['pid']) is int and 0 < p['pid'] < 2**32 and unix(p['birthFileTime100ns']) > 0
                and p['status'] == 'MEASURED' and p['snapshotBirth'] == p['birthFileTime100ns'],
                'LIFECYCLE_OWNER_IDENTITY')
        require(type(p['parent']) is int and isinstance(p['name'], str) and p['name'], 'LIFECYCLE_OWNER_METADATA')
    for metric in METRICS:
        require(integer(tree[metric], 'LIFECYCLE_COUNTER') ==
                sum(integer(p[metric], 'LIFECYCLE_COUNTER') for p in rows), 'LIFECYCLE_SUM')
    start, end = unix(tree['beforeUnixNs']), unix(tree['afterUnixNs'])
    require(0 < start <= end and end - start <= PERIOD, 'LIFECYCLE_QUERY_TIME')
    return start, end


def scm_ancestry(owner, tree, parent):
    """Only git descendants and their console host; not arbitrary transient owners."""
    by_pid = {p['pid']: p for p in tree['processes']}
    process = next((p for p in tree['processes'] if key(p) == owner), None)
    require(process is not None and owner != parent, 'LIFECYCLE_HELPER_OWNER')
    require(process['name'].lower() in ('git.exe', 'conhost.exe'), 'LIFECYCLE_HELPER_ROLE')
    seen, found_git = set(), process['name'].lower() == 'git.exe'
    while key(process) != parent:
        require(key(process) not in seen, 'LIFECYCLE_ANCESTRY')
        seen.add(key(process))
        child = process
        process = by_pid.get(process['parent'])
        require(process is not None and int(process['birthFileTime100ns']) <= int(child['birthFileTime100ns']),
                'LIFECYCLE_ANCESTRY')
        if key(process) != parent:
            require(process['name'].lower() == 'git.exe', 'LIFECYCLE_HELPER_ROLE')
            found_git = True
        elif child['name'].lower() == 'conhost.exe':
            require(False, 'LIFECYCLE_HELPER_ROLE')
    require(found_git, 'LIFECYCLE_HELPER_ROLE')


def load(run, cycles, reader, context_hash):
    """Validate durable evidence once per run. No supplied verdict is trusted."""
    if run.get('lifecycle') is None:
        return None
    proof = reader.bind(run['lifecycle'])
    require(proof['identity'] == 'r16-process-lifecycle-evidence/1', 'LIFECYCLE_VERSION')
    require(proof['contextSha256'] == context_hash and proof['cycles'] == run['cycles'], 'LIFECYCLE_CONTEXT')
    launch, final = reader.bind(proof['launch']), reader.bind(proof['final'])
    reader.bind(proof['samples'], parse=False)
    raw_path = (reader.root / proof['samples']['path']).resolve()
    require(final['identity'] == 'r16-owned-memory-timeline/4', 'LIFECYCLE_TIMELINE_VERSION')
    require(final['status'] == 'PASS' and final['coverage'] == 'COMPLETE_SAMPLED_WINDOW'
            and final['completion'] == 'EXPLICIT_STOP', 'LIFECYCLE_COVERAGE')
    require(not any(final[k] for k in ('unavailableSamples', 'skippedSlots', 'lateSamples',
            'overlongSamples', 'identityFailures', 'changedInputs')), 'LIFECYCLE_COVERAGE')
    require(final['hashes'] and final['artifactHashes'], 'LIFECYCLE_PROVENANCE')
    for path, sha in {**final['hashes'], **final['artifactHashes']}.items():
        reader.bind(dict(path=path, sha256=sha), parse=False)
    artifacts = {str((reader.root / p).resolve()): h for p, h in final['artifactHashes'].items()}
    require(artifacts.get(str(raw_path)) == proof['samples']['sha256'], 'LIFECYCLE_RAW_BINDING')
    parent = (launch['pid'], launch['birth'])
    require(parent == (final['rootPid'], final['rootBirth']) ==
            (cycles[0]['afterCloseTree']['rootPid'], cycles[0]['afterCloseTree']['rootBirth']), 'LIFECYCLE_PARENT')
    require(launch['exitCode'] == launch['terminalExitCode'] == 0, 'LIFECYCLE_EXIT')
    require(launch['firstSampleEndedNs'] < launch['resumeBeforeNs'] <= launch['resumeAfterNs']
            < launch['resultObservedNs'] < launch['exitObservedNs'], 'LIFECYCLE_LAUNCH_TIME')
    events, owners, size = [], {}, 0
    peaks = dict.fromkeys(METRICS, 0)
    with raw_path.open('rb') as stream:
        for line in stream:
            require(line.endswith(b'\n'), 'LIFECYCLE_DURABLE_LINE')
            size += len(line)
            event = json.loads(line)
            slot = integer(event['slot'], 'LIFECYCLE_SLOT')
            require(slot == len(events) and (not events or events[-1]['kind'] == 'regular'), 'LIFECYCLE_SLOT')
            start = integer(event['startedNs'], 'LIFECYCLE_SAMPLE_TIME')
            end = integer(event['endedNs'], 'LIFECYCLE_SAMPLE_TIME')
            require(0 <= end - start <= PERIOD and (not events or start >= events[-1]['endedNs']), 'LIFECYCLE_SAMPLE_TIME')
            if event['kind'] == 'regular':
                due = integer(event['dueNs'], 'LIFECYCLE_CADENCE')
                require(0 <= start - due <= PERIOD and
                        (not events or due - events[-1]['dueNs'] == PERIOD), 'LIFECYCLE_CADENCE')
            else:
                require(event['kind'] == 'final' and events, 'LIFECYCLE_TERMINAL_SAMPLE')
            require(event['sample']['status'] == 'MEASURED', 'LIFECYCLE_SNAPSHOT_UNAVAILABLE')
            snapshot = event['sample']['observation']
            require(snapshot['version'] == 'owned-process-native-snapshot/2', 'LIFECYCLE_NATIVE_VERSION')
            a, b = coherent(snapshot, parent)
            require(not events or a >= unix(events[-1]['sample']['observation']['afterUnixNs']), 'LIFECYCLE_WALL_CLOCK')
            for metric in METRICS:
                peaks[metric] = max(peaks[metric], snapshot[metric])
            for p in snapshot['processes']:
                require(p['pid'] != final['observerPid'], 'LIFECYCLE_OBSERVER_INCLUDED')
                identity = key(p)
                row = owners.setdefault(identity, dict(name=p['name'], parent=p['parent'], slots=[], rssBytes=0, privateBytes=0))
                require((row['name'], row['parent']) == (p['name'], p['parent']), 'LIFECYCLE_OWNER_METADATA')
                row['slots'].append(slot)
                for metric in METRICS:
                    row[metric] = max(row[metric], p[metric])
            events.append(event)
    require(len(events) == final['completeSamples'] and len(events) > 100 and events[-1]['kind'] == 'final', 'LIFECYCLE_SAMPLE_COUNT')
    require(events[0]['endedNs'] == launch['firstSampleEndedNs'] and events[0]['endedNs'] < launch['resumeBeforeNs']
            and events[-1]['startedNs'] > launch['resultObservedNs'], 'LIFECYCLE_WINDOW')
    writer = final['writer']
    require(writer['method'] == 'bounded-fifo-external-writer/1' and writer['sealed'] is True
            and writer['failure'] is None and writer['pendingRecords'] == writer['pendingBytes'] == 0, 'LIFECYCLE_WRITER_UNSEALED')
    require((writer['maximumPendingRecords'], writer['maximumPendingUtf8Bytes'], writer['closeDeadlineSeconds']) ==
            (128, 1048576, 5), 'LIFECYCLE_WRITER_BOUNDS')
    require(writer['acceptedRecords'] == writer['writtenRecords'] == len(events)
            and writer['acceptedBytes'] == writer['writtenBytes'] == size
            and 0 < writer['peakPendingRecords'] <= 128 and 0 < writer['peakPendingBytes'] <= 1048576, 'LIFECYCLE_WRITER_COUNTS')
    require(peaks['rssBytes'] == final['sampledTreeRssPeak']['bytes'] and
            peaks['privateBytes'] == final['sampledTreePrivateCommitPeak']['bytes'], 'LIFECYCLE_PEAK_MISMATCH')
    require(peaks['rssBytes'] <= 1536 * 1048576, 'LIFECYCLE_TREE_PEAK')
    summaries = {(p['pid'], p['birth']): p for p in final['processes']}
    require(len(summaries) == len(final['processes']) and set(summaries) == set(owners), 'LIFECYCLE_OWNER_SUMMARY')
    for identity, owner in owners.items():
        row = summaries[identity]
        require((row['name'], row['firstSlot'], row['lastSlot'], row['observations'],
                 row['sampledRssPeakBytes'], row['sampledPrivateCommitPeakBytes']) ==
                (owner['name'], owner['slots'][0], owner['slots'][-1], len(owner['slots']),
                 owner['rssBytes'], owner['privateBytes']), 'LIFECYCLE_OWNER_SUMMARY')
    hosted = set()
    for c in cycles:
        # Diagnostic role evidence can only disqualify, never grant native ownership.
        require(isinstance(c['afterClose'], list), 'LIFECYCLE_HOST_ROLES')
        hosted.update(p['pid'] for p in c['afterClose'])
        a, b = coherent(c['afterCloseTree'], parent)
        require(run['startedAtUnixNs'] <= a <= b <= run['endedAtUnixNs'], 'LIFECYCLE_RUN_TIME')
        require(unix(events[0]['sample']['observation']['beforeUnixNs']) <= a <= b <=
                unix(events[-1]['sample']['observation']['afterUnixNs']), 'LIFECYCLE_BOUNDARY_WINDOW')
    return dict(events=events, owners=owners, cycles=cycles, parent=parent, hosted=hosted,
                proof=run['lifecycle'], sampledTreePeaks=peaks)


def retirement(evidence, owner):
    require(evidence is not None, 'INCOMPLETE_PROCESS_COHORT')
    require(owner != evidence['parent'] and owner[0] not in evidence['hosted'], 'LIFECYCLE_HOST_COHORT')
    row = evidence['owners'].get(owner)
    require(row is not None, 'LIFECYCLE_OWNER_NOT_SAMPLED')
    slots, events = row['slots'], evidence['events']
    first, last = slots[0], slots[-1]
    require(first > 0 and last < len(events) - 1, 'LIFECYCLE_NOT_RETIRED')
    require(slots == list(range(first, last + 1)), 'LIFECYCLE_REAPPEARED')
    before = events[first - 1]['sample']['observation']
    after = events[last + 1]['sample']['observation']
    birth = (int(owner[1]) - EPOCH_100NS) * 100
    require(unix(before['beforeUnixNs']) <= birth <=
            unix(events[first]['sample']['observation']['afterUnixNs']), 'LIFECYCLE_BIRTH_WINDOW')
    upper = unix(after['afterUnixNs'])
    for slot in slots:
        scm_ancestry(owner, events[slot]['sample']['observation'], evidence['parent'])
    present_cycles = []
    for c in evidence['cycles']:
        tree = c['afterCloseTree']
        a, b = unix(tree['beforeUnixNs']), unix(tree['afterUnixNs'])
        p = next((p for p in tree['processes'] if key(p) == owner), None)
        if p is not None:
            require((p['name'], p['parent']) == (row['name'], row['parent']), 'LIFECYCLE_BOUNDARY_IDENTITY')
            require(b >= birth and a <= upper, 'LIFECYCLE_BOUNDARY_OUTSIDE_LIFETIME')
            scm_ancestry(owner, tree, evidence['parent'])
            present_cycles.append(c['cycle'])
        else:
            # Absence must be outside even the conservative possible-lifetime window.
            require(b < birth or a > upper, 'LIFECYCLE_AMBIGUOUS_BOUNDARY_ABSENCE')
    require(present_cycles, 'LIFECYCLE_BOUNDARY_OWNER_MISSING')
    return dict(status='SAMPLED_FINITE_SCM_HELPER_LIFETIME', proof=evidence['proof'],
                pid=owner[0], birth=owner[1], name=row['name'], firstSlot=first, lastSlot=last,
                beforeAbsentSlot=first-1, afterAbsentSlot=last+1, absentThroughSlot=len(events)-1,
                creationUnixNs=str(birth), retirementBracketUnixNs=[
                    events[last]['sample']['observation']['beforeUnixNs'], after['afterUnixNs']],
                presentCycles=present_cycles, sampledPeakBytes={k: row[k] for k in METRICS},
                scope='Native sampled lifecycle only; no exact death timestamp or per-owner trend qualification.')
