"""Compare transferred production algorithms against the frozen working tree."""
from pathlib import Path
import zipfile,json,re,hashlib,argparse
from sources import ROOT,write_new,sha
p=argparse.ArgumentParser();p.add_argument('attempt');a=p.parse_args()
out=ROOT/('artifacts/engine-product/N11/storage-algorithms-'+a.attempt);out.mkdir(exist_ok=False)
z=zipfile.ZipFile(ROOT/'artifacts/engine-product/N11/storage-before-01/source.zip')
token=re.compile(r'//[^\n]*|/\*[\s\S]*?\*/|b?"(?:\\.|[^"\\])*"|\'[A-Za-z_]+|[A-Za-z_][A-Za-z_0-9]*|[^\s]',re.M)
def tokens(s):return [m[0] for m in token.finditer(s) if not m[0].startswith(('//','/*'))]
def body(s,name):
 t=tokens(s);i=next(i for i in range(len(t)-1) if t[i]=='fn' and t[i+1]==name);i=t.index('{',i);depth=0
 for j in range(i,len(t)):
  if t[j]=='{':depth+=1
  elif t[j]=='}':depth-=1
  if not depth:return t[i:j+1]
 raise AssertionError(name)
def norm(t):
 s=' '.join(t).replace(' : : ','::')
 s=s.replace('::< C >','').replace('C::restore_mark','restore_profile::mark').replace('C::restore_accumulate','restore_profile::accumulate')
 s=s.replace('C::save_mark','mark').replace('crate::native_save_profile::mark','mark').replace('crate::native_save_profile::Stage','Stage')
 s=s.replace('use crate::native_save_profile::{ Stage , mark } ; ','')
 s=s.replace('crate::inspection::check','tests::check').replace('# [ cfg ( any ( test , feature = "inspection" ) ) ]','# [ cfg ( test ) ]')
 s=s.replace('job . execute','job . run').replace('::< W >','::< Work >')
 s=re.sub(r' , (?=[)\]])',' ',s)
 return s
pairs=[
 ('crates/player/src/storage/files.rs','crates/servers/storage/src/container.rs', ['valid_id','hash','hash_format','encode_envelope','encode_format','valid_request_identity','default_root','slot_path','write','read_envelope','read','execute']),
 ('crates/player/src/storage/files/partitions.rs','crates/servers/storage/src/container/partitions.rs',['directory','digest','hash_id','runtime_save','is_partitioned','install_regions','regions','references','live_bytes','load','manifest','externalize','hydrate','reclaim']),
 ('crates/player/src/storage/io.rs','crates/servers/storage/src/server.rs',['start','submit','poll','close','drop']),
 ('crates/player/src/storage/mod.rs','crates/servers/storage/src/receipts.rs',['record','find']),
 ('crates/engine-runtime/src/session/persistence.rs','crates/engine-runtime/src/session/persistence.rs',['pending_persistence_requests','accept_persistence_input','take_persistence_trace','capture_save']),
 ('crates/engine-runtime/src/session/persistence.rs','crates/engine-runtime/src/persistence/mod.rs',['cancel_pending_external_requests']),
]
rows=[];differences=[]
for old,new,names in pairs:
 before=z.read(old).decode('utf8');after=(ROOT/new).read_text(encoding='utf8')
 for name in names:
  b=norm(body(before,name));c=norm(body(after,name));same=b==c
  rows.append(dict(before=old,after=new,function=name,sameNormalizedBody=same,beforeSha256=hashlib.sha256(b.encode()).hexdigest(),afterSha256=hashlib.sha256(c.encode()).hexdigest()))
  if not same:differences.append(dict(function=name,before=b,after=c))
write_new(out/'result.json',dict(status='PASS' if not differences else 'FAIL',scope='Function bodies only. Normalizes static Context dispatch, profile callbacks, test feature gating and generic job method naming; signatures and Host/Runtime semantic split are reviewed separately.',functions=rows,differences=differences,sourceHashes={n:sha(ROOT/n) for _,n,_ in pairs}))
print('algorithm bodies',len(rows),'differences',[d['function'] for d in differences]);assert not differences
