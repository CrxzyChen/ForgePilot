"""Evaluate only new v3 memory inputs; never rerun workload or legacy audits."""
import argparse
import json
from pathlib import Path
import tempfile

import memory_acceptance_policy as policy
import r16_memory_v3_adapter as adapter


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--manifest', type=Path, required=True)
    args = parser.parse_args()
    result = adapter.load_input(args.manifest)
    own = policy.reference(Path(__file__))
    result['hashes'][own['path']] = own['sha256']
    base = policy.ROOT/'artifacts/engine-functional/memory-v3-adoption'
    target = Path(tempfile.mkdtemp(prefix='r16-evaluation-', dir=base))/'result.json'
    target.write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
    print(json.dumps(dict(result=str(target), status=result['status'], errors=result['errors'],
                         qualification='NOT_RUN', formalAdmission=False)))
    return 0 if result['status'] == 'PASS_SCOPED_MEMORY_CHECKS' else 1


if __name__ == '__main__':
    raise SystemExit(main())
