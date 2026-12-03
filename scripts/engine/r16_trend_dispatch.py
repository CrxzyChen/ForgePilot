"""Explicit input-version dispatch; unknown versions never fall back."""
import hashlib
from pathlib import Path

import r16_bounded_trend_admission as v1


def load_manifest(path):
    path = Path(path).resolve()
    raw = path.read_bytes()
    ref = dict(path=str(path), sha256=hashlib.sha256(raw).hexdigest())
    reader = v1.Reader()
    manifest = reader.bind(ref)
    version = manifest.get('identity')
    if version == 'r16-bounded-trend-input/1':
        selected = v1
    elif version == 'r16-bounded-trend-input/2':
        import r16_bounded_trend_admission_v2 as selected
    else:
        return v1.evaluate(manifest, reader)
    for p in [Path(__file__), Path(selected.__file__), selected.CONTRACT, Path(selected.reference.__file__),
              Path(v1.__file__), v1.CONTRACT]:
        reader.bind(dict(path=str(p), sha256=hashlib.sha256(p.read_bytes()).hexdigest()), parse=False)
    if selected is not v1:
        p = Path(selected.lifecycle.__file__)
        reader.bind(dict(path=str(p), sha256=hashlib.sha256(p.read_bytes()).hexdigest()), parse=False)
    return selected.evaluate(manifest, reader)


def attach(result, ref, trend):
    if trend['identity'] == 'r16-bounded-trend-result/1':
        v1.attach(result, ref, trend)
    else:
        import r16_bounded_trend_admission_v2 as v2
        v2.attach(result, ref, trend)
