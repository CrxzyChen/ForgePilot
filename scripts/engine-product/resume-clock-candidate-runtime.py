"""Correct the source-derived test grouping, retaining the completed Cargo run."""
from pathlib import Path
import hashlib,json,re,sys
root=Path.cwd();out=Path(sys.argv[1]).resolve();iso=out/'isolated-root'
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
source=root/'scripts/engine-product/build-clock-candidate-runtime.py'
contract=root/'docs/development/contracts/N08-CLOCK-CANDIDATE-RUNTIME.json'
spec=read(contract);method=read(out/'method.json');sources=method['sources']
for p,h in {**sources,**method['candidateHashes']}.items():assert sha(p)==h,p
old=read(out/'runs.json');assert len(old)==1 and old[0]['exit']==0
assert sha(old[0]['log'])==old[0]['logHash']
expected=sorted(spec['expectedTestNames'][0]+spec['expectedTestNames'][1])
assert len(old[0]['cases'])==44
assert sorted(n.split('::')[-1]for n,s in old[0]['cases']if s=='ok')==expected
correction=dict(identity='n08-clock-runtime-test-grouping-correction/1',
    reason='The animation_pose_port_tests module nests the four advance_controller_tests. The original animation_ filter executed all 44 original tests successfully. Preserve failed coverage receipt; do not repeat the completed tests.',
    originalRunsSha256=sha(out/'runs.json'),originalContractSha256=sha(contract),
    expectedNames=expected,resumeSha256=sha(__file__))
(out/'coverage-correction.json').write_text(json.dumps(correction,indent=2),encoding='utf-8')
spec['expectedTestCounts']=[44,4,23]
spec['expectedTestNames'][0]=expected
# Reuse the original test group; the separately requested compound group is already
# included, so execute only the original session group and Release build.
code=source.read_text(encoding='utf-8').split('runs=[]\n',1)[1]
code=code.replace('for index,args in enumerate(commands):','for index,args in enumerate(commands):\n    if index<2:continue')
code=code.replace("f'cargo-{index}.log'","f'cargo-resumed-{index}.log'").replace("out/'runs.json'","out/'runs-resumed.json'")
runs=[{**old[0],'status':'PASS','coverageCorrection':str(out/'coverage-correction.json')}]
ordinary=root/'target/release/game-runtime.exe';ordinary_hash=sha(ordinary)
for p in [out/'coverage-correction.json',out/'runs.json',Path(__file__)]:sources[str(p.resolve())]=sha(p)
import subprocess,shutil
exec(compile(code,str(source),'exec'))
