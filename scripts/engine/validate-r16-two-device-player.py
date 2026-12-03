"""Current bindings, real missing-device exit and corrupt actual-packet controls."""
from array import array
import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def main():
    build_path,guard_path,analysis_path = [Path(p).resolve() for p in sys.argv[1:4]]
    hashes = {}
    def read(path, verify=True):
        path = (ROOT/path).resolve()
        hashes[str(path)] = sha(path)
        data = json.loads(path.read_text(encoding='utf8'))
        if verify:
            for field in ('hashes','artifactHashes'):
                for p,h in data.get(field,{}).items():
                    path = (ROOT/p).resolve()
                    assert sha(path) == h, p
                    hashes[str(path)] = h
        return data
    build,guard,analysis = map(read,[build_path,guard_path,analysis_path])
    method = read(build['method'])
    assert build['status'] == 'PASS' and build['scope'] == 'SOURCE_BINDINGS_AND_SYNTAX_ONLY_NOT_DEVICE_ACCEPTANCE'
    assert guard['status'] == analysis['status'] == 'FAIL' and not guard['changedInputs'] and not guard['readerErrors']
    assert guard['actualInventory']['endpointCount'] == 1 and not guard['actualInventory']['fixtureReady']
    assert guard['actualInventory']['streamsCreated'] == guard['observerStreamsStarted'] == 0
    assert not guard['playerLaunched'] and guard['playerExit'] is None and guard['observerExits'] == {}
    assert 'TWO_ENDPOINT_FIXTURE_REQUIRED' in guard['error'] and guard['physicalJourney'] == 'NOT_RUN'
    assert not (Path(build['method']).parent/'one-physical-attempt.json').exists()
    assert analysis['cases'] == [] and analysis['physicalJourney'] == 'NOT_RUN'
    assert 'REAL_TWO_ENDPOINT_CAPTURE_REQUIRED' in analysis['error']
    checker_path = ROOT/'scripts/engine/check-r16-two-device-player.py'
    spec = importlib.util.spec_from_file_location('r16_two_device_player_checker',checker_path)
    checker = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(checker)
    old_root = ROOT/'artifacts/engine-functional/r16-native-audio-work/prepared-v2-qpkt6fa0/pair-v2-0gekdvek/on'
    receipt = read(old_root/'capture-receipt.json')
    assert receipt['status'] == 'PASS' and not receipt.get('changedInputs') and not receipt.get('skips')
    raw_path = old_root/'capture/loopback/capture.json'
    pcm_path = raw_path.with_name('capture.f32le')
    old = read(old_root/'capture/result.json')
    raw = read(raw_path,False)
    hashes[str(pcm_path)] = sha(pcm_path)
    samples = array('f')
    samples.frombytes(pcm_path.read_bytes())
    if sys.byteorder != 'little':
        samples.byteswap()
    cases = [dict(id='prepared-current-source-and-syntax-bindings',status='PASS',bindings=len(method['hashes'])),
             dict(id='actual-one-device-guard-before-any-audio-actor',status='PASS'),
             dict(id='missing-real-capture-rejected-by-analyzer',status='PASS')]
    detail = checker.check_packets(raw,samples)
    cases.append(dict(id='unchanged-real-old-packet-baseline-only',status='PASS',details=detail,
                      scope='Existing single-endpoint packet checker control, not a new two-endpoint capture.'))
    controls = []
    def rejected(name, function):
        try:
            function()
        except AssertionError as error:
            controls.append(dict(id=name,status='PASS',rejection=str(error)))
            return
        raise AssertionError('CORRUPTED_EVIDENCE_ACCEPTED: '+name)
    bad = copy.deepcopy(raw)
    bad['packets'][0]['flags'] |= 4
    rejected('raw-timestamp-error-flag',lambda:checker.check_packets(bad,samples))
    bad = copy.deepcopy(raw)
    bad['packets'][0]['deviceFrame'] += 1
    rejected('raw-device-frame-gap',lambda:checker.check_packets(bad,samples))
    bad = copy.deepcopy(raw)
    bad['packets'][0]['firstSample'] += 2
    rejected('raw-sample-order',lambda:checker.check_packets(bad,samples))
    bad_samples = array('f',samples)
    bad_samples[0] = float('nan')
    rejected('raw-nonfinite-sample',lambda:checker.check_packets(raw,bad_samples))
    rejected('old-single-endpoint-source-trace-is-not-two-switch-proof',lambda:checker.check_sources(old))
    cases.append(dict(id='corrupted-or-inapplicable-observations-rejected',status='PASS',controls=len(controls)))
    for p in [Path(__file__).resolve()]:
        hashes[str(p)] = sha(p)
    assert all(sha(p) == h for p,h in hashes.items())
    out = Path(tempfile.mkdtemp(prefix='validation-',dir=build_path.parent))
    result = dict(status='PASS',scope='CHECKER_CONTROLS_AND_REAL_PRECONDITION_ONLY_NOT_DEVICE_ACCEPTANCE',
                  cases=cases,rejectionControls=controls,hashes=hashes,failures=[],skips=[],changedInputs=[],
                  build=str(build_path),guard=str(guard_path),analysis=str(analysis_path),
                  hardwarePrecondition='FAIL',actualAvailableOutputEndpoints=1,
                  newOrdinaryPlayerSourceAndSignalPositiveChecks='NOT_RUN',
                  actualAToBToA='NOT_RUN',qualification='NOT_RUN',productOrSdkChanged=False)
    path = out/'result.json'
    path.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print(json.dumps(dict(status=result['status'],path=str(path),cases=len(cases),controls=len(controls),bindings=len(hashes),hardwarePrecondition='FAIL')))


if __name__ == '__main__':
    main()
