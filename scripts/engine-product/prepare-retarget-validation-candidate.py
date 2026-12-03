"""Eliminate throwaway map materialization, preserving full dynamic validation."""
from pathlib import Path
import hashlib,json,shutil,tempfile
root=Path.cwd();base=root/"artifacts/engine-product/N08"
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
contract=root/"docs/development/contracts/N08-RETARGET-VALIDATION-WORK.json"
spec=json.loads(contract.read_text(encoding="utf-8"))
for p,h in spec["sourceHashes"].items():assert sha(p)==h,p
out=Path(tempfile.mkdtemp(prefix="retarget-validation-candidate-",dir=base));iso=out/"workspace";target=iso/"animation"
shutil.copytree(root/"crates/animation",target);sources={}
for p in (root/"crates/animation").rglob("*"):
    if p.is_file():sources[str(p)]=sha(p)
for p in [root/"Cargo.toml",root/"Cargo.lock",contract,Path(__file__).absolute()]:sources[str(p)]=sha(p)
s=(root/"Cargo.toml").read_text(encoding="utf-8")
(iso/"Cargo.toml").write_text('[workspace]\nresolver="2"\nmembers=["animation"]\n'+s[s.index("[workspace.package]"):s.index("# Keep application code")],encoding="utf-8")
shutil.copyfile(root/"Cargo.lock",iso/"Cargo.lock")
edits=[]
def patch(relative,pairs):
    p=target/relative;s=p.read_text(encoding="utf-8")
    for a,b in pairs:
        assert s.count(a)==1,a;s=s.replace(a,b)
    p.write_text(s,encoding="utf-8");edits.append(dict(path=relative,pairs=pairs,sha256=sha(p)))
p=target/"src/animation_retarget/admitted.rs";original=p.read_text(encoding="utf-8")
(target/"src/animation_retarget/original_admitted.rs").write_text(original.split("#[cfg(test)]\nmod tests {")[0],encoding="utf-8")
patch("src/animation_retarget/admitted.rs",[
    ("""        let local: BTreeMap<_, _> = sampled
            .iter()
            .filter(|(id, _)| self.sources.contains_key(id.as_str()))
            .map(|(id, p)| (id.clone(), p.clone()))
            .collect();""",""),
    ("self.hierarchy.matrices(&local)?;","self.hierarchy.validate_member_poses(sampled)?;"),
    ("let sp = rotations(source, &local);","let sp = rotations(source, sampled);"),
])
patch("src/animation_hierarchy/admitted.rs",[
    ("""        let mut matrices = vec![DMat4::IDENTITY; self.nodes.len()];
        for &index in &self.order {""","""        self.evaluate_member_matrices(poses).map(|matrices| self.nodes.iter().enumerate()
            .map(|(i, n)| (n.id.clone(), matrices[i])).collect())
    }
    /// Validate only this admitted skeleton's members. Foreign entries are ignored,
    /// matching retarget's former filtered map. No named result is materialized.
    pub(crate) fn validate_member_poses(&self, poses: &BTreeMap<String, Pose>) -> Result<(), String> {
        self.evaluate_member_matrices(poses).map(|_| ())
    }
    fn evaluate_member_matrices(&self, poses: &BTreeMap<String, Pose>) -> Result<Vec<DMat4>, String> {
        let mut matrices = vec![DMat4::IDENTITY; self.nodes.len()];
        for &index in &self.order {"""),
    ("""        Ok(self
            .nodes
            .iter()
            .enumerate()
            .map(|(i, n)| (n.id.clone(), matrices[i]))
            .collect())""","""        Ok(matrices)"""),
])
with (target/"src/animation_retarget.rs").open("a",encoding="utf-8") as f:
    f.write('\n#[cfg(test)]\n#[path="animation_retarget/original_admitted.rs"]\nmod original_admitted;\n#[cfg(test)]\n#[path="animation_retarget/validation_probe.rs"]\nmod validation_probe;\n')
probe=root/"scripts/engine-product/retarget-validation-probe.rs";sources[str(probe)]=sha(probe)
shutil.copyfile(probe,target/"src/animation_retarget/validation_probe.rs")
fixture=base/"studio-engine-profile-prepared-JMeFyT/fixture/mixed/animations/controllers.json";sources[str(fixture)]=sha(fixture)
shutil.copyfile(fixture,target/"src/animation_retarget/n08-controllers.json")
record=dict(identity="n08-retarget-validation-candidate/1",productionChanged=False,qualification="NOT_RUN",
            sources=sources,edits=edits,candidateHashes={str(p):sha(p) for p in iso.rglob("*") if p.is_file()},
            runtimeFiles=["src/animation_retarget/admitted.rs","src/animation_hierarchy/admitted.rs"])
(out/"prepared.json").write_text(json.dumps(record,indent=2),encoding="utf-8")
print(json.dumps(dict(prepared=str(out/"prepared.json"),manifest=str(iso/"Cargo.toml"))))
