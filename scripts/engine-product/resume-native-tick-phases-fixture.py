"""Keep failed compile logs; bind the omitted existing fixture and retry."""
from pathlib import Path
import hashlib,json
source=Path('scripts/engine-product/resume-native-tick-phases-build.py').resolve()
code=source.read_text(encoding='utf-8')
code=code.replace('cargo-checked-','cargo-fixture-').replace('failure-checked.json','failure-fixture.json').replace('resume-method.json','resume-fixture-method.json')
anchor='bind(__file__)';assert code.count(anchor)==1
code=code.replace(anchor,anchor+'''
supplement=json.loads((out/'fixture-supplement.json').read_text(encoding='utf-8'))
for name in ['source','target']:
    assert sha(supplement[name])==supplement['sha256'];bind(supplement[name])
bind(out/'fixture-supplement.json');bind(out/'fixture-timing-correction.json')
''')
exec(compile(code,str(source),'exec'))
