import hashlib,json,struct,subprocess,sys,tempfile,zlib
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];binary=ROOT/'target/debug/ai-game-player.exe';base=ROOT/'artifacts/engine-functional/r17-player-decode-cost';base.mkdir(exist_ok=True);out=Path(tempfile.mkdtemp(prefix='run-',dir=base))
def sha(p):
 with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def chunk(tag,b):return struct.pack('>I',len(b))+tag+b+struct.pack('>I',zlib.crc32(tag+b))
png=b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',2,1,8,6,0,0,0))+chunk(b'IDAT',zlib.compress(b'\0\xff\0\0\xff\0\xff\0\xff'))+chunk(b'IEND',b'')
samples=struct.pack('<8f',0,.25,-.25,.5,0,.75,-.75,1);wave=b'RIFF'+struct.pack('<I',36+len(samples))+b'WAVEfmt '+struct.pack('<IHHIIHH',16,3,2,48000,384000,8,32)+b'data'+struct.pack('<I',len(samples))+samples
buf=struct.pack('<18f',0,0,0,1,0,0,0,1,0,0,0,1,0,0,1,0,0,1)+struct.pack('<3H',0,1,2)+b'\0\0'+struct.pack('<6f',0,0,1,0,0,1)+png
v={'asset':{'version':'2.0'},'scene':0,'scenes':[{'nodes':[0]}],'nodes':[{'mesh':0}],'buffers':[{'byteLength':len(buf)}],'bufferViews':[{'buffer':0,'byteOffset':0,'byteLength':36},{'buffer':0,'byteOffset':36,'byteLength':36},{'buffer':0,'byteOffset':72,'byteLength':6},{'buffer':0,'byteOffset':80,'byteLength':24},{'buffer':0,'byteOffset':104,'byteLength':len(png)}],'accessors':[{'bufferView':0,'componentType':5126,'count':3,'type':'VEC3','min':[0,0,0],'max':[1,1,0]},{'bufferView':1,'componentType':5126,'count':3,'type':'VEC3'},{'bufferView':2,'componentType':5123,'count':3,'type':'SCALAR'},{'bufferView':3,'componentType':5126,'count':3,'type':'VEC2'}],'materials':[{'pbrMetallicRoughness':{'metallicFactor':0,'roughnessFactor':1,'baseColorTexture':{'index':0}}}],'meshes':[{'primitives':[{'attributes':{'POSITION':0,'NORMAL':1,'TEXCOORD_0':3},'indices':2,'material':0}]}],'images':[{'bufferView':4,'mimeType':'image/png'}],'textures':[{'source':0}]}
js=json.dumps(v,separators=(',',':')).encode();js+=b' '*((-len(js))%4);buf+=b'\0'*((-len(buf))%4);glb=b'glTF'+struct.pack('<II',2,28+len(js)+len(buf))+struct.pack('<I',len(js))+b'JSON'+js+struct.pack('<I',len(buf))+b'BIN\0'+buf
jobs=[('audio',['--inspect-audio-stdin'],wave,'wav','audio-decode',True),('model-image',['--inspect-model-image-stdin'],png,'png','model-image-decode',True),('ui-image',['--inspect-ui-image-v2-stdin','8'],png,'png','model-image-decode',True),('glb',['--inspect-static-glb-stdin'],glb,'glb','glb-decode',True),('bad-audio',['--inspect-audio-stdin'],b'not wave','wav','audio-decode',False),('bad-image',['--inspect-model-image-stdin'],png[:-4],'png','model-image-decode',False),('bad-glb',['--inspect-static-glb-stdin'],b'not glb','glb','glb-decode',False)]
sources=[Path(__file__),ROOT/'docs/design/R17-PLAYER-RESOURCE-DECODE-COST-v1.json',ROOT/'Cargo.toml',ROOT/'Cargo.lock',ROOT/'crates/player/Cargo.toml',*sorted((ROOT/'crates/player/src').rglob('*.rs'))]
inputs=out/'inputs';inputs.mkdir();bindings={};snapshots={}
for i,p in enumerate(sources):
 dest=inputs/f'{i:04}';dest.write_bytes(p.read_bytes());bindings[str(p)]=sha(p);snapshots[str(p)]=str(dest.relative_to(out))
original_binary=sha(binary);rows=[]
for name,args,data,suffix,phase,success in jobs:
 source=out/(name+'.'+suffix);source.write_bytes(data);metadata={'id':'resource:'+name,'path':'assets/'+source.name,'sha256':sha(source)}
 plain=subprocess.run([str(binary),*args],input=data,capture_output=True,timeout=30)
 selected=subprocess.run([str(binary),*args,'--observe-resource-decode-v1',json.dumps(metadata,separators=(',',':'))],input=data,capture_output=True,timeout=30)
 row={'id':name,'args':args,'source':str(source),'metadata':metadata,'expectedPhase':phase,'expectedSuccess':success,'plain':{'exitCode':plain.returncode,'stdout':plain.stdout.decode(),'stderr':plain.stderr.decode()},'selected':{'exitCode':selected.returncode,'stdout':selected.stdout.decode(),'stderr':selected.stderr.decode()}}
 try:
  assert (plain.returncode==0)==success,'Invalid baseline fixture'
  report=json.loads(selected.stdout);row['report']=report
  assert report['version']=='native-resource-decode-inspection/1'
  assert report['succeeded']==success and report['qualification']=='NOT_EVALUATED'
  assert selected.returncode==plain.returncode and selected.stderr==plain.stderr
  if success:assert report['inspection']==json.loads(plain.stdout)
  else:assert report['inspection'] is None and report['error']
  records=report['cost']['records'];assert any(r['phase']==phase for r in records)
  assert all(r['resource']==metadata and r['elapsedMs']>=0 for r in records)
  if name=='glb':
   assert len(records)==2 and records[0]['phase']=='model-image-decode' and records[0]['nestingDepth']==1 and records[1]['nestingDepth']==0
   assert records[1]['elapsedMs']>=records[0]['elapsedMs']
  if not success:assert records[-1]['succeeded'] is False and records[-1]['outputPayloadBytes'] is None
  row['status']='PASS'
 except (AssertionError,KeyError,ValueError) as err:row['status']='FAIL';row['failure']=str(err)
 rows.append(row)
assert sha(binary)==original_binary
for p,h in bindings.items():assert sha(p)==h
result={'identity':'r17-player-decode-cost-probe/1','status':'PASS' if all(r['status']=='PASS' for r in rows) else 'FAIL','cases':rows,'binary':str(binary),'binarySha256':original_binary,'hashes':bindings,'sourceSnapshots':snapshots,'artifacts':{str(p):sha(p) for p in out.iterdir() if p.is_file()},'qualification':'NOT_RUN','formalAdmission':False}
path=out/'result.json';path.write_text(json.dumps(result,indent=2)+'\n');print(json.dumps({'path':str(path),'status':result['status'],'passed':sum(r['status']=='PASS' for r in rows),'total':len(rows)}));sys.exit(0 if result['status']=='PASS' else 1)
