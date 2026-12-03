"""Check every original Rust test assertion after relocation, without running modules."""
from pathlib import Path
import re,json,hashlib,sys
root=Path(__file__).resolve().parents[2]
def endblock(s,pos):
 depth=0;i=pos
 while i<len(s):
  if s.startswith('//',i):j=s.find('\n',i);i=j if j>=0 else len(s);continue
  if s.startswith('/*',i):
   n=1;i+=2
   while n:
    if s.startswith('/*',i):n+=1;i+=2
    elif s.startswith('*/',i):n-=1;i+=2
    else:i+=1
   continue
  raw=re.match(r'r(#+)?"',s[i:])
  if raw:
   stop='"'+(raw.group(1) or '');j=s.index(stop,i+len(raw.group(0)));i=j+len(stop);continue
  if s[i]=='"':
   i+=1
   while i<len(s):
    if s[i]=='\\':i+=2
    elif s[i]=='"':i+=1;break
    else:i+=1
   continue
  char=re.match(r"'(?:\\.|[^'\\\n])'",s[i:])
  if char:i+=len(char.group(0));continue
  if s[i]=='{':depth+=1
  if s[i]=='}':
   depth-=1
   if depth==0:return i+1
  i+=1
 raise Exception('unclosed')
mapping=json.loads((root/'docs/design/R10-TEST-RECONCILIATION.json').read_text(encoding='utf-8'))
routes={m['origin']:m['current'] for m in json.loads((root/'docs/design/R10-SOURCE-RELOCATIONS.json').read_text(encoding='utf-8'))['moves']}
def current(p):
 seen=set()
 while p in routes and p not in seen:seen.add(p);p=routes[p]
 return p
def tokens(source):
 out=[];i=0
 while i<len(source):
  if source[i].isspace():i+=1;continue
  if source.startswith('//',i):j=source.find('\n',i);i=j if j>=0 else len(source);continue
  if source.startswith('/*',i):
   n=1;i+=2
   while n:
    if source.startswith('/*',i):n+=1;i+=2
    elif source.startswith('*/',i):n-=1;i+=2
    else:i+=1
   continue
  raw=re.match(r'(?:b)?r(#+)?"',source[i:])
  if raw:
   end='"'+(raw[1] or '');j=source.index(end,i+len(raw[0]))+len(end);out.append(source[i:j]);i=j;continue
  quoted=re.match(r'(?:b)?"(?:\\.|[^"\\])*"|(?:b)?\'(?:\\.|[^\'\\\n])\'',source[i:],re.S)
  if quoted:out.append(quoted[0]);i+=len(quoted[0]);continue
  word=re.match(r'[A-Za-z_][A-Za-z_0-9]*|[0-9]+(?:\.[0-9]+)?',source[i:])
  if word:out.append(word[0]);i+=len(word[0]);continue
  out.append(source[i]);i+=1
 return out
def functions(path,source):
 out={};occ={}
 pattern=r'#\[test\]\s*(?:#\[[^\]]*\]\s*)*(?:pub\s+)?(?:async\s+)?fn\s+(\w+)'
 for m in re.finditer(pattern,source):
  name=m[1];occ[name]=occ.get(name,0)+1;start=source.index('{',m.end());end=endblock(source,start)
  out[f'{path}::{name}::{occ[name]}']=source[start:end]
 return out
def assertions(body):
 tok=tokens(body);out=[];i=0
 while i<len(tok)-2:
  if tok[i] in ['assert','assert_eq','assert_ne','debug_assert','debug_assert_eq','debug_assert_ne'] and tok[i+1]=='!':
   start=i;depth=0;i+=2
   while i<len(tok):
    if tok[i] in ['(','[','{']:depth+=1
    if tok[i] in [')',']','}']:
     depth-=1
     if depth==0:break
    i+=1
   # Trailing commas are formatting; commas between arguments remain significant.
   segment=tok[start:i+1];segment=[t for j,t in enumerate(segment) if not(t==',' and j+1<len(segment) and segment[j+1] in [')',']','}'])]
   out.append(segment)
  i+=1
 return out
before={};after={};results=[];failures=[]
for entry in mapping['mapping']:
 if entry['sourceKind']!='rust-test-declaration':continue
 origin=entry['originId'];oldpath=origin.split('::')[0];path=entry['currentPath']
 if oldpath not in before:before[oldpath]=functions(oldpath,(root/'artifacts/r10-architecture/test-source-before'/oldpath).read_text(encoding='utf-8'))
 if path not in after:after[path]=functions(path,(root/path).read_text(encoding='utf-8'))
 a=assertions(before[oldpath][origin]);b=assertions(after[path][entry['currentId']])
 passed=a==b
 result={'originId':origin,'currentId':entry['currentId'],'assertions':len(a),'status':'PASS' if passed else 'FAIL','beforeHash':hashlib.sha256(json.dumps(a).encode()).hexdigest(),'afterHash':hashlib.sha256(json.dumps(b).encode()).hexdigest()}
 results.append(result)
 if not passed:failures.append({**result,'before':a,'after':b})
report={'identity':'r10-architecture/1','status':'PASS' if not failures else 'FAIL','tests':len(results),'assertions':sum(r['assertions'] for r in results),'cases':results,'failures':failures,'sourceHashes':{p:hashlib.sha256((root/p).read_bytes()).hexdigest() for p in after},'scope':'Original test-body Rust macros unchanged; this is source preservation, not runtime execution.'}
(root/'docs/design/R10-RUST-ASSERTION-PRESERVATION.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps({'tests':len(results),'assertions':report['assertions'],'failures':len(failures)}));sys.exit(bool(failures))
