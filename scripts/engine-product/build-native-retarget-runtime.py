"""Compose measured candidate into the isolated full native diagnostic runtime."""
from pathlib import Path
import hashlib,json
root=Path.cwd();source=root/'scripts/engine-product/build-native-tick-phases.py';code=source.read_text(encoding='utf-8')
def replace(a,b):
    global code
    assert code.count(a)==1,a
    code=code.replace(a,b)
replace("prefix='native-tick-phases-build-'","prefix='native-retarget-runtime-build-'")
code=code.replace('game-runtime-tick-probe','game-runtime-retarget-probe')
replace("['schemas','fixtures/engine','.cargo']","['schemas','fixtures/engine','fixtures/r10/native-render-2d/capabilities','.cargo']")
replace("['metadata','--locked','--offline','--format-version'","['metadata','--no-deps','--locked','--offline','--format-version'")
anchor="contract=root/'docs/development/contracts/N08-NATIVE-TICK-PHASES.json'"
insert='''
candidate=root/'artifacts/engine-product/N08/native-retarget-candidate-14_y0xop'
prepared=json.loads(bind(candidate/'prepared.json').read_text(encoding='utf-8'))
for p,h in prepared['sources'].items():assert sha(p)==h;bind(p)
for relative in ['src/controller_constraints.rs','src/controller_constraints/tests.rs','src/controller_constraints/retarget_cache.rs','src/controller_constraints/retarget_cache_tests.rs']:
    src=candidate/'workspace/animation'/relative;assert sha(src)==prepared['candidateHashes'][str(src)];bind(src)
    target=iso/'crates/animation'/relative
    if target.exists():edit(target,[(target.read_text(encoding='utf-8'),src.read_text(encoding='utf-8'))])
    else:shutil.copyfile(src,target);copies[str(target)]=dict(original=str(src),sha256=sha(src))
bind(root/'docs/development/contracts/N08-NATIVE-RETARGET-CANDIDATE.json')
'''
replace(anchor,insert+'\n'+anchor)
exec(compile(code,str(source),'exec'))
