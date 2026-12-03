"""Associate rounded paint paths with bounded DOM geometry, retaining ambiguity."""
import hashlib
import json
from pathlib import Path
import sys

gate_path = Path(sys.argv[1]).resolve()
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
gate = read(gate_path)
assert gate['status'] == 'PASS' and len(gate['cases']) == 1
assert gate['failures'] == gate['skips'] == gate['changedInputs'] == []
hashes = {**gate['hashes'], **gate['artifactHashes'], str(gate_path): sha(gate_path)}
for path, expected in hashes.items():
    assert sha(path) == expected, path
detail = gate['cases'][0]['details']
assert (detail['cycles'], detail['frames'], detail['staticPixelPairs'], detail['originalAssertions'], detail['paintCommandInventories']) == (3, 360, 6, 40, 3)
root = Path(detail['receipt']).parent
identity = [1, 0, 0, 0, 1, 0, 0, 0, 1]


def multiply(a, b):
    return [sum(a[r*3+k]*b[k*3+c] for k in range(3)) for r in range(3) for c in range(3)]


def point(matrix, x, y):
    return [matrix[0]*x+matrix[1]*y+matrix[2], matrix[3]*x+matrix[4]*y+matrix[5]]


rows = []
for cycle, dpi in enumerate([1.5, 2, 1]):
    layers = read(root/f'paint-path-{cycle}-layer.json')
    assert layers['dpi'] == dpi
    elements = read(root/f'paint-path-{cycle}-elements.json')
    commands = read(root/f'paint-path-{cycle}-commands.json')['commandLog']
    matrix, stack, paths = identity[:], [], []
    for index, command in enumerate(commands):
        method, p = command['method'], command.get('params', {})
        if method in ['save', 'saveLayer']:
            stack.append(matrix[:])
        elif method == 'restore':
            assert stack, index
            matrix = stack.pop()
        elif method == 'translate':
            matrix = multiply(matrix, [1, 0, p['dx'], 0, 1, p['dy'], 0, 0, 1])
        elif method == 'concat44':
            m = p['matrix44']
            assert m[3] == m[7] == m[11] == 0 and m[15] == 1
            assert m[2] == m[6] == m[8] == m[9] == m[14] == 0
            matrix = multiply(matrix, [m[0], m[4], m[12], m[1], m[5], m[13], 0, 0, 1])
        elif method == 'drawPath':
            path = p['path']; verbs = [v['verb'] for v in path.get('pathPoints', [])]
            # A shape signature, not a claim that Skia labels this exact path RRect.
            if verbs.count('Conic') != 4 or verbs.count('Move') != 1 or verbs.count('Close') != 1 or len(verbs) != 10:
                continue
            b = path['bounds']
            corners = [point(matrix, x, y) for x in [b['left'], b['right']] for y in [b['top'], b['bottom']]]
            left, top = min(p[0] for p in corners)/dpi, min(p[1] for p in corners)/dpi
            width = max(p[0] for p in corners)/dpi-left
            height = max(p[1] for p in corners)/dpi-top
            bounds = [left, top, width, height]
            candidates = []
            for element in elements:
                error = max(abs(a-b) for a, b in zip(element['rect'], bounds, strict=True))
                if error <= 2:
                    candidates.append(dict(error=error, element=element))
            candidates.sort(key=lambda c: c['error'])
            paths.append(dict(commandIndex=index, bounds=bounds, matrix=matrix[:], paint=p['paint'], candidates=candidates,
                              association='UNMATCHED' if not candidates else 'AMBIGUOUS' if len(candidates)>1 else 'GEOMETRY_MATCH'))
    assert not stack
    assert paths
    rows.append(dict(cycle=cycle, dpi=dpi, commandCount=len(commands), roundedShapePaths=paths))
hashes[str(Path(__file__).resolve())] = sha(__file__)
result = dict(identity='studio-paint-path-inventory-analysis/1', status='ANALYZED_DIAGNOSTIC', qualification='NOT_RUN', rows=rows, hashes=hashes,
              limitations=['Transform-aware geometry association is not a node identity or repeated repaint proof.',
                           'All candidates within two CSS pixels, ambiguity and unmatched paths are retained. Shape signature is not exact Skia path provenance.',
                           'Paused command inventories do not establish which allocations account for failed OS-private growth.'])
target = root/'paint-path-analysis.json'
target.write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(target), rows=[dict(dpi=r['dpi'], paths=len(r['roundedShapePaths']), matched=sum(bool(p['candidates']) for p in r['roundedShapePaths'])) for r in rows])))
