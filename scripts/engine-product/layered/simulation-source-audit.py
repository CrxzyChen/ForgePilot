"""Compare N11-03 against its frozen source bytes, not Git HEAD or renamed tests."""
import json,re,zipfile,sys
from pathlib import Path
from sources import ROOT,native_sources,sha,write_new

assert len(sys.argv)==2 and re.fullmatch('[a-z0-9-]+',sys.argv[1])
out=ROOT/('artifacts/engine-product/N11/simulation-source-audit-'+sys.argv[1])
out.mkdir(exist_ok=False)
moves=json.loads((ROOT/'artifacts/engine-product/N11/simulation-moves-01.json').read_bytes())['moves']
def relocated(path):
 for move in moves:
  if path==move['from'] or path.startswith(move['from']+'/'):
   return move['to']+path[len(move['from']):]
 return path
renames=dict(zip(
 'PhysicsDriver Driver2 Driver3 NavigationDriver AnimationClockDriver AudioDriver DriverCheckpoint DriverMetadata DriverDefinition ControllerDriver RootDriver ActionDriver DeformationDriver EventDriver driver physics_tick navigation_tick animation_clock audio_control'.split(),
 'PhysicsSystem PhysicsSystem2 PhysicsSystem3 NavigationSystem AnimationSystem AudioSystem SystemCheckpoint SystemMetadata SystemDefinition ControllerSystem RootSystem ActionSystem DeformationSystem EventSystem physics_system physics navigation animation audio'.split()))
# Strings/raw strings/comments are atomic. Preserve literal tokens exactly.
token=re.compile(r'//[^\n]*|/\*[\s\S]*?\*/|(?:br|r)(?P<hashes>\#*)"[\s\S]*?"(?P=hashes)|b?"(?:\\.|[^"\\])*"|b?\'(?:\\.|[^\'\\])\'|[A-Za-z_][A-Za-z_0-9]*|[^\s]',re.MULTILINE)
def tokens(source):
 # Rust normalizes CRLF before tokenizing source (including raw strings).
 return [m.group() for m in token.finditer(source.replace('\r\n','\n')) if not m.group().startswith(('//','/*'))]
def normalized(items):
 return [ ('systems' if t=='backends' and i and items[i-1]=='.' else renames.get(t,t)) for i,t in enumerate(items)]
def assertions(items):
 found=[]
 for i,t in enumerate(items[:-2]):
  if re.fullmatch(r'(?:debug_)?assert\w*',t) and items[i+1]=='!' and items[i+2] in '({[':
   depth=0
   for j in range(i+2,len(items)):
    if items[j] in ('(','{','['):depth+=1
    elif items[j] in (')','}',']'):depth-=1
    if depth==0:
     found.append(normalized(items[i:j+1]));break
   else:raise AssertionError('Unterminated assertion')
 return found
def literals(items):
 return [t for t in items if t.startswith(('"','b"','r"','br"','r#','br#',"'","b'")) and len(t)>1]

rows=[]; current=native_sources()
with zipfile.ZipFile(ROOT/'artifacts/engine-product/N11/simulation-before-01/source.zip') as z:
 assert z.read('Cargo.lock')==(ROOT/'Cargo.lock').read_bytes()
 for old in z.namelist():
  if not old.startswith('crates/') or not old.endswith('.rs'):continue
  new=relocated(old); a=z.read(old); b=(ROOT/new).read_bytes()
  before=tokens(a.decode('utf8')); after=tokens(b.decode('utf8'))
  assert assertions(before)==assertions(after),('Changed assertion',old,new)
  assert literals(before)==literals(after),('Changed Rust literal',old,new)
  if old.startswith(('crates/physics/','crates/navigation/','crates/animation/')):
   assert before==after,('Changed Server algorithm/test tokens',old,new)
  rows.append({'before':old,'after':new,'moved':old!=new,'changed':a!=b,'assertions':len(assertions(before)),'beforeSha256':__import__('hashlib').sha256(a).hexdigest(),'afterSha256':sha(ROOT/new)})
for move in moves:assert not (ROOT/move['from']).exists(),move
write_new(out/'files.json',rows)
write_new(out/'sources.json',current)
write_new(out/'result.json',{'status':'PASS','files':len(rows),'moved':sum(r['moved'] for r in rows),'assertions':sum(r['assertions'] for r in rows),'unchangedRustLiterals':True,'unchangedServerAlgorithmAndTestTokens':True,'unchangedCargoLock':True,'retiredMoves':moves,'scope':'Frozen pre-migration bytes; lexical Rust assertion comparison allows only explicit internal identifier/field renames. Actual tests and replay separately establish behavior.','scriptSha256':sha(__file__)})
print(json.dumps({'status':'PASS','files':len(rows),'moved':sum(r['moved'] for r in rows),'assertions':sum(r['assertions'] for r in rows)}))
