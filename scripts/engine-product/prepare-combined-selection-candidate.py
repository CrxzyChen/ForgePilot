"""Create an isolated complete-selection candidate; production stays untouched."""
from pathlib import Path
import hashlib,json,tempfile
root=Path.cwd();base=root/'artifacts/engine-product/N08'
contract=root/'docs/development/contracts/N08-COMBINED-SELECTION.json'
spec=json.loads(contract.read_text(encoding='utf-8'));out=Path(tempfile.mkdtemp(prefix='combined-selection-candidate-',dir=base))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
sources={}
for r in spec['sources']:
    assert sha(r['path'])==sha(r['snapshot'])==r['sha256']
    sources[Path(r['path']).name]=Path(r['snapshot']).read_text(encoding='utf-8')
target=sources['viewport-resource-targets.ts']
before='function computeImmutableViewportResourceTargets(snapshot: RuntimeRenderSnapshot): Targets {'
after="""function computeImmutableViewportResourceTargets(snapshot: RuntimeRenderSnapshot,
  drawables = snapshot.payload.drawables, deduplicated = false): Targets {"""
assert target.count(before)==1;target=target.replace(before,after)
target=target.replace('const privateDrawables = isPrivateRuntimeRenderData(snapshot.payload.drawables);','const privateDrawables = !deduplicated && isPrivateRuntimeRenderData(snapshot.payload.drawables);',1)
target=target.replace('for (const item of snapshot.payload.drawables) {','for (const item of drawables) {',1)
target+="""

/** One current private selection; no cross-frame value comparisons or history. */
export function createCombinedPrivateViewportResources() {
  type Drawable = RuntimeRenderSnapshot['payload']['drawables'][number];
  type Image = NonNullable<Drawable['asset']>;
  let resident: { drawables: readonly Drawable[]; catalog: unknown; root: string;
    session: string; generation: number; images: Image[]; targets: Targets } | undefined;
  return (snapshot: RuntimeRenderSnapshot, visible: boolean, projectRoot?: string) => {
    const drawables = snapshot.payload.drawables, catalog = snapshot.payload.controller?.catalog;
    if (!visible || !projectRoot || !isPrivateRuntimeRenderData(drawables) ||
        Object.getPrototypeOf(drawables) !== Array.prototype ||
        Object.hasOwn(drawables, 'filter') || Object.hasOwn(drawables, 'constructor') ||
        Object.hasOwn(drawables, Symbol.iterator) || drawables[Symbol.iterator] !== Array.prototype.values) {
      resident = undefined; return undefined;
    }
    if (resident && resident.drawables === drawables && resident.catalog === catalog &&
        resident.root === projectRoot && resident.session === snapshot.sessionId &&
        resident.generation === snapshot.generation)
      return { images: resident.images.slice(), targets: resident.targets };
    resident = undefined;
    const images = new Map<string, Image>();
    const resources: Drawable[] = [];
    let previousStatic: { id: string; path: string; hash: string } | undefined;
    for (let index = 0; index < drawables.length; index++) {
      // The original image pass skips holes; the resource iterator observes them.
      if (!(index in drawables)) { resources.push(drawables[index]!); continue; }
      const item = drawables[index]!;
      if (item.visible) {
        if (item.primitive === 'sprite2d') {
          if (item.asset !== undefined) images.set(item.asset.id, item.asset);
        } else if (item.primitive === 'mesh3d') {
          const material = item.materialBinding;
          if (item.texture !== undefined) images.set(item.texture.id, item.texture);
          if (material?.normalTexture !== undefined) images.set(material.normalTexture.id, material.normalTexture);
          if (material?.metallicRoughnessTexture !== undefined) images.set(material.metallicRoughnessTexture.id, material.metallicRoughnessTexture);
        }
      }
      if (!item.visible || !item.asset) continue;
      const asset = item.asset, hash = asset.derivedHash ?? asset.sourceHash;
      if (item.resourceLod === undefined && item.animation === undefined &&
          typeof asset.id === 'string' && typeof asset.projectPath === 'string' && typeof hash === 'string') {
        if (previousStatic?.id === asset.id && previousStatic.path === asset.projectPath && previousStatic.hash === hash) continue;
        previousStatic = { id: asset.id, path: asset.projectPath, hash };
      } else previousStatic = undefined;
      resources.push(item);
    }
    // Keep image failures before target validation, key generation and serialization.
    const selectedImages = [...images.values()];
    if (!frozenData(catalog)) return undefined;
    const targets = computeImmutableViewportResourceTargets(snapshot, resources, true);
    resident = { drawables, catalog, root: projectRoot, session: snapshot.sessionId,
      generation: snapshot.generation, images: selectedImages, targets };
    return { images: selectedImages.slice(), targets };
  };
}
"""
content=sources['viewport-content-source.ts']
changes=[
("import { createViewportResourceTargets }", "import { createViewportResourceTargets, createCombinedPrivateViewportResources }"),
("  const targets = createViewportResourceTargets();","  const targets = createViewportResourceTargets();\n  const combinedSelect = createCombinedPrivateViewportResources();"),
("    const images = selectViewportImages(next.payload.drawables, visible, projectRoot);",
 """    const combined = combinedSelect(next, visible, projectRoot);
    if (combined) targets(next, false, projectRoot); // Retire the alternate generic owner.
    const images = combined?.images ?? selectViewportImages(next.payload.drawables, visible, projectRoot);"""),
("...targets(next, visible, projectRoot), ...flags","...(combined?.targets ?? targets(next, visible, projectRoot)), ...flags"),
]
for a,b in changes:assert content.count(a)==1,a;content=content.replace(a,b)
rows=[]
for name,code in [('viewport-resource-targets.ts',target),('viewport-content-source.ts',content)]:
    p=out/name;p.write_text(code,encoding='utf-8')
    rows.append(dict(path=str(root/'studio/electron/renderer'/name),candidate=str(p),sha256=sha(p)))
receipt=dict(status='ISOLATED_CANDIDATE_NOT_INSTALLED',contract=str(contract),sources=spec['sources'],candidates=rows,
    ownership='Replace the one current private target owner with one current combined owner; generic owner is cleared when combined is used. Exact identity hit copies the image array, retaining original element references. No historical versions. Failed selection clears resident before work.',
    temporaryWorklist='At most input drawable count references, local to one synchronous call. Existing adjacent static skip retained; target validation executes after image collection.',
    hashes={str(contract):sha(contract),str(Path(__file__).resolve()):sha(__file__)})
(out/'result.json').write_text(json.dumps(receipt,indent=2)+'\n',encoding='utf-8')
(base/'combined-selection-candidate-pointer.json').write_text(json.dumps(dict(path=str(out/'result.json')))+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out/'result.json'),candidates=rows)))
