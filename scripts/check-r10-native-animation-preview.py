import hashlib, json, subprocess, sys, tempfile
from pathlib import Path
root=Path.cwd(); base=root/'artifacts/r10-native-animation-preview-v1'; base.mkdir(parents=True,exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='run-',dir=base))
paths=[Path(__file__),root/'scripts/r10/check-native-animation-preview.ts',root/'docs/testing/R10-NATIVE-ANIMATION-PREVIEW-v1.json',root/'target/debug/ai-game-player.exe',root/'package.json',root/'package-lock.json']
for folder in ['studio/animation','studio/model','studio/runtime']:
    paths += [p for p in (root/folder).rglob('*') if p.is_file()]
hashes=lambda:{str(p):hashlib.sha256(p.read_bytes()).hexdigest() for p in paths}
before=hashes();report={'status':'FAIL','qualification':'NOT_RUN','hashes':before}
try:
    p=subprocess.run(['node','scripts/r10/check-native-animation-preview.ts',str(out/'inputs')],capture_output=True,text=True,encoding='utf-8',timeout=600)
    (out/'checks.log').write_text(p.stdout+'\n'+p.stderr,encoding='utf-8')
    assert p.returncode==0,p.stdout[-1000:]+p.stderr[-3000:]
    report['checks']=json.loads((out/'inputs/checks.json').read_text())
    assert len(report['checks']['rows'])==13
    assert hashes()==before,'Sources/binary changed during checks'
    report['status']='PASS'
except Exception as error:report['error']=str(error)
finally:
    (out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
    print(json.dumps({'status':report['status'],'output':str(out),'error':report.get('error')}))
sys.exit(0 if report['status']=='PASS' else 1)
