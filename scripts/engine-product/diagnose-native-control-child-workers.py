"""Extend the retained isolate diagnostic only with missing child observations."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
base = ROOT / 'scripts/engine-product/diagnose-native-control-isolates.py'
helper = ROOT / 'scripts/engine-product/native-control-child-workers.mjs'
contract = ROOT / 'docs/development/contracts/N08-NATIVE-CONTROL-CHILD-WORKERS.json'
preflight_path = Path(sys.argv[1]).resolve()
preflight = read(preflight_path)
assert preflight['status'] == 'PASS' and len(preflight['cases']) == 1
assert preflight['cases'][0]['status'] == 'PASS'
assert preflight['scope'] == 'DIAGNOSTIC_OBSERVER_PREFLIGHT_ONLY'
for field in ['failures', 'skips', 'changedInputs']:
    assert preflight[field] == []
for p, h in {**preflight['hashes'], **preflight['artifactHashes']}.items():
    assert sha(p) == h, p
method = Path(tempfile.mkdtemp(prefix='native-control-child-method-', dir=ROOT/'artifacts/engine-product/N08'))
source = original = base.read_text(encoding='utf8')
edits = []
def change(before, after):
    global source
    assert source.count(before) == 1, before
    source = source.replace(before, after)
    edits.append(dict(before=before, after=after))
change('ROOT=Path(__file__).resolve().parents[2]', 'ROOT=Path('+repr(str(ROOT))+')')
change("prefix='native-control-attribution-'", "prefix='native-control-child-attribution-'")
addition = [
    ("const limits=contract.limits,session=new Session();session.connect();", "const childObserver=startChildWorkerObservation(out,JSON.parse(readFileSync("+json.dumps(str(contract))+",'utf8')).limits);\n const limits=contract.limits,session=new Session();session.connect();"),
    ("pending=pending.then(()=>profile(e))", "pending=pending.then(async()=>{await childObserver.sample(e);await profile(e);})"),
    ("session.disconnect();\n  writeFileSync", "await childObserver.stop();\n  session.disconnect();\n  writeFileSync"),
]
needle = 'specialize(old_preload,preload,['
change(needle, needle + '\n' + ''.join('    '+repr(pair)+',\n' for pair in addition))
needle = 'prefix=(\'import \'+json.dumps(preload.as_uri())+\';\\n\').encode(\'utf8\')'
insert = "child_prefix='import {startChildWorkerObservation} from '+json.dumps("+repr(helper.as_uri())+")+ ';\\n'\npreload.write_text(child_prefix+preload.read_text(encoding='utf8'),encoding='utf8',newline='\\n')\nmethods[-1].update(extraPrefix=child_prefix,generatedSha256=sha(preload))\n"
change(needle, insert+needle)
# The extra import is explicitly recorded, rather than hidden in the reversible base transform.
change("baseline=contract['baseline'],qualification='NOT_RUN'", "baseline=contract['baseline'],childObserver="+repr(str(helper))+",childContract="+repr(str(contract))+",qualification='NOT_RUN'")
extra_inputs = [base, helper, contract, preflight_path, Path(__file__).resolve(), ROOT/'studio/workspace/workspace-write-lock.ts', ROOT/'studio/workspace/workspace-write-lock-worker.ts', ROOT/'studio/server/engine-mcp-server.ts', ROOT/'node_modules/@types/node/worker_threads.d.ts']
change('files=[Path(__file__).resolve(),', 'files=['+','.join('Path('+repr(str(p))+')' for p in extra_inputs)+',Path(__file__).resolve(),')
needle = "changed=[p for p,h in hashes.items() if sha(p)!=h]"
insert = '''child_reports=[read(p) for p in controls.glob('*/child-workers.json')]
if len(child_reports)!=2:errors.append('CHILD_PARENT_COVERAGE')
for report in child_reports:
    if report['status']!='RECORDED_DIAGNOSTIC':errors.append('CHILD_OBSERVATION_INCOMPLETE')
    if report['created']!=1:errors.append('CHILD_CREATION_TOPOLOGY')
    boundaries={(r['label'].get('direction'),r['label'].get('boundary'),r['label'].get('block')) for r in report['rows'] if r['kind']=='sample'}
    expected={(direction,boundary,block) for direction in ['forward','restore'] for boundary,block in [('begin',0),('end',0),('end',1),('end',2)]}
    if not expected.issubset(boundaries):errors.append('CHILD_BOUNDARY_COVERAGE:'+str(report['parentThreadId']))
'''
change(needle, insert+needle)
change('diagnostics=reports,changedInputs=changed', 'diagnostics=reports,childWorkers=child_reports,childContract='+repr(str(contract))+',changedInputs=changed')
reverse = source
for edit in reversed(edits):
    assert reverse.count(edit['after']) == 1
    reverse = reverse.replace(edit['after'], edit['before'])
assert reverse == original
driver = method/'driver.py'
driver.write_text(source, encoding='utf8', newline='\n')
compile(source, str(driver), 'exec')
(method/'method.json').write_text(json.dumps(dict(identity='native-control-child-diagnostic-method/1', original=str(base), originalSha256=sha(base), generated=str(driver), generatedSha256=sha(driver), edits=edits, qualification='NOT_RUN'), indent=2), encoding='utf8')
print(json.dumps(dict(method=str(method/'method.json'), status='PREPARED_NOT_QUALIFIED')), flush=True)
run = subprocess.Popen([sys.executable, '-X', 'utf8', str(driver)], cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding='utf8', creationflags=subprocess.CREATE_NO_WINDOW)
with (method/'output.txt').open('w', encoding='utf8') as log:
    for line in run.stdout:
        log.write(line); log.flush(); print(line, end='', flush=True)
code = run.wait()
(method/'process.json').write_text(json.dumps(dict(exit=code, qualification='NOT_RUN'), indent=2), encoding='utf8')
sys.exit(code)
