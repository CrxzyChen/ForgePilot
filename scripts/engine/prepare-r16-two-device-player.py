"""Bind existing ordinary Player/package/observer and freeze a single attempt."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def main():
    contract_path = ROOT / 'docs/testing/R16-TWO-DEVICE-PLAYER-JOURNEY.json'
    contract = json.loads(contract_path.read_text(encoding='utf8'))
    hashes = {}
    receipts = {}
    for key, relative in contract['sources'].items():
        path = ROOT / relative
        hashes[str(path)] = sha(path)
        if key not in ('player', 'package', 'observer'):
            continue
        receipt = json.loads(path.read_text(encoding='utf8'))
        assert receipt['status'] == 'PASS' and not receipt.get('changedInputs') and not receipt.get('skips')
        for field in ('hashes', 'artifactHashes'):
            for item, expected in receipt.get(field, {}).items():
                bound = (ROOT / item).resolve()
                assert sha(bound) == expected, item
                assert str(bound) not in hashes or hashes[str(bound)] == expected
                hashes[str(bound)] = expected
        receipts[key] = receipt
    player = (ROOT / receipts['player']['cases'][0]['details']['binary']).resolve()
    package = Path(receipts['package']['cases'][0]['details']['package'])
    observer = Path(receipts['observer']['binary'])
    assert sha(player) == receipts['player']['cases'][0]['details']['sha256']
    sources = [contract_path, Path(__file__).resolve(), ROOT / 'scripts/engine/capture-r16-two-device-player.py',
               ROOT / 'scripts/engine/check-r16-two-device-player.py', ROOT / 'scripts/engine/audio2_signal_measurement.py']
    for path in sources:
        hashes[str(path)] = sha(path)
        if path.suffix == '.py':
            compile(path.read_text(encoding='utf8'), str(path), 'exec')
    base = ROOT / 'artifacts/engine-functional/r16-two-device-player'
    base.mkdir(parents=True, exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='prepared-', dir=base))
    method = dict(identity=contract['identity'], status='PREPARED_NOT_PHYSICALLY_EXECUTED',
                  contract=str(contract_path), hashes=hashes, player=str(player), package=str(package), observer=str(observer),
                  collector=str(sources[2]), checker=str(sources[3]),
                  physicalJourney='NOT_RUN', qualification='NOT_RUN',
                  sourceBindings=len(hashes), productOrSdkChanged=False)
    path = out / 'method.json'
    path.write_text(json.dumps(method, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    result = dict(status='PASS', scope='SOURCE_BINDINGS_AND_SYNTAX_ONLY_NOT_DEVICE_ACCEPTANCE',
                  method=str(path), hashes=hashes, artifactHashes={str(path):sha(path)},
                  cases=[dict(id='current-source-package-and-observer-bindings', status='PASS', bindings=len(hashes)),
                         dict(id='collector-and-checker-python-syntax', status='PASS')],
                  failures=[], skips=[], changedInputs=[], physicalJourney='NOT_RUN', qualification='NOT_RUN')
    (out / 'result.json').write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(json.dumps(dict(status=result['status'], path=str(out / 'result.json'), method=str(path), bindings=len(hashes))))


if __name__ == '__main__':
    main()
