"""Reuse an exact native animation key within one selection, never its target."""
from pathlib import Path
import hashlib,json,tempfile
root=Path.cwd();base=root/'artifacts/engine-product/N08'
contract=root/'docs/development/contracts/N08-ADJACENT-ANIMATION-KEY.json'
spec=json.loads(contract.read_text(encoding='utf-8'));out=Path(tempfile.mkdtemp(prefix='adjacent-animation-key-candidate-',dir=base))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
sources={}
for r in spec['sources']:
    assert sha(r['path'])==sha(r['snapshot'])==r['sha256']
    sources[Path(r['path']).name]=Path(r['snapshot']).read_text(encoding='utf-8')
target=sources['viewport-resource-targets.ts']
target="import { isOwnedNativeControllerResourceCatalog } from '../../resource-validation/native-controller-render.ts';\n"+target
before='  let previousStatic: { id: string; path: string; hash: string } | undefined;'
assert target.count(before)==1
target=target.replace(before,before+"""
  let previousAnimation: { catalog: unknown; resourceId: string; hash: string;
    schema: string; sourcePath: string; descriptorPath: string | null;
    sourceHash: string; skinId: string; key: string } | undefined;""")
before='        animations.set(animationResourceKey(target), target);'
after="""        const binding = target.binding;
        if (privateDrawables && isPrivateRuntimeRenderData(binding) &&
            target.controller && isOwnedNativeControllerResourceCatalog(target.controller) &&
            (binding.schemaVersion === '1.8.0' || binding.schemaVersion === '1.9.0') &&
            typeof target.resourceId === 'string' && typeof target.expectedArtifactHash === 'string' &&
            typeof binding.sourcePath === 'string' &&
            (binding.descriptorPath === null || typeof binding.descriptorPath === 'string') &&
            typeof binding.sourceHash === 'string' && typeof binding.skinId === 'string' &&
            binding.machine === undefined && target.morph === undefined &&
            target.constraints === undefined && target.animationLod === undefined && target.boneLod === undefined) {
          const prior = previousAnimation;
          let key: string;
          if (prior && prior.catalog === target.controller && prior.resourceId === target.resourceId &&
              prior.hash === target.expectedArtifactHash && prior.schema === binding.schemaVersion &&
              prior.sourcePath === binding.sourcePath && prior.descriptorPath === binding.descriptorPath &&
              prior.sourceHash === binding.sourceHash && prior.skinId === binding.skinId) key = prior.key;
          else {
            key = animationResourceKey(target);
            previousAnimation = { catalog: target.controller, resourceId: target.resourceId,
              hash: target.expectedArtifactHash, schema: binding.schemaVersion, sourcePath: binding.sourcePath,
              descriptorPath: binding.descriptorPath, sourceHash: binding.sourceHash, skinId: binding.skinId, key };
          }
          // State/anchors and extra fields belong to this instance. Always keep
          // the current target, even when its resource key is exactly unchanged.
          animations.set(key, target);
        } else {
          previousAnimation = undefined;
          animations.set(animationResourceKey(target), target);
        }"""
assert target.count(before)==1;target=target.replace(before,after)
rows=[]
for name,code in [('viewport-resource-targets.ts',target),('viewport-content-source.ts',sources['viewport-content-source.ts'])]:
    p=out/name;p.write_text(code,encoding='utf-8')
    rows.append(dict(path=str(root/'studio/electron/renderer'/name),candidate=str(p),sha256=sha(p)))
receipt=dict(status='ISOLATED_CANDIDATE_NOT_INSTALLED',contract=str(contract),sources=spec['sources'],candidates=rows,
    ownership='One local previous native key per complete resource selection. Owned catalog identity and every effective eligible scalar key field match. Always overwrite with current target; no cross-frame or new owner lifetime.',
    hashes={str(contract):sha(contract),str(Path(__file__).resolve()):sha(__file__)})
(out/'result.json').write_text(json.dumps(receipt,indent=2)+'\n',encoding='utf-8')
(base/'adjacent-animation-key-candidate-pointer.json').write_text(json.dumps(dict(path=str(out/'result.json')))+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out/'result.json'),candidates=rows)))
