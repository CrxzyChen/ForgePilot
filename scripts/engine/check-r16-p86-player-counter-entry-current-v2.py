"""Run the exact versioned semantic adapter with the addressed frozen method."""
import hashlib
import json
from pathlib import Path
import runpy
import sys


def main():
    assert len(sys.argv) == 3 and sys.argv[1] == '--method'
    method = json.loads(Path(sys.argv[2]).read_text(encoding='utf8'))
    original, generated = Path(method['originalCollector']), Path(method['generatedCollector'])
    assert hashlib.sha256(original.read_bytes()).hexdigest() == method['originalCollectorSha256']
    assert hashlib.sha256(generated.read_bytes()).hexdigest() == method['generatedCollectorSha256']
    source = generated.read_text(encoding='utf8')
    for patch in reversed(method['collectorPatches']):
        assert source.count(patch['replacement']) == 1
        source = source.replace(patch['replacement'],patch['original'])
    assert source == original.read_text(encoding='utf8')
    return runpy.run_path(str(generated))['main']()


if __name__ == '__main__':
    raise SystemExit(main())
