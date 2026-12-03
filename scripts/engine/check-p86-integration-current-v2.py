"""Addressed, reversible metadata adapter for original P86 integration cases."""
import hashlib
import json
from pathlib import Path
import runpy

ROOT = Path(__file__).resolve().parents[2]
METHOD = ROOT/'artifacts/engine-functional/R16/P86-01/prepared-v2-zd9uvzvu/method.json'


def main():
    method = json.loads(METHOD.read_text(encoding='utf8'))
    original = Path(method['source'])
    generated = Path(method['generated'])
    assert hashlib.sha256(original.read_bytes()).hexdigest() == method['sourceSha256']
    assert hashlib.sha256(generated.read_bytes()).hexdigest() == method['generatedSha256']
    text = generated.read_text(encoding='utf8')
    for patch in reversed(method['patches']):
        assert text.count(patch['replacement']) == 1
        text = text.replace(patch['replacement'], patch['original'])
    assert text == original.read_text(encoding='utf8')
    module = runpy.run_path(str(generated))
    return module['main']()


if __name__ == '__main__':
    raise SystemExit(main())
