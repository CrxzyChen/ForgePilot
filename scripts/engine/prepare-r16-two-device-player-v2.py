"""Freeze a stricter window boundary, retaining unexecuted v1 and its real guard."""
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream,'sha256').hexdigest()


def main():
    contract_path = ROOT/'docs/testing/R16-TWO-DEVICE-PLAYER-JOURNEY-V2.json'
    contract = json.loads(contract_path.read_text(encoding='utf8'))
    hashes = {str(contract_path):sha(contract_path),str(Path(__file__).resolve()):sha(__file__)}
    receipts = {}
    for field in ('previousPreparation','previousValidation','previousGuard'):
        path = ROOT/contract[field]
        receipt = json.loads(path.read_text(encoding='utf8'))
        hashes[str(path)] = sha(path)
        for key in ('hashes','artifactHashes'):
            for p,h in receipt.get(key,{}).items():
                path = (ROOT/p).resolve()
                assert sha(path) == h,p
                hashes[str(path)] = h
        receipts[field] = receipt
    assert receipts['previousPreparation']['status'] == receipts['previousValidation']['status'] == 'PASS'
    guard = receipts['previousGuard']
    assert guard['status'] == 'FAIL' and guard['actualInventory']['endpointCount'] == 1
    assert not guard['playerLaunched'] and guard['observerStreamsStarted'] == 0
    old_method_path = Path(receipts['previousPreparation']['method'])
    old_method = json.loads(old_method_path.read_text(encoding='utf8'))
    hashes[str(old_method_path)] = sha(old_method_path)
    out = Path(tempfile.mkdtemp(prefix='prepared-v2-',dir=old_method_path.parent.parent))
    transforms = {}
    def generate(source,name,patches):
        original = Path(source).read_text(encoding='utf8')
        generated = original
        for before,after in patches:
            assert generated.count(before) == 1
            generated = generated.replace(before,after)
        restored = generated
        for before,after in reversed(patches):
            assert restored.count(after) == 1
            restored = restored.replace(after,before)
        assert restored == original
        target = out/name
        target.write_text(generated,encoding='utf8')
        compile(generated,str(target),'exec')
        transforms[str(target)] = dict(source=source,patches=[dict(original=b,replacement=a) for b,a in patches],sha256=sha(target))
        hashes[str(target)] = sha(target)
        return target
    collector = generate(old_method['collector'],'capture.py',[("r16-two-device-player-journey/1","r16-two-device-player-journey/2")])
    helper = '''def ensure_window_before_next_action(actual_ns, current_action_ns, boundaries):
    next_action = min(b for b in boundaries if b > current_action_ns)
    assert actual_ns + 250_000_000 < next_action, 'WINDOW_CROSSES_NEXT_ACTION'


def main():'''
    checker = generate(old_method['checker'],'check.py',[
        ("r16-two-device-player-journey/1","r16-two-device-player-journey/2"),
        ('def main():',helper),
        ("assert actual+250_000_000 < min(b for b in boundaries if b > target), 'WINDOW_CROSSES_NEXT_ACTION'",
         'ensure_window_before_next_action(actual,commit_ns(tick+1),boundaries)')])
    signal = ROOT/'scripts/engine/audio2_signal_measurement.py'
    (out/signal.name).write_bytes(signal.read_bytes())
    hashes[str(out/signal.name)] = sha(out/signal.name)
    spec = importlib.util.spec_from_file_location('r16_two_device_boundary_v2',checker)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    module.ensure_window_before_next_action(200_000_000,0,[0,500_000_000,1_000_000_000])
    controls = []
    for name,actual in [('crosses-next-action',300_000_000),('already-past-next-action',600_000_000),('ends-exactly-at-next-action',250_000_000)]:
        try:
            module.ensure_window_before_next_action(actual,0,[0,500_000_000,1_000_000_000])
        except AssertionError as error:
            assert str(error) == 'WINDOW_CROSSES_NEXT_ACTION'
            controls.append(dict(id=name,status='PASS'))
        else:
            raise AssertionError('LATE_WINDOW_ACCEPTED')
    method = dict(old_method,identity=contract['identity'],contract=str(contract_path),hashes=hashes,
                  collector=str(collector),checker=str(checker),transforms=transforms,
                  previousMethod=str(old_method_path),sourceBindings=len(hashes),physicalJourney='NOT_RUN',
                  inheritedContract=contract['inherits'],newPositiveSourceAndSignalChecks='NOT_RUN')
    method_path = out/'method.json'
    method_path.write_text(json.dumps(method,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    assert all(sha(p) == h for p,h in hashes.items())
    result = dict(status='PASS',scope='STRICTER_PREPARATION_AND_REUSED_REAL_PRECONDITION_ONLY_NOT_DEVICE_ACCEPTANCE',
                  method=str(method_path),hashes=hashes,artifactHashes={str(method_path):sha(method_path)},
                  cases=[dict(id='exact-generated-source-transform-and-syntax',status='PASS',files=2),
                         dict(id='original-unchanged-five-checker-controls',status='PASS',source=contract['previousValidation']),
                         dict(id='full-window-before-prescribed-next-action',status='PASS',rejectionControls=controls),
                         dict(id='real-hardware-guard-reuse-without-another-actor',status='PASS',source=contract['previousGuard'])],
                  hardwarePrecondition='FAIL',actualAvailableOutputEndpoints=1,actualAToBToA='NOT_RUN',
                  newPositiveSourceAndSignalChecks='NOT_RUN',failures=[],skips=[],changedInputs=[],qualification='NOT_RUN')
    path = out/'result.json'
    path.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print(json.dumps(dict(status=result['status'],path=str(path),method=str(method_path),bindings=len(hashes),newRejectionControls=len(controls),actualAToBToA='NOT_RUN')))


if __name__ == '__main__':
    main()
