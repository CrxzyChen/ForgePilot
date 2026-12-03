"""Run a fixed new matrix after V4 collector admission; never resume the failed V3 matrix."""
import importlib.util
from pathlib import Path
import sys
from r16_calibration_v4_controller import install, validate_writer

SOURCE = Path(__file__).with_name('run-r16-bounded-calibration.py')
spec = importlib.util.spec_from_file_location('bounded_calibration_v3_controller', SOURCE)
original = importlib.util.module_from_spec(spec)
spec.loader.exec_module(original)

def main():
    prepared = Path(sys.argv[1]).resolve()
    cfg = original.read(prepared)
    assert cfg['observerIdentity'] == 'r16-owned-memory-timeline/4'
    assert not (prepared.parent / 'execution-start.json').exists(), 'ONE_SHOT_ALREADY_STARTED'
    for path, digest in cfg['hashes'].items(): assert original.sha(path) == digest, path
    install(original.owner, prepared.parent / 'active-controller-v4.py')
    # idle_runner retains the same generated launch/sampling/cleanup prefix.
    original.owner.validate_writer = validate_writer
    return original.main()

if __name__ == '__main__':
    raise SystemExit(main())
