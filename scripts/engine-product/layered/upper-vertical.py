"""Bind the actual Studio/Player scene vertical to native, Host, SDK and template sources."""
import json, subprocess, argparse
from sources import ROOT, native_sources, host_sources, sha, write_new
p=argparse.ArgumentParser();p.add_argument('attempt');a=p.parse_args()
base=ROOT/'artifacts/engine-product/N11';out=base/('upper-vertical-bound-'+a.attempt);out.mkdir(exist_ok=False)
templates=['templates/sdk/template.json','templates/sdk/AGENTS.fragment.md','templates/sdk/files/.agents/skills/author-gameplay-feature/SKILL.md','templates/sdk/files/.agents/skills/author-gameplay-feature/references/scene-composition.md']
def sources():return dict(native=native_sources(),host=host_sources(),templates={p:sha(ROOT/p) for p in templates},script=sha(ROOT/'scripts/engine-product/layered/upper-vertical.ts'))
before=sources();write_new(out/'before.json',before)
args=['node','scripts/engine-product/layered/upper-vertical.ts',str(base/'build-ordinary-upper-final-01/binding.json'),str(base/'build-runtime-upper-final-01/binding.json')]
with (out/'run.log').open('w',encoding='utf8') as log:
 result=subprocess.run(args,cwd=ROOT,stdout=log,stderr=subprocess.STDOUT,timeout=240)
after=sources();write_new(out/'after.json',after)
receipt=dict(exit=result.returncode,sourcesUnchanged=before==after,command=args)
lines=(out/'run.log').read_text(encoding='utf8').splitlines()
for line in reversed(lines):
 try:
  value=json.loads(line)
  if value.get('output'):receipt['result']=str((ROOT/value['output']/'result.json').relative_to(ROOT)).replace('\\','/');break
 except (ValueError,AttributeError):pass
write_new(out/'terminal.json',receipt)
assert result.returncode==0 and before==after,receipt
assert json.loads((ROOT/receipt['result']).read_bytes())['status']=='PASS'
print(json.dumps(receipt))
