"""Correct the actor's control-owner/runtime-session conflation; retain v1 evidence."""
from pathlib import Path

actor = Path('scripts/engine/check-r17-controller-gpu-diagnostics.py')
source = actor.read_text(encoding='utf-8')
old = "assert data['source']['session']==owner and data['source']['revision'] and data['source']['scene'].startswith('scene:')"
new = "package=json.loads(Path(fixture['package']).read_text());native=package['runtime']['native']\n    assert data['source']['session']==gpu[0]['sourceSession'] and data['source']['revision']==native['program']['project_revision'] and data['source']['scene']==package['scene']['id']\n    expected_parts=[{k:p[k] for k in ['resource','sourceHash','skinId','animationPath','animationHash']} for p in native['controller']['catalog']['parts']]\n    assert data['resources']['parts']==expected_parts\n    for part in expected_parts:\n     address=next(r for r in native['resources'] if r['id']==part['resource'])\n     assert sha(Path(fixture['root'])/address['projectPath'])==part['sourceHash']"
assert source.count(old) == 1
source = source.replace(old, new)
anchor = "   if fixture['id']!='controller-full-models':"
assert source.count(anchor) == 1
source = source.replace(anchor, "   assert reply['owner']==owner and reply['requestId']==f'controller:{index}' and reply['protocol']=='native-player-control/6'\n" + anchor)
source = source.replace('r17-controller-gpu-diagnostics-probe/1', 'r17-controller-gpu-diagnostics-probe/2')
source = source.replace("'inputs=[original,Path(__file__),'", "'inputs=[actor,original,*sorted(Path(\"crates\").rglob(\"*.wgsl\")),Path(__file__),'")
exec(compile(source, str(actor), 'exec'))
