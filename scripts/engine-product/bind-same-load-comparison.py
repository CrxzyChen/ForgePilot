"""Bind identical source content and actual build receipts before timing either host."""
import hashlib
import json
import copy
import re
from pathlib import Path
import sys
import tempfile

root = Path.cwd()
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8-sig'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
player = Path(sys.argv[1]).resolve()
studio_path = Path(sys.argv[2]).resolve()
studio = read(studio_path)
baseline = read(player/'baseline.json')
contract_path = root/'docs/development/contracts/N08-SAME-LOAD-COMPARISON.json'
contract = read(contract_path)
source = read(root/contract['fixture']['contract'])['source']
assert sha(source['path']) == source['sha256']
selected = next(r for r in read(source['path']) if r['id']=='mixed')
bindings = {}
for relative, digest in selected['completedSource'].items():
    for folder in [selected['root'], baseline['project'], studio['project']]:
        path = Path(folder)/relative
        assert sha(path) == digest, str(path)
        bindings[str(path)] = digest
manifest = read(Path(baseline['project'])/'scripts/runtime.json')
package = read(baseline['package']['path'])
source_scene = read(Path(baseline['project'])/manifest['scene'])
# The ordinary compiler attaches the selected controller's render bindings to parts.
# Verify every generated field, then require all original scene data to remain identical.
normalized = copy.deepcopy(package['scene'])
generated_bindings = []
catalog = package['runtime']['native']['controller']['catalog']
for obj in normalized['objects']:
    match = re.fullmatch(r'actor-part:a(\d+)-p(\d+)',obj['id'])
    if match:
        actor, part = map(int,match.groups())
        assert actor in range(32) and part in range(4)
        expected = dict(id='instance:skin',type='render:animation',enabled=True,data=dict(
            clockObject=f'actor:{actor}',clockComponent='instance:clock',
            sourcePath=catalog['parts'][part]['animationPath'],
            sourceHash=catalog['parts'][part]['animationHash'],skinId=catalog['parts'][part]['skinId']))
        assert obj['components'][-1] == expected, obj['id']
        generated_bindings.append(dict(object=obj['id'],component=obj['components'].pop()))
assert len(generated_bindings) == 128
assert normalized == source_scene
assert len(package['scene']['objects']) == baseline['objects'] == studio['profile']['objects'] == 1198
assert package['runtime']['native']['program']['seed'] == baseline['seed'] == studio['profile']['seed'] == 1801
assert len(package['runtime']['native']['controller']['catalog']['parts']) == 4
assert baseline['manifest'] == studio['profile']['installedManifest'] == manifest['version'] == 'game-project/10'
assert sha(root/'sdk/game-sdk/game-sdk.d.ts') == studio['profile']['sdkSha256']
hardware = read(player/'hardware.json')
assert hardware['id'] == studio['referenceId']
binding = read(player/'build-binding.json')
for entries in [binding['sourceHashes'],binding['protectedHashes'],studio['sourceHashes'],studio['artifactHashes'],studio['projectHashes']]:
    for p,digest in entries.items():
        assert sha(p) == digest, p
        bindings[p] = digest
for p in [player/'baseline.json',player/'build-binding.json',player/'hardware.json',studio_path,
          contract_path,Path(__file__).resolve(),Path(baseline['package']['path']),Path(source['path'])]:
    bindings[str(p)] = sha(p)
out = Path(tempfile.mkdtemp(prefix='same-load-comparison-',dir=root/'artifacts/engine-product/N08'))
record = dict(identity='n08-same-load-binding/1',status='SOURCE_PARITY_VERIFIED_DELIVERY_NOT_YET_MEASURED',
    player=str(player),studioPrepared=str(studio_path),fixture=contract['fixture'],
    relativeSourceFiles=len(selected['completedSource']),source=source,
    compilerGeneratedBindings=generated_bindings,
    playerController=package['runtime']['native']['controller']['catalog'],
    hardware=hardware,bindings=bindings,qualification='NOT_RUN',ordinaryAdopted=False)
(out/'binding.json').write_text(json.dumps(record,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(dict(binding=str(out/'binding.json'),sourceFiles=record['relativeSourceFiles'],bindings=len(bindings))))
