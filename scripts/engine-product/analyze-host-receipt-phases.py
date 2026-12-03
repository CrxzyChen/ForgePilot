"""Extend exact permit analysis to ordinary Worker reply handling; preserve original checks."""
from pathlib import Path
import hashlib
import json
import runpy
import tempfile

root = Path.cwd()
source = root / "scripts/engine-product/analyze-host-wait-phases.py"
contract = root / "docs/development/contracts/N08-HOST-RECEIPT-PHASES.json"
spec = json.loads(contract.read_text(encoding="utf-8"))
digest = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
assert digest(source) == spec["sourceHashes"][str(source)]
code = source.read_text(encoding="utf-8")
patches = [
    ('kind in range(10, 17)', 'kind in range(10, 26)'),
    ('set(g).intersection(range(10, 17))', 'set(g).intersection(range(10, 26))'),
    ('order = [1, 10, 11, 12, 13, 14, 15, 16, 2, 3, 4, 5, 6, 7]',
     'order = [1, 10, 17, 18, 11, 12, 20, 21, 22, 23, 24, 25, 13, 14, 15, 16, 2, 3, 4, 5, 6, 7]'),
    ('assert g[2][1] == 1 and set(g) == set(order)',
     'assert g[2][1] == 1 and set(g) == set(order)\n        assert g[17][1] == g[18][1] == g[20][1]'),
    ('"dispatchToChunk": (1, 10), "requestPreparation": (10, 11),\n            "publicationFlush": (11, 12), "receiptAwait": (12, 13),',
     '"dispatchToChunk": (1, 10), "requestPreparation": (10, 17),\n'
     '            "workerPost": (17, 18), "postReturn": (18, 11),\n'
     '            "publicationFlush": (11, 12), "replyDispatchAwait": (12, 20),\n'
     '            "replyDecode": (20, 21), "uiApply": (21, 22), "audioApply": (22, 23),\n'
     '            "renderApply": (23, 24), "replyFinalize": (24, 25), "replyPromiseResume": (25, 13),'),
    ('controls = []', 'controls = []\ndef at(kind):\n    return next(i for i in range(0, len(host["rows"]), 6) if host["rows"][i+1] == kind and host["rows"][i+2] > 0)'),
    ('slice(48, 54), h["rows"][54:60]', 'slice(at(1), at(1)+6), h["rows"][at(10):at(10)+6]'),
    ('__setitem__(54, h["rows"][48]-1)', '__setitem__(at(10), h["rows"][at(1)]-1)'),
    ('__setitem__(59, 999999)', '__setitem__(at(10)+5, 999999)'),
    ('("negative-gc-duration", lambda h: h["gc"].__setitem__(1, -1)),',
     '("negative-gc-duration", lambda h: h["gc"].__setitem__(1, -1)),\n'
     '    ("wrong-worker-request-id", lambda h: h["rows"].__setitem__(at(20)+5, 999999)),'),
    ('summary["receiptAwaitFractionOfSummedPermitMs"] = sum(r["phases"]["receiptAwait"]',
     'summary["replyDispatchAwaitFractionOfSummedPermitMs"] = sum(r["phases"]["replyDispatchAwait"]'),
    ('files = [raw_path,', f'files = [Path({str(Path(__file__).absolute())!r}), Path({str(source)!r}), raw_path,'),
    ('N08-HOST-WAIT-PHASES.json', 'N08-HOST-RECEIPT-PHASES.json'),
    ('identity="n08-host-wait-phase-analysis/1"', 'identity="n08-host-receipt-phase-analysis/1"'),
    ('folder/"host-wait-analysis.json"', 'folder/"host-receipt-analysis.json"'),
]
for before, after in patches:
    assert code.count(before) == 1, before
    code = code.replace(before, after)
out = Path(tempfile.mkdtemp(prefix="host-receipt-analysis-", dir=root / "artifacts/engine-product/N08"))
generated = out / "analyze.py"
generated.write_text(code, encoding="utf-8")
(out / "method.json").write_text(json.dumps(dict(source=str(source), sourceSha256=digest(source),
    contract=str(contract), contractSha256=digest(contract), patches=patches,
    generated=str(generated), generatedSha256=digest(generated)), indent=2), encoding="utf-8")
runpy.run_path(str(generated), run_name="__main__")
