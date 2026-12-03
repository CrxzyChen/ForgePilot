import hashlib,json,os,pathlib,subprocess,sys
root=pathlib.Path(__file__).resolve().parents[1]
flags=getattr(subprocess,'CREATE_NO_WINDOW',0)
prepare=subprocess.run(['node','scripts/prepare-r10-ui-surface.ts',*sys.argv[1:]],cwd=root,capture_output=True,text=True,encoding='utf-8',creationflags=flags,timeout=60)
if prepare.returncode:
    print(prepare.stdout+prepare.stderr);sys.exit(prepare.returncode)
out=pathlib.Path(json.loads(prepare.stdout.strip().splitlines()[-1])['out'])
(out/'prepare.log').write_text(prepare.stdout+prepare.stderr,encoding='utf-8')
error=None
try:
    env=dict(os.environ);env.pop('ELECTRON_RUN_AS_NODE',None)
    result=subprocess.run([str(root/'node_modules/electron/dist/electron.exe'),str(out/'main.cjs')],cwd=root,env=env,capture_output=True,text=True,encoding='utf-8',creationflags=flags,timeout=60)
    (out/'electron.log').write_text(result.stdout+result.stderr,encoding='utf-8')
    assert result.returncode==0, result.returncode
    capture=json.loads((out/'capture.json').read_text(encoding='utf-8'))
    assert capture['status']=='PASS' and len(capture['rounds'])==2,capture
    for manifest in ['inputs.json','generated.json']:
        for path,digest in json.loads((out/manifest).read_text(encoding='utf-8')).items():
            assert hashlib.sha256(pathlib.Path(path).read_bytes()).hexdigest()==digest,path
except Exception as exc:error=repr(exc)
report={'status':'FAIL' if error else 'PASS','error':error,'capture':str(out/'capture.json'),'realOsDpiQualification':False,'workbenchIntegration':False,'playerIntegration':False}
(out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
print(json.dumps({'status':report['status'],'out':str(out),'error':error}))
sys.exit(1 if error else 0)
