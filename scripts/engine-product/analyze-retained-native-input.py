"""Original input assertions with the existing queue-v1 trace capacity."""
import hashlib
import json
import pathlib
import subprocess
import sys
import tempfile

root = pathlib.Path.cwd()
source = root / 'scripts/engine-product/analyze-input-latency.py'
raw_path = pathlib.Path(sys.argv[1]).resolve()
raw = json.loads(raw_path.read_text())
assert raw['presentationInputTrace']['version'] == 'n08-current-presentation-queue/1'
code = source.read_text(encoding='utf8')
before = "assert trace['overflow']==0 and len(trace['rows'])<=16384"
assert code.count(before) == 1
code = code.replace(before, "assert trace['overflow']==0 and len(trace['rows'])<=32768")
out = pathlib.Path(tempfile.mkdtemp(prefix='retained-native-input-', dir=root / 'artifacts/engine-product/N08'))
generated = out / 'analyze.py'
generated.write_text(code, encoding='utf8')
sha = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
(out / 'derivation.json').write_text(json.dumps(dict(source=str(source), sourceSha256=sha(source), generated=str(generated), generatedSha256=sha(generated), change='Use existing current-queue capacity32768, frozen in the builder before capture. Original120input,PNG,budget,ledger,retirement and5negative controls unchanged.'), indent=2)+'\n')
subprocess.run([sys.executable, '-X', 'utf8', str(generated), str(raw_path)], check=True)
