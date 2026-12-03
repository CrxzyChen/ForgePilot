"""Verify metadata observation against known fresh private and file-mapped pages."""
import hashlib,json,os,struct,subprocess,sys,tempfile,traceback
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
base=ROOT/'artifacts/engine-functional/r16-working-set-regions';base.mkdir(parents=True,exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='capability-',dir=base));child_path=out/'fixture.py'
child_path.write_text('''import ctypes,json,mmap,os,sys
from ctypes import wintypes as w
from pathlib import Path
size=16*1024*1024
private=bytearray(size)
for i in range(0,size,4096):private[i]=1
path=Path(sys.argv[1]);f=path.open('w+b');f.truncate(size);mapped=mmap.mmap(f.fileno(),size,access=mmap.ACCESS_WRITE)
for i in range(0,size,4096):mapped[i]=2
k=ctypes.WinDLL('kernel32',use_last_error=True);k.GetCurrentProcess.restype=w.HANDLE;k.GetProcessTimes.argtypes=[w.HANDLE,*([ctypes.POINTER(w.FILETIME)]*4)]
created,exited,kernel,user=(w.FILETIME() for _ in range(4));assert k.GetProcessTimes(k.GetCurrentProcess(),ctypes.byref(created),ctypes.byref(exited),ctypes.byref(kernel),ctypes.byref(user))
print(json.dumps({'pid':os.getpid(),'birth':str(created.dwHighDateTime<<32|created.dwLowDateTime),'size':size,'private':ctypes.addressof(ctypes.c_char.from_buffer(private)),'mapped':ctypes.addressof(ctypes.c_char.from_buffer(mapped))}),flush=True)
sys.stdin.readline();mapped.close();f.close()
''',encoding='utf8')
child=subprocess.Popen([sys.executable,'-X','utf8',str(child_path),str(out/'neutral-mapped.dat')],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,creationflags=subprocess.CREATE_NO_WINDOW)
cases=[];files=[]
try:
    fixture=json.loads(child.stdout.readline());(out/'fixture.json').write_text(json.dumps(fixture,indent=2)+'\n');files.extend([child_path,out/'fixture.json'])
    result=subprocess.run([sys.executable,'-X','utf8',str(ROOT/'scripts/engine/owned-working-set.py'),str(fixture['pid']),fixture['birth'],str(out/'observation')],capture_output=True,text=True,timeout=30,creationflags=subprocess.CREATE_NO_WINDOW)
    (out/'process.json').write_text(json.dumps({'exit':result.returncode,'stdout':result.stdout,'stderr':result.stderr},indent=2)+'\n');files.append(out/'process.json')
    assert result.returncode==0,result.stderr
    observed=json.loads((out/'observation/result.json').read_text());assert observed['status']=='MEASURED'
    ownership=json.loads((out/'observation/tree.json').read_text())
    assert all(p['pid']==fixture['pid'] or p['name']=='conhost.exe' and p['parent']==fixture['pid'] for p in ownership['processes'])
    assert {p['pid'] for p in observed['processes']}=={p['pid'] for p in ownership['processes']}
    row=next(p for p in observed['processes'] if p['pid']==fixture['pid']);raw=Path(row['rawPages']).read_bytes();values=[v[0] for v in struct.iter_unpack('<Q',raw)];addresses=[v&~4095 for v in values]
    assert len(values)==row['pageCount'] and len(set(addresses))==len(addresses)
    for kind,expected in [('private',0x20000),('mapped',0x40000)]:
        start=fixture[kind];end=start+fixture['size'];pages=[v for v in addresses if (start+4095)//4096*4096<=v<end//4096*4096]
        assert len(pages)>=fixture['size']//4096-2,(kind,len(pages))
        regions=[r for r in row['regions'] if any(int(r['base'],16)<=v<int(r['base'],16)+r['size'] for v in pages)]
        assert regions and all(r['kind']==expected and r['state']==0x1000 for r in regions)
        if kind=='mapped':assert all(r['mappedFile'].lower().endswith('neutral-mapped.dat') for r in regions)
        cases.append({'id':'known-'+kind+'-resident-pages','status':'PASS','pages':len(pages),'bytes':len(pages)*4096})
    for r in row['regions']:
        relevant=[v for v in values if int(r['base'],16)<=v&~4095<int(r['base'],16)+r['size']]
        assert len(relevant)==r['pages'] and sum((v>>8)&1 for v in relevant)==r['sharablePages']
        assert [sum(((v>>5)&7)==n for v in relevant) for n in range(8)]==r['shareCounts']
    assert sum(r['pages'] for r in row['regions'])==len(values)
    cases.append({'id':'raw-page-descriptor-disjoint-region-accounting','status':'PASS','pages':len(values)})
    bad=subprocess.run([sys.executable,'-X','utf8',str(ROOT/'scripts/engine/owned-working-set.py'),str(fixture['pid']),str(int(fixture['birth'])+1),str(out/'wrong-birth')],capture_output=True,text=True,timeout=30,creationflags=subprocess.CREATE_NO_WINDOW)
    assert bad.returncode!=0
    bad_tree=json.loads((out/'wrong-birth/tree.json').read_text());assert bad_tree['status']=='NOT_RUN' and any('Root identity changed' in r.get('error','') for r in bad_tree['processes'])
    assert not list((out/'wrong-birth').glob('*-pages.bin'))
    cases.append({'id':'wrong-birth-rejected-before-page-query','status':'PASS'})
except Exception:cases.append({'id':'capability','status':'FAIL','error':traceback.format_exc()})
finally:
    _,stderr=child.communicate('\n',timeout=10)
    assert child.returncode==0,stderr
files.extend(out.glob('observation/*'));files.extend(out.glob('wrong-birth/*'))
inputs=[Path(__file__),ROOT/'scripts/engine/owned-working-set.py',ROOT/'scripts/engine/owned-process-tree.py',ROOT/'docs/testing/R16-WORKING-SET-REGIONS.json']
result={'identity':'r16-working-set-capability/1','status':'PASS' if len(cases)==4 and all(c['status']=='PASS' for c in cases) else 'FAIL','cases':cases,'hashes':{str(p):hashlib.sha256(p.read_bytes()).hexdigest() for p in inputs+files},'qualification':'NOT_RUN','scope':'Owned neutral child and metadata API validation only; not Studio lifecycle or memory qualification.'}
(out/'result.json').write_text(json.dumps(result,indent=2)+'\n',encoding='utf8');print(result['status'],out/'result.json');sys.exit(0 if result['status']=='PASS' else 1)
