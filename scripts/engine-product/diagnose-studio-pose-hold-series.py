"""Bounded diagnostic repetitions; never replace a failed qualification window."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile

root=Path(__file__).resolve().parents[2]
out=Path(tempfile.mkdtemp(prefix='pose-hold-diagnostic-series-',dir=root/'artifacts/engine-product/N08'))
report=dict(identity='pose-hold-diagnostic-series/1',status='RUNNING',limit=6,cases=[],
            qualification='NOT_RUN',reason='First instrumented window was healthy. Observe up to six further independent windows, stopping on first failed original assertion. Preserve all results; no pass selection or changed product source.')
def save(): (out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
save();print(json.dumps(dict(out=str(out))),flush=True)
try:
    for index in range(6):
        child=subprocess.run([sys.executable,'-X','utf8','scripts/engine-product/diagnose-studio-pose-hold.py',sys.argv[1]],cwd=root,capture_output=True,text=True,encoding='utf-8',timeout=260,creationflags=subprocess.CREATE_NO_WINDOW)
        (out/f'{index}.stdout').write_text(child.stdout,encoding='utf-8');(out/f'{index}.stderr').write_text(child.stderr,encoding='utf-8')
        assert child.returncode==0,child.stderr
        row=json.loads(child.stdout.strip().splitlines()[-1]);report['cases'].append(row);save();print(json.dumps(row),flush=True)
        if row['status']!='DIAGNOSTIC_CAPTURED':break
    report['status']='DIAGNOSTIC_SERIES_COMPLETE_NOT_QUALIFICATION'
except Exception as error: report.update(status='FAIL',error=str(error))
finally: save();print(json.dumps(dict(out=str(out),status=report['status'],windows=len(report['cases']))),flush=True)
