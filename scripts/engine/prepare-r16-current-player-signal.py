"""Prepare the original six Release endpoint journeys against a private build."""
import argparse
import hashlib
import json
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--host-binding', required=True, type=Path)
    parser.add_argument('--fixture', required=True, type=Path)
    parser.add_argument('--observer', required=True, type=Path)
    parser.add_argument('--precise-clock', action='store_true')
    args = parser.parse_args()
    paths = [p.resolve() for p in [args.fixture, args.observer, args.host_binding]]
    parent = ROOT / 'artifacts/engine-functional/r16-current-player-signal'
    parent.mkdir(parents=True, exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='prepared-', dir=parent))
    changes = {}

    def adapt(name, relative, patches):
        original_path = ROOT / relative
        original = original_path.read_text(encoding='utf8')
        text = original
        for before, after in patches:
            assert text.count(before) == 1, before
            text = text.replace(before, after)
        generated = out / name
        generated.write_text(text, encoding='utf8')
        changes[name] = dict(original=str(original_path), originalSha256=sha(original_path),
                             generated=str(generated), generatedSha256=sha(generated),
                             patches=[dict(before=a, after=b) for a, b in patches])
        return original, text

    source_list = "SOURCES = [\n    'artifacts/engine-functional/R16/public-audio-journey-source/run-SS4Cpd/result.json',\n    'artifacts/engine-functional/R16/wasapi-packet-observer/run-eWdzQ0/result.json',\n    'artifacts/engine-functional/R16/release-player-build/run-5TJet0/result.json',\n]"
    admission = """        if source == SOURCES[2]:
            assert r['status'] == 'PASS_CURRENT_PRIVATE_HOST_BINARIES'
            r = {**r, 'status': 'PASS', 'cases': [{'status': 'PASS'}],
                 'hashes': {**r['sourceHashes'], **r['binaries'], **r['protectedHashes']}}
        assert r['status'] == 'PASS' and not r.get('changedInputs') and not r.get('skips')"""
    drift = """                if actual != expected:
                    assert Path(path).resolve() == Path('studio/runtime-host/adapters/native-runtime-client.ts').resolve(), path
                    report['historicalDrift'].append(dict(receipt=source, group=group,
                        path=path, recorded=expected, current=actual,
                        reason='Node host adapter is outside the standalone native Player worker; all native bindings still match.'))"""
    clock_helper = None
    if args.precise_clock:
        contract_path = ROOT / 'docs/testing/R16-PLAYER-PRECISE-CLOCK-v1.json'
        contract = json.loads(contract_path.read_text(encoding='utf8'))
        assert contract['status'] == 'FROZEN_BEFORE_IMPLEMENTATION'
        assert sha(ROOT / contract['originalHelper']['path']) == contract['originalHelper']['sha256']
        clock_source, clock_generated = adapt('capture.py', contract['originalHelper']['path'], [
            ('def clock_bridge():', '''kernel.GetSystemTimePreciseAsFileTime.argtypes = [ctypes.POINTER(w.FILETIME)]
kernel.GetSystemTimePreciseAsFileTime.restype = None


def precise_utc_ns():
    value = w.FILETIME()
    kernel.GetSystemTimePreciseAsFileTime(ctypes.byref(value))
    return (((value.dwHighDateTime << 32) | value.dwLowDateTime) - 116444736000000000) * 100


def clock_bridge():'''),
            ('before = time.time_ns()', 'before = precise_utc_ns()'),
            ('after = time.time_ns()', 'after = precise_utc_ns()'),
            ("    report['clockBridges'].append(value)", "    value['utcApi'] = 'GetSystemTimePreciseAsFileTime'\n    report['clockBridges'].append(value)"),
        ])
        # All window, device, workload, cancellation and exit code is unchanged.
        marker = '\ndef reader('
        assert clock_source[clock_source.index(marker):] == clock_generated[clock_generated.index(marker):]
        clock_helper = out / 'capture.py'
        paths.append(contract_path)
    original, text = adapt('collector.py', 'scripts/engine/check-r16-release-audio-observation-endpoint.py', [
        (source_list, 'SOURCES = ' + json.dumps([str(p) for p in paths[:3]])),
        ("BASE = Path('artifacts/engine-functional/r16-release-audio-observation-endpoint')", "BASE = Path('artifacts/engine-functional/r16-current-player-signal-collection')"),
        ("        assert r['status'] == 'PASS' and not r.get('changedInputs') and not r.get('skips')", admission),
        (drift, '                assert actual == expected, path'),
        ("player = str(Path(documents[2]['cases'][0]['details']['binary']).resolve())", "player = str(Path(documents[2]['player']).resolve())"),
        ("assert Path(player) == Path('target/release/ai-game-player.exe').resolve()", "assert Path(player) == Path(fixture['player']).resolve()"),
        ("for path in [__file__, CONTRACT,", "for path in [__file__, " + json.dumps(str(out / 'method.json')) + ', ' + json.dumps(str(Path(__file__).resolve())) + ", CONTRACT,"),
    ])
    # The matrix and assertions are identical apart from the explicit versioned
    # clock helper path. Its changed API does not change any acceptance threshold.
    marker = '    for repetition in range(3):'
    assert original[original.index(marker):] == text[text.index(marker):]
    if clock_helper:
        before = "'scripts/engine/capture-r16-player-audio-journey.py'"
        after = json.dumps(str(clock_helper))
        assert text.count(before) == 2
        text = text.replace(before, after)
        before_contract = 'for path in [__file__, '
        after_contract = 'for path in [' + json.dumps(str(contract_path)) + ', __file__, '
        assert text.count(before_contract) == 1
        text = text.replace(before_contract, after_contract)
        (out / 'collector.py').write_text(text, encoding='utf8')
        changes['collector.py']['patches'].extend([
            dict(before=before, after=after, count=2),
            dict(before=before_contract, after=after_contract),
        ])
        changes['collector.py']['generatedSha256'] = sha(out / 'collector.py')
    auditor_original, auditor = adapt('audit.py', 'scripts/engine/check-r16-release-audio-observation-endpoint-evidence.py', [
        ('from player_audio_control_clocks import check_controls',
         'sys.path.insert(0, ' + json.dumps(str(ROOT / 'scripts/engine')) + ')\nfrom player_audio_control_clocks import check_controls'),
        ("assert Path(c['command'][0]).resolve() == Path('target/release/ai-game-player.exe').resolve()",
         "assert Path(c['command'][0]).resolve() == Path(read(" + json.dumps(str(paths[2])) + ")[\"player\"]).resolve()"),
    ])
    checks = []
    for name, row in changes.items():
        reconstructed = Path(row['original']).read_text(encoding='utf8')
        for patch in row['patches']:
            assert reconstructed.count(patch['before']) == patch.get('count', 1)
            reconstructed = reconstructed.replace(patch['before'], patch['after'])
        assert reconstructed == Path(row['generated']).read_text(encoding='utf8')
        checks.append(dict(id=name + '-exact-declared-edits', status='PASS'))
        if name == 'capture.py':
            assertion = "assert tick() >= 700" if "assert tick() >= 700" in reconstructed else "wait(lambda: tick() >= 700)"
            assert assertion in reconstructed
            assert reconstructed != reconstructed.replace(assertion, assertion.replace('700', '699'))
            checks.append(dict(id=name + '-reduced-original-ticks-rejected', status='PASS'))
            continue
        assertion = "len(signal['cases']) == 15" if name == 'collector.py' else 'checks=90, windows=72'
        assert assertion in reconstructed
        assert reconstructed != reconstructed.replace(assertion, assertion.replace('15', '14').replace('90', '89'))
        checks.append(dict(id=name + '-original-count-mutation-rejected', status='PASS'))
    method = dict(identity='r16-current-player-signal-method/1', status='PREPARED_NOT_EXECUTED',
                  originalCase='P85-02-C1', qualification='NOT_RUN', formalAdmission=False,
                  sources=[str(p) for p in paths], originalSixJourneyMatrixByteIdentical=not args.precise_clock,
                  originalSixJourneyAssertionsUnchanged=True,
                  originalCaptureSignalAndControlHelpersUnchanged=not args.precise_clock,
                  originalSignalAndControlHelpersUnchanged=True,
                  clockChange='GetSystemTimePreciseAsFileTime brackets only' if args.precise_clock else None,
                  changes=changes,
                  checks=checks, command=['python', '-X', 'utf8', str(out / 'collector.py')],
                  hashes={str(p): sha(p) for p in [Path(__file__).resolve(), *paths]},
                  scope='Three original off/on Release pairs: six 700-Tick journeys, 90 signal assertions; separate control audits retain original identities and negative controls. No performance, second device or complete P85-02 admission.')
    (out / 'method.json').write_text(json.dumps(method, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(json.dumps(dict(prepared=str(out), command=method['command'], methodChecks=len(checks))))


if __name__ == '__main__':
    main()
