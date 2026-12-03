"""Default release-bootstrap layout; current Studio resources, no installation."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
out = Path(tempfile.mkdtemp(prefix='desktop-startup-method-', dir=ROOT/'artifacts/engine-product/N08'))
def failed(kind, value, trace):
    (out/'failure.json').write_text(json.dumps(dict(status='FAIL', error=''.join(traceback.format_exception(kind,value,trace))),indent=2),encoding='utf8')
    sys.__excepthook__(kind,value,trace)
sys.excepthook = failed
original_path = ROOT/'scripts/engine-product/check-studio-startup-workbench.py'
original = original_path.read_text(encoding='utf8')
source, edits = original, []
def change(before, after):
    global source
    assert source.count(before) == 1, before
    source = source.replace(before, after)
    edits.append(dict(before=before, after=after))
change('ROOT = Path(__file__).resolve().parents[2]', 'ROOT = Path('+repr(str(ROOT))+')')
change("prefix='startup-workbench-'", "prefix='desktop-startup-workbench-'")
change("entry = Path(method['entry'])", r'''
entry = Path(method['entry'])
import os
def link_tree(source, target):
    target.mkdir(parents=True, exist_ok=True)
    for p in source.iterdir():
        if p.name == 'default_app.asar': continue
        q = target/p.name
        if p.is_dir(): link_tree(p,q)
        else: os.link(p,q)
layout = out/'desktop-layout'
link_tree(Path(candidate['electron']).parent,layout)
layout_result = subprocess.run([candidate['node'],'--input-type=module','-e',
    'import {prepareStudioBootstrap} from '+json.dumps((ROOT/'scripts/studio-startup-layout.mjs').as_uri())+';console.log(JSON.stringify(prepareStudioBootstrap(process.argv[1],process.argv[2])));',
    str(layout),build['releaseExecutable']],cwd=ROOT,check=True,capture_output=True,text=True,encoding='utf8')
desktop = json.loads(layout_result.stdout)
app_root = layout/'resources/app'
for name in ['assets','dist','schemas','templates','third-party']:
    link_tree(Path(candidate['appRoot'])/name,app_root/name)
link_tree(ROOT/'node_modules/typescript',app_root/'node_modules/typescript')
(app_root/'bin').mkdir()
for name in ['game-runtime','ai-game-player','ui-runtime-v2','studio-host-clock','studio-compute-guard','kernelctl','aigame-mcp']:
    native=ROOT/'target/debug'/(name+'.exe')
    method['hashes'][str(native)]=sha(native)
    os.link(native,app_root/'bin'/native.name)
host_path = ROOT/'scripts/engine-product/studio-observer-isolate-main.mjs'
host = host_path.read_text(encoding='utf8')
host_edits = [
    ('process.env.AIGAME_STUDIO_ROOT = appRoot;', 'delete process.env.AIGAME_STUDIO_ROOT;'),
    ('process.env.AIGAME_STUDIO_UI2_GATE_PROJECT = root; delete process.env.AIGAME_STUDIO_OPEN_PROJECT;', 'delete process.env.AIGAME_STUDIO_UI2_GATE_PROJECT; process.env.AIGAME_STUDIO_OPEN_PROJECT = root;'),
    ("assert(!win, 'OBSERVER_UNEXPECTED_WINDOW'); win = window;", "assert(!win, 'OBSERVER_UNEXPECTED_WINDOW'); win = window; win.setFocusable(false);")]
for before,after in host_edits:
    assert host.count(before)==1,before
    host=host.replace(before,after)
desktop_host=out/'desktop-host.mjs';desktop_host.write_text(host,encoding='utf8')
job_path=out/'job.json';job=read(job_path);job['appRoot']=str(app_root)
job_path.write_text(json.dumps(job,indent=2),encoding='utf8')
prior_entry=entry.read_text(encoding='utf8')
old_host=json.dumps(host_path.as_uri())
assert prior_entry.count(old_host)==1
entry.write_text(prior_entry.replace(old_host,json.dumps(desktop_host.as_uri())),encoding='utf8')
(app_root/'package.json').write_text(json.dumps(dict(name='studio-desktop-journey',type='module',main='desktop-entry.mjs')),encoding='utf8')
(app_root/'desktop-entry.mjs').write_text('await import('+json.dumps(entry.as_uri())+');\n',encoding='utf8')
for p in [job_path,desktop_host,*[p for p in layout.rglob('*') if p.is_file()]]:
    method['hashes'][str(p)]=sha(p)
for p in [host_path,ROOT/'scripts/studio-startup-layout.mjs',ROOT/'docs/development/contracts/N08-STUDIO-DESKTOP-STARTUP-JOURNEY.md']:
    method['hashes'][str(p)]=sha(p)
method['desktopSpecialization']=dict(host=str(host_path),hostSha256=sha(host_path),edits=host_edits,generated=str(desktop_host),generatedSha256=sha(desktop_host),appRoot=str(app_root),copilot='MISSING_VENDOR_NOT_ACCEPTANCE')
method['electron']=desktop['runtime'];method['appRoot']=str(app_root)
'''.strip())
change('flags:app.commandLine', 'isPackaged:app.isPackaged,executable:process.execPath,resourcesPath:process.resourcesPath,flags:app.commandLine')
change("'studio-startup-workbench', 'ACTUAL_BOOTSTRAP_WORKBENCH_FUNCTIONAL_NOT_MEMORY_QUALIFICATION'", "'studio-desktop-startup', 'DEFAULT_RELEASE_BOOTSTRAP_PACKAGED_WORKBENCH_NOT_RELEASE_OR_MEMORY_QUALIFICATION'")
change("spawn(method.bootstrap, ['--development',method.electron,method.entry],", "spawn(method.bootstrap, [],")
change("assert.equal(startup.flags,'--max-semi-space-size=4');", "assert.equal(startup.isPackaged,true);assert.equal(startup.executable,method.electron);assert.equal(startup.resourcesPath,join(method.appRoot,'..'));assert.equal(startup.flags,'--max-semi-space-size=4');")
change("method['bootstrap']=build['executable']", "method['bootstrap']=desktop['launcher']")
change("method_path.write_text(json.dumps(method,indent=2),encoding='utf8')", """for p in [Path(__file__).resolve(), ROOT/'scripts/engine-product/check-studio-desktop-startup.py', ROOT/'scripts/engine-product/check-studio-startup-workbench.py']:
    method['hashes'][str(p)]=sha(p)
method_path.write_text(json.dumps(method,indent=2),encoding='utf8')""")
reverse=source
for edit in reversed(edits):
    assert reverse.count(edit['after'])==1
    reverse=reverse.replace(edit['after'],edit['before'])
assert reverse==original
entry=out/'run.py';entry.write_text(source,encoding='utf8')
(out/'method.json').write_text(json.dumps(dict(identity='studio-desktop-startup-method/1',original=str(original_path),originalSha256=sha(original_path),generated=str(entry),generatedSha256=sha(entry),edits=edits,qualification='NOT_RUN'),indent=2),encoding='utf8')
run=subprocess.run([sys.executable,'-X','utf8',str(entry),*sys.argv[1:]],cwd=ROOT,capture_output=True,text=True,encoding='utf8',errors='replace',creationflags=subprocess.CREATE_NO_WINDOW)
(out/'process.json').write_text(json.dumps(dict(exit=run.returncode,stdout=run.stdout,stderr=run.stderr),indent=2),encoding='utf8')
print(run.stdout);print(run.stderr,file=sys.stderr);print(json.dumps(dict(method=str(out/'method.json'),exit=run.returncode)))
sys.exit(run.returncode)
