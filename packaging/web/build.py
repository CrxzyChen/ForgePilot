"""Reproducible bounded reactor. Keep third-party C++ functions internal; only
the reviewed Player ABI and memory are exported. No body/import is rewritten."""
from pathlib import Path
import os,sys,json,argparse,subprocess,hashlib
ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/'scripts/engine-product/layered'))
from sources import native_sources,write_new,sha
EXPORTS={'memory','web_input','web_call','web_tick','web_pending','web_output','web_output_len','web_frame','web_frame_len'}
def leb(n):
 b=bytearray()
 while True:
  v=n&127;n>>=7;b.append(v|(128 if n else 0))
  if not n:return bytes(b)
def number(b,pos):
 n=0
 for shift in range(0,35,7):
  v=b[pos];pos+=1;n|=(v&127)<<shift
  if not v&128:return n,pos
 raise ValueError('WASM_LEB_LIMIT')
def restrict_exports(data):
 assert data[:8]==b'\x00asm\x01\x00\x00\x00';out=bytearray(data[:8]);pos=8;kept=[];removed=[]
 while pos<len(data):
  kind=data[pos];pos+=1;size,start=number(data,pos);end=start+size;assert end<=len(data);body=data[start:end];pos=end
  if kind==7:
   count,cursor=number(body,0);entries=[]
   for _ in range(count):
    first=cursor;length,cursor=number(body,cursor);name=body[cursor:cursor+length].decode();cursor+=length;cursor+=1;_,cursor=number(body,cursor)
    if name in EXPORTS:entries.append(body[first:cursor]);kept.append(name)
    else:removed.append(name)
   assert cursor==len(body);body=leb(len(entries))+b''.join(entries)
  out.append(kind);out.extend(leb(len(body)));out.extend(body)
 assert set(kept)==EXPORTS and len(kept)==len(EXPORTS)
 return bytes(out),removed
def main():
 p=argparse.ArgumentParser();p.add_argument('--wasi-sdk',required=True);p.add_argument('--attempt',required=True);a=p.parse_args()
 assert a.attempt and all(c.islower()or c.isdigit()or c=='-'for c in a.attempt)
 out=ROOT/'artifacts/engine-product/N13'/('web-build-'+a.attempt);out.mkdir(parents=True,exist_ok=False)
 sdk=Path(a.wasi_sdk).resolve();suffix='.exe'if os.name=='nt'else''
 before=native_sources();write_new(out/'sources.json',before)
 env=os.environ.copy();env.update(WASI_SDK=str(sdk),WASI_SDK_PATH=str(sdk),WASI_SYSROOT=str(sdk/'share/wasi-sysroot'),CC_wasm32_wasip1=str(sdk/'bin'/('clang'+suffix)),CXX_wasm32_wasip1=str(sdk/'bin'/('clang++'+suffix)),AR_wasm32_wasip1=str(sdk/'bin'/('llvm-ar'+suffix)),RUSTFLAGS='-C link-arg=--max-memory=268435456')
 cmd=['cargo','build','--locked','--release','-p','ai-game-player-web-entry','--target','wasm32-wasip1']
 with (out/'build.log').open('x',encoding='utf8')as f:code=subprocess.call(cmd,cwd=ROOT,env=env,stdout=f,stderr=subprocess.STDOUT)
 after=native_sources();terminal={'exit':code,'sourcesUnchanged':before==after,'changedInputs':[k for k in before.keys()|after.keys()if before.get(k)!=after.get(k)]};write_new(out/'terminal.json',terminal)
 if code or before!=after:raise SystemExit(1)
 raw=ROOT/'target/wasm32-wasip1/release/aigame_web.wasm';data,removed=restrict_exports(raw.read_bytes());(out/'aigame_web.wasm').write_bytes(data)
 write_new(out/'binding.json',{'version':'web-wasi-build/1','status':'PASS_BUILD_ONLY','sources':before,'binary':'aigame_web.wasm','sha256':sha(out/'aigame_web.wasm'),'rawSha256':sha(raw),'bytes':len(data),'removedExports':removed,'exports':sorted(EXPORTS),'command':cmd,'rustflags':env['RUSTFLAGS'],'buildScriptSha256':sha(__file__),'clangSha256':sha(sdk/'bin'/('clang'+suffix)),'rustc':subprocess.check_output(['rustc','-Vv'],text=True),'terminal':terminal})
 print(out/'binding.json')
if __name__=='__main__':main()
