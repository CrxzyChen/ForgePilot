"""Read all full-window experimental pairs, including those after first failure."""
import hashlib
import json
from pathlib import Path
import sys

import numpy as np
from PIL import Image

folder=Path(sys.argv[1]).resolve();hashes={};rows=[]


def hashed(path):
    with path.open('rb') as stream:hashes[str(path)]=hashlib.file_digest(stream,'sha256').hexdigest()
    return path


for cycle,dpi in enumerate([1.5,2,1]):
    geometry=json.loads(hashed(folder/f'panel-{cycle}-geometry.json').read_text(encoding='utf8'))
    assert geometry['dpi']==dpi
    with Image.open(hashed(folder/f'panel-{cycle}-on.png')) as a,Image.open(hashed(folder/f'panel-{cycle}-off.png')) as b:
        assert a.size==b.size==(round(2000*dpi),round(1600*dpi))
        delta=np.abs(np.asarray(a.convert('RGBA')).astype(np.int16)-np.asarray(b.convert('RGBA')).astype(np.int16))
    mask=delta.any(axis=2);ys,xs=np.where(mask)
    rows.append(dict(cycle=cycle,dpi=dpi,geometryEqual=geometry['before']==geometry['after'],
        rgbaEqual=not bool(mask.any()),changedPixels=int(mask.sum()),maxChannelDelta=int(delta.max()),
        differenceBounds=[int(xs.min()),int(ys.min()),int(xs.max()),int(ys.max())] if len(xs) else None,
        physical=[round(2000*dpi),round(1600*dpi)]))
hashed(Path(__file__).resolve())
result=dict(identity='studio-panel-pixel-analysis/1',status='EXACT_PIXEL_PARITY' if all(r['rgbaEqual'] and r['geometryEqual'] for r in rows) else 'PIXEL_OR_GEOMETRY_MISMATCH',rows=rows,hashes=hashes,qualification='NOT_RUN',
    limitations=['Full physical PNG pairs only; no pixel tolerance and no memory, compositor-resource or input qualification.'])
output=folder/'panel-pixel-analysis.json';output.write_text(json.dumps(result,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(output),status=result['status'],rows=rows)))
