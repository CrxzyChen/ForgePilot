"""Freeze both paint modules; preserve the existing surface assertions."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
base = ROOT/'scripts/engine-product/check-ui-stable-shell.mjs'
original = source = base.read_text(encoding='utf8')
out = Path(tempfile.mkdtemp(prefix='ui-text-raster-check-method-', dir=ROOT/'artifacts/engine-product/N08'))
edits = []


def change(before, after):
    global source
    assert source.count(before) == 1, before
    source = source.replace(before, after)
    edits.append(dict(before=before, after=after))


change("from '../engine/evidence.ts'", 'from '+json.dumps((ROOT/'scripts/engine/evidence.ts').as_uri()))
change('artifacts/engine-product/N08/paint-upstream-baseline-qyun4k1d/result.json', 'artifacts/engine-product/N08/ui-text-raster-before-jn8vmly4/result.json')
change("const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));\nassert.equal(hashFile(baseline.snapshot), baseline.hashes[baseline.snapshot]);", """const frozen=JSON.parse(readFileSync(baselinePath,'utf8'));
const baseline=frozen.files['native-ui-surface-v2.ts'],glyph=frozen.files['native-ui-glyph-cache-v2.ts'];
assert.equal(hashFile(baseline.snapshot),baseline.sha256);assert.equal(hashFile(glyph.snapshot),glyph.sha256);""")
change("resolve('artifacts/engine-product/N08/ui-stable-shell-')", "resolve('artifacts/engine-product/N08/ui-text-raster-')")
change("'ui-stable-shell', 'REAL_ELECTRON", "'ui-text-raster', 'REAL_ELECTRON")
change("['stable-shell-semantics', 'staging-failure-atomicity', '200-node-staging-bound']", "['stable-shell-semantics', 'staging-failure-atomicity', '200-node-staging-bound', 'image-path-parity']")
change("    api.onLoad({ filter: /.*/, namespace: 'frozen-surface' }", """    api.onResolve({filter:/native-ui-glyph-cache-v2[.]ts$/,namespace:'frozen-surface'},()=>({path:glyph.snapshot,namespace:'frozen-glyph'}));
    api.onLoad({filter:/.*/,namespace:'frozen-glyph'},()=>({contents:readFileSync(glyph.snapshot,'utf8'),loader:'ts',resolveDir:resolve('studio/electron/renderer')}));
    api.onLoad({ filter: /.*/, namespace: 'frozen-surface' }""")
change("!p.startsWith('frozen-surface:')", "!p.startsWith('frozen-surface:') && !p.startsWith('frozen-glyph:')")
change('baselinePath, baseline.snapshot, originalPath,', 'baselinePath, baseline.snapshot, glyph.snapshot, originalPath,')
change('N08-UI-STABLE-SHELL.json', 'N08-UI-TEXT-RASTER.json')
extra = []


def actor_change(before, after):
    extra.append('change('+json.dumps(before)+','+json.dumps(after)+');')


actor_change("const resources = { family: 'ResizePinned', coverage: parseNativeUiFontCoverageV2(bytes) };", """let imageBitmap;
  if(kind==='image-path-parity'){
    const pixels=new Uint8ClampedArray(16*16*4);
    for(let y=0;y<16;y++)for(let x=0;x<16;x++){const i=(y*16+x)*4;pixels.set([x*17,y*17,(x+y)*8,64+(x*13+y*7)%192],i);}
    imageBitmap=await createImageBitmap(new ImageData(pixels,16,16));
  }
  const resources = { family: 'ResizePinned', coverage: parseNativeUiFontCoverageV2(bytes), image(){check(imageBitmap,'Missing fixture bitmap');return imageBitmap;} };""")
actor_change('image:null};', "image:null};if(kind==='image-path-parity')Object.assign(base,{kind:'image',text:'',text_style:null,image:{resource:'fixture:image',fit:'contain'}});")
actor_change("if(kind==='stable-shell-semantics') {", """if(kind==='image-path-parity') {
      let comparisons=0;
      for(const fit of ['contain','stretch']){
        base.image={resource:'fixture:image',fit};
        const a=make(Original,'original-image-'+fit,1),b=make(Candidate,'candidate-image-'+fit,1);
        for(const dpi of [1,1.5,2])for(const [width,height] of [[128,32],[32,128],[96,48],[48,96]]){
          a.update(width,height,dpi,'');b.update(width,height,dpi,'');
          check(JSON.stringify(picture(a))===JSON.stringify(picture(b)),'Image sampling pixels changed');
          for(const c of b.root.querySelectorAll('canvas'))check(c.getContext('2d').getContextAttributes().willReadFrequently===false,'Image backend changed');
          comparisons++;
        }
      }
      detail={comparisons,fit:['contain','stretch'],dpi:[1,1.5,2]};checks.push('image-context-default-retained','24-exact-image-pixel-comparisons');
    } else if(kind==='stable-shell-semantics') {""")
actor_change("check(JSON.stringify(picture(a))===JSON.stringify(picture(b)),'Changed completed pixels');", """check(JSON.stringify(picture(a))===JSON.stringify(picture(b)),'Changed completed pixels');
        for(const c of b.root.querySelectorAll('canvas'))check(c.getContext('2d').getContextAttributes().willReadFrequently===true,'Text raster context not selected');
        for(const c of a.root.querySelectorAll('canvas'))check(c.getContext('2d').getContextAttributes().willReadFrequently===false,'Baseline raster context changed');""")
actor_change('    document.fonts.delete(face);', '    imageBitmap?.close();document.fonts.delete(face);')
change('let reversed = source;', '\n'.join(extra)+'\nlet reversed = source;')
extra_inputs = [Path(__file__).resolve(), base, out/'method.json']
change('[process.argv[1], baselinePath,', '['+','.join(json.dumps(str(p)) for p in extra_inputs)+',process.argv[1], baselinePath,')
reverse = source
for edit in reversed(edits):
    assert reverse.count(edit['after']) == 1, (edit['before'], reverse.count(edit['after']))
    reverse = reverse.replace(edit['after'], edit['before'])
assert reverse == original
entry = out/'driver.mjs'
entry.write_text(source, encoding='utf8')
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
(out/'method.json').write_text(json.dumps(dict(identity='ui-text-raster-check-specialization/1', original=str(base), originalSha256=sha(base), generatedSha256=sha(entry), edits=edits, qualification='NOT_RUN'), indent=2), encoding='utf8')
run = subprocess.run(['node', str(entry)], cwd=ROOT, capture_output=True, text=True, encoding='utf8', creationflags=subprocess.CREATE_NO_WINDOW)
(out/'process.json').write_text(json.dumps(dict(exit=run.returncode, stdout=run.stdout, stderr=run.stderr), indent=2), encoding='utf8')
print(run.stdout); print(run.stderr, file=sys.stderr)
sys.exit(run.returncode)
