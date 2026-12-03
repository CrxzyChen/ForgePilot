"""Run each frozen functional geometry collection once, sequentially."""
import json
from pathlib import Path
import subprocess
import sys

path=Path(sys.argv[1]).resolve(); manifest=json.loads(path.read_text(encoding='utf-8'))
out=path.parent; rows=[]; journal=out/'execution.json'
assert not journal.exists(),'Do not repeat an existing collection batch'
for preset in ['2d','3d','mixed']:
    cell=next(c for c in manifest['cells'] if c['preset']==preset)
    stdout=out/(preset+'-stdout.log');stderr=out/(preset+'-stderr.log')
    row=dict(preset=preset,status='RUNNING',stdout=str(stdout),stderr=str(stderr),prepared=cell['prepared'])
    rows.append(row)
    with stdout.open('w',encoding='utf-8') as so,stderr.open('w',encoding='utf-8') as se:
        child=subprocess.Popen(['node',cell['actor'],cell['prepared']],stdout=so,stderr=se,creationflags=subprocess.CREATE_NO_WINDOW)
        row['pid']=child.pid;journal.write_text(json.dumps(rows,indent=2),encoding='utf-8');row['exitCode']=child.wait()
    lines=stdout.read_text(encoding='utf-8').strip().splitlines()
    row['status']='PASS' if row['exitCode']==0 else 'FAIL'
    if lines and lines[-1].startswith('{'): row['raw']=json.loads(lines[-1])['raw']
    journal.write_text(json.dumps(rows,indent=2),encoding='utf-8');print(json.dumps(row),flush=True)
    if row['status']!='PASS': sys.exit(1)
