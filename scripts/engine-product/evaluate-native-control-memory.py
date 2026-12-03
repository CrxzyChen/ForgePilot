"""Evaluate a completed native-control capture without repeating its workload."""
import json
from pathlib import Path
import sys
import tempfile

import native_control_memory as current

receipt=Path(sys.argv[1]).resolve()
result=current.evaluate(receipt)
result['hashes'][str(Path(__file__).resolve())]=current.policy.reference(Path(__file__))['sha256']
out=Path(tempfile.mkdtemp(prefix='native-control-evaluation-',dir=current.ROOT/'artifacts/engine-product/N08'))/'result.json'
out.write_text(json.dumps(result,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),status=result['status'],errors=result['errors'],cells=[dict(preset=c.get('preset'),status=c['status'],errors=c['errors']) for c in result['cells']])))
raise SystemExit(0 if result['status']=='WITHIN_CONTROL_NUMERIC_ENVELOPE' else 1)
