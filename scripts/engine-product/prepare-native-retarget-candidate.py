"""Prepare a standalone animation candidate; no production source mutation."""
from pathlib import Path
import datetime,hashlib,json,shutil,tempfile
root=Path.cwd();base=root/'artifacts/engine-product/N08';out=Path(tempfile.mkdtemp(prefix='native-retarget-candidate-',dir=base));iso=out/'workspace';target=iso/'animation'
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
sources={}
def bind(p):p=Path(p).resolve();sources[str(p)]=sha(p);return p
original=root/'crates/animation';shutil.copytree(original,target)
for p in original.rglob('*'):
    if p.is_file():bind(p)
manifest=bind(root/'Cargo.toml');lock=bind(root/'Cargo.lock');bind(__file__)
text=manifest.read_text(encoding='utf-8');start=text.index('[workspace.package]');end=text.index('# Keep application code')
(iso/'Cargo.toml').write_text('[workspace]\nresolver="2"\nmembers=["animation"]\n'+text[start:end],encoding='utf-8');shutil.copyfile(lock,iso/'Cargo.lock')
for name,dest in [('native-retarget-cache.rs','retarget_cache.rs'),('native-retarget-cache-tests.rs','retarget_cache_tests.rs')]:
    source=bind(root/'scripts/engine-product'/name);shutil.copyfile(source,target/'src/controller_constraints'/dest)
p=target/'src/controller_constraints.rs';text=p.read_text();patches=[('use serde::Deserialize;','mod retarget_cache;\nuse retarget_cache::RetargetCache;\nuse serde::Deserialize;'),('    retarget: animation_retarget::AdmittedRetarget,','    retarget: animation_retarget::AdmittedRetarget,\n    retarget_cache: RetargetCache,'),('            retarget,','            retarget,\n            retarget_cache: RetargetCache::default(),'),('        let retargeted = self.retarget.sample(sampled)?;','        let retargeted = self.retarget_cache.sample(&self.retarget, &d.source_bones, sampled)?;')]
for before,after in patches:assert text.count(before)==1,before;text=text.replace(before,after)
p.write_bytes(text.encode())
p=target/'src/controller_constraints/tests.rs';p.write_bytes(p.read_bytes()+b'\nmod retarget_reuse { include!("retarget_cache_tests.rs"); }\n')
receipt=dict(identity='n08-native-retarget-candidate-prepared/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),productionChanged=False,qualification='NOT_RUN',sources=sources,patches=patches,
    method='ConstraintProgram-owned single entry, fixed16 optional exact10-float-bit keys,<=32KiB conservative charge; source validation before lookup, independent IK after; successful retarget only, all returned maps cloned, resource reconstruction drops cache; poison is structured error',
    tests='Original animation suite plus4independent-oracle regression cases: distinct32IK/detached outputs,allchannel key/presence/eviction,bad warm inputs/error order,profile replacement at equalclaimedhash',
    candidateHashes={str(p):sha(p) for p in iso.rglob('*') if p.is_file()})
path=out/'prepared.json';path.write_text(json.dumps(receipt,indent=2),encoding='utf-8');print(json.dumps(dict(prepared=str(path),manifest=str(iso/'Cargo.toml'))))
