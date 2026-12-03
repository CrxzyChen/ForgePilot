"""Reuse the existing message-aware analyzer and its explicit ambiguity exclusions."""
import hashlib
import json
import pathlib
import subprocess
import sys
import tempfile

root = pathlib.Path.cwd()
prior = root / 'artifacts/engine-product/N08/input-capture-page-prepared-D6ITEQ/capture-MawbvU/fence-callback-analysis.json'
source = root / 'artifacts/engine-product/N08/native-execution-analysis-cb2h3pvu/fences.py'
sha = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
assert sha(source) == json.loads(prior.read_text())['hashes'][str(source)]
code = source.read_text(encoding='utf8')
assert code.count('N08-NATIVE-EXECUTION-CPU.json') == 1
code = code.replace('N08-NATIVE-EXECUTION-CPU.json', 'N08-RETAINED-NATIVE-TASKS.json')
out = pathlib.Path(tempfile.mkdtemp(prefix='retained-native-fences-', dir=root / 'artifacts/engine-product/N08'))
generated = out / 'fences.py'
generated.write_text(code, encoding='utf8')
(out / 'derivation.json').write_text(json.dumps(dict(source=str(source), sourceSha256=sha(source), prior=str(prior), priorSha256=sha(prior), generated=str(generated), generatedSha256=sha(generated)), indent=2)+'\n')
subprocess.run([sys.executable, '-X', 'utf8', str(generated), sys.argv[1]], check=True)
