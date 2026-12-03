"""Cross-parent static game-row pixels only; never claim full Workbench parity."""
import hashlib,json,sys
from pathlib import Path
from PIL import Image,__version__
base=Path(sys.argv[1]).resolve();spec=json.loads((base/'contract.json').read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
hashes={str(base/'contract.json'):sha(base/'contract.json'),str(Path(__file__).resolve()):sha(Path(__file__))}
rows=[]
for dpi in ['1','1.5','2']:
    decoded=[]
    for run in spec['runs']:
        root=Path(run['out']);pair=[]
        for kind in ['cdp','electron']:
            path=root/('capture-pair-'+dpi+'-'+kind+'.png');hashes[str(path)]=sha(path)
            with Image.open(path) as image:pair.append((image.size,image.convert('RGBA').tobytes()))
        assert pair[0]==pair[1],'Original within-parent static pair mismatch'
        decoded.append(pair[0])
    assert decoded[0]==decoded[1]==decoded[2],'Cross-parent static row differs'
    rows.append(dict(dpi=float(dpi),parents=3,withinParentPairs=3,crossParentComparisons=2,pixelDifferences=0,dimensions=list(decoded[0][0]),rgbaSha256=hashlib.sha256(decoded[0][1]).hexdigest()))
result=dict(identity='r16-node-nursery-static-row-pixel-parity/1',status='PASS_STATIC_GAME_ROW_ONLY',rows=rows,withinParentExactPairs=9,crossParentExactComparisons=6,hashes=hashes,versions=dict(Pillow=__version__),qualification='NOT_RUN',fullWorkbenchVisualParity='NOT_RUN',productChanged=False)
(base/'static-pixels.json').write_text(json.dumps(result,indent=2)+'\n',encoding='utf8');print(json.dumps({**result,'hashes':len(hashes)}))
