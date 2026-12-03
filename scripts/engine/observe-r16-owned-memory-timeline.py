"""Persistent 100ms owned-process memory sampler, with explicit coverage failures."""
import argparse
import hashlib
import importlib.util
import json
import math
import os
from pathlib import Path
import sys
import time

IDENTITY = 'r16-owned-memory-timeline/2'
READER = Path(__file__).with_name('owned-process-native-snapshot.py').resolve()
CONTRACT = Path(__file__).resolve().parents[2] / 'docs/testing/R16-OWNED-MEMORY-TIMELINE-V2.json'
INTERVAL_NS = 100_000_000
spec = importlib.util.spec_from_file_location('native_owned_snapshot', READER)
native_snapshot = importlib.util.module_from_spec(spec)
spec.loader.exec_module(native_snapshot)
Reader = native_snapshot.NativeSnapshotReader


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


class Summary:
    def __init__(self, pid, birth):
        self.pid, self.birth = pid, birth
        self.complete, self.unavailable, self.skipped = 0, 0, 0
        self.late, self.overlong = 0, 0
        self.max_lateness, self.max_duration = 0, 0
        self.peak_rss, self.peak_private = None, None
        self.owners = {}
        self.final_measured = False
        self.first_regular = False
        self.last_slot = -1
        self.next_slot = 0
        self.identity_failures = 0

    def add(self, row):
        if row['kind'] == 'skipped':
            if row['firstSlot'] != self.next_slot or row['count'] <= 0:
                self.identity_failures += 1
            self.skipped += row['count']
            self.next_slot = row['firstSlot'] + row['count']
            return
        duration = row['endedNs'] - row['startedNs']
        lateness = max(0, row['startedNs'] - row['dueNs'])
        if row['kind'] == 'regular':
            self.first_regular |= row['slot'] == 0
            if row['slot'] != self.next_slot:
                self.identity_failures += 1
            self.last_slot = row['slot']
            self.next_slot = row['slot'] + 1
            self.late += lateness > INTERVAL_NS
        elif row['kind'] != 'final' or row['slot'] != self.next_slot:
            self.identity_failures += 1
        self.overlong += duration > INTERVAL_NS or duration < 0
        self.max_lateness = max(self.max_lateness, lateness)
        self.max_duration = max(self.max_duration, duration)
        sample = row['sample']
        if sample['status'] != 'MEASURED':
            self.unavailable += 1
            return
        observation = sample['observation']
        if (observation['rootPid'], observation['rootBirth']) != (self.pid, self.birth):
            self.identity_failures += 1
            return
        self.complete += 1
        self.final_measured |= row['kind'] == 'final'
        for field, attribute in [('rssBytes', 'peak_rss'), ('privateBytes', 'peak_private')]:
            peak = getattr(self, attribute)
            if peak is None or observation[field] > peak['bytes']:
                setattr(self, attribute, {'bytes': observation[field], 'slot': row['slot'], 'kind': row['kind'],
                                         'beforeUnixNs': observation.get('beforeUnixNs'),
                                         'afterUnixNs': observation.get('afterUnixNs')})
        for process in observation['processes']:
            key = f"{process['pid']}:{process['birthFileTime100ns']}"
            item = self.owners.setdefault(key, {'pid': process['pid'], 'birth': process['birthFileTime100ns'],
                'name': process['name'], 'firstSlot': row['slot'], 'lastSlot': row['slot'],
                'observations': 0, 'sampledRssPeakBytes': 0, 'sampledPrivateCommitPeakBytes': 0, 'osLifetimeRssPeakBytes': 0})
            item['lastSlot'] = row['slot']
            item['observations'] += 1
            item['sampledRssPeakBytes'] = max(item['sampledRssPeakBytes'], process['rssBytes'])
            item['sampledPrivateCommitPeakBytes'] = max(item['sampledPrivateCommitPeakBytes'], process['privateBytes'])
            item['osLifetimeRssPeakBytes'] = max(item['osLifetimeRssPeakBytes'], process['peakRssBytes'])

    def result(self, completion):
        ok = completion == 'EXPLICIT_STOP' and self.first_regular and self.final_measured and self.complete >= 2 and not any(
            [self.unavailable, self.skipped, self.late, self.overlong, self.identity_failures])
        return {'coverage': 'COMPLETE_SAMPLED_WINDOW' if ok else 'NOT_RUN', 'completion': completion,
                'completeSamples': self.complete, 'unavailableSamples': self.unavailable, 'skippedSlots': self.skipped,
                'lateSamples': self.late, 'overlongSamples': self.overlong, 'identityFailures': self.identity_failures,
                'maximumStartLatenessMs': self.max_lateness / 1e6, 'maximumObservationDurationMs': self.max_duration / 1e6,
                'sampledTreeRssPeak': self.peak_rss, 'sampledTreePrivateCommitPeak': self.peak_private,
                'processes': list(self.owners.values()), 'qualification': 'NOT_RUN',
                'limits': 'Finite100ms samples, not an absolute continuous peak. Short-lived owners/spikes between '
                          'samples may be missed. Individual lifetime peaks are not summed. Observer equivalence unqualified.'}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pid', type=int)
    parser.add_argument('birth')
    parser.add_argument('output', type=Path)
    parser.add_argument('--maximum-seconds', type=int, default=1200)
    args = parser.parse_args()
    assert args.pid > 0 and args.birth.isdigit() and int(args.birth) > 0
    assert 1 <= args.maximum_seconds <= 1200
    args.output.mkdir(parents=True, exist_ok=False)
    hashes = {str(p): sha(p) for p in [Path(__file__).resolve(), READER, CONTRACT]}
    write = lambda name, value: (args.output / name).write_text(json.dumps(value, indent=2) + '\n', encoding='utf8')
    write('manifest.json', {'identity': IDENTITY, 'rootPid': args.pid, 'rootBirth': args.birth,
          'observerPid': os.getpid(), 'intervalMs': 100, 'maximumSeconds': args.maximum_seconds, 'hashes': hashes})
    reader, summary = Reader(args.pid, args.birth), Summary(args.pid, args.birth)
    start, cpu_start, slot = time.perf_counter_ns(), time.process_time_ns(), 0
    completion, unavailable_streak = 'TIMEOUT', 0
    with (args.output / 'samples.jsonl').open('w', encoding='utf8') as stream:
        while time.perf_counter_ns() - start < args.maximum_seconds * 1_000_000_000:
            stop = args.output / 'stop.json'
            stopping = stop.exists()
            if stopping:
                try:
                    request = json.loads(stop.read_text(encoding='utf8'))
                    assert request == {'identity': IDENTITY, 'rootPid': args.pid, 'rootBirth': args.birth}
                except (ValueError, OSError, AssertionError):
                    completion = 'INVALID_STOP'
                    break
            due = start + slot * INTERVAL_NS
            now = time.perf_counter_ns()
            if not stopping and now < due:
                time.sleep((due - now) / 1e9)
            began = time.perf_counter_ns()
            sample = reader.read()
            row = {'kind': 'final' if stopping else 'regular', 'slot': slot, 'dueNs': due,
                   'startedNs': began, 'endedNs': time.perf_counter_ns(), 'sample': sample}
            stream.write(json.dumps(row) + '\n')
            stream.flush()
            summary.add(row)
            unavailable_streak = unavailable_streak + 1 if sample['status'] != 'MEASURED' else 0
            if slot == 0:
                write('ready.json', {'identity': IDENTITY, 'rootPid': args.pid, 'rootBirth': args.birth,
                      'status': sample['status'], 'firstSampleEndedNs': row['endedNs']})
                if sample['status'] != 'MEASURED':
                    completion = 'INITIAL_OBSERVATION_FAILED'
                    break
            if stopping:
                completion = 'EXPLICIT_STOP'
                break
            if unavailable_streak >= 3:
                completion = 'ROOT_OR_READER_UNAVAILABLE'
                break
            slot += 1
            next_slot = math.floor((time.perf_counter_ns() - start) / INTERVAL_NS)
            if next_slot > slot:
                row = {'kind': 'skipped', 'firstSlot': slot, 'count': next_slot - slot}
                stream.write(json.dumps(row) + '\n')
                stream.flush()
                summary.add(row)
                slot = next_slot
    result = summary.result(completion)
    result.update(identity=IDENTITY, rootPid=args.pid, rootBirth=args.birth, observerPid=os.getpid(),
                  observerCpuMs=(time.process_time_ns() - cpu_start) / 1e6,
                  elapsedMs=(time.perf_counter_ns() - start) / 1e6, hashes=hashes,
                  changedInputs=[p for p, h in hashes.items() if sha(p) != h])
    result['status'] = 'PASS' if result['coverage'] == 'COMPLETE_SAMPLED_WINDOW' and not result['changedInputs'] else 'FAIL'
    result['artifactHashes'] = {str(p): sha(p) for p in args.output.iterdir() if p.is_file()}
    write('final.json', result)
    print(json.dumps({'output': str(args.output), 'status': result['status'], 'coverage': result['coverage'],
                      'samples': result['completeSamples'], 'qualification': 'NOT_RUN'}))
    return int(result['status'] != 'PASS')


if __name__ == '__main__':
    raise SystemExit(main())
