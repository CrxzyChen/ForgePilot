"""Freeze an isolated ownership-only IK candidate and its original solver oracle."""
from pathlib import Path
import datetime,hashlib,json,shutil,tempfile
root=Path.cwd();base=root/"artifacts/engine-product/N08"
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
contract=root/"docs/development/contracts/N08-OWNED-IK-HANDOFF.json"
spec=json.loads(contract.read_text(encoding="utf-8"))
for p,h in spec["sourceHashes"].items():assert sha(p)==h,p
out=Path(tempfile.mkdtemp(prefix="owned-ik-candidate-",dir=base));iso=out/"workspace";target=iso/"animation"
shutil.copytree(root/"crates/animation",target);sources={};edits=[]
for p in (root/"crates/animation").rglob("*"):
    if p.is_file():sources[str(p)]=sha(p)
for p in [root/"Cargo.toml",root/"Cargo.lock",contract,Path(__file__).absolute()]:sources[str(p)]=sha(p)
s=(root/"Cargo.toml").read_text(encoding="utf-8")
(iso/"Cargo.toml").write_text('[workspace]\nresolver="2"\nmembers=["animation"]\n'+s[s.index("[workspace.package]"):s.index("# Keep application code")],encoding="utf-8")
shutil.copyfile(root/"Cargo.lock",iso/"Cargo.lock")
original=(target/"src/animation_ik.rs").read_text(encoding="utf-8")
oracle=original.replace("#[cfg(test)]\nmod workspace_tests;","")
assert oracle!=original
# Share only the data type so the frozen algorithm can consume identical inputs.
# Keep all original solver functions and arithmetic unchanged.
start=oracle.index("#[derive(Debug, Deserialize)]\n#[serde(rename_all = \"camelCase\", deny_unknown_fields)]\npub struct Constraint")
end=oracle.index("fn from_to(",start)
oracle=oracle[:start]+"use super::Constraint;\n"+oracle[end:]
(target/"src/animation_ik/owned_original.rs").write_text(oracle,encoding="utf-8")
text=original
def replace(a,b):
    global text
    assert text.count(a)==1,a
    text=text.replace(a,b);edits.append(dict(before=a,after=b))
wrapper="""fn solve_pose_with_matrices(
    bones: &[Node],
    sampled: &BTreeMap<String, Pose>,
    c: &Constraint,
    matrices: IkMatrices<'_>,
) -> Result<BTreeMap<String, Pose>, String> {
    solve_pose_owned_with_matrices(bones, sampled.clone(), c, matrices)
}
/// Consume an independently owned retarget result; no cross-call state retained.
pub(crate) fn solve_pose_admitted_owned(
    hierarchy: &crate::animation_hierarchy::AdmittedHierarchy,
    sampled: BTreeMap<String, Pose>,
    c: &Constraint,
) -> Result<BTreeMap<String, Pose>, String> {
    solve_pose_owned_with_matrices(
        hierarchy.nodes(), sampled, c,
        IkMatrices::Admitted { hierarchy, workspace: None },
    )
}
fn solve_pose_owned_with_matrices(
    bones: &[Node],
    mut sampled: BTreeMap<String, Pose>,"""
replace("fn solve_pose_with_matrices(\n    bones: &[Node],\n    sampled: &BTreeMap<String, Pose>,",wrapper)
replace(".map(|b| (b.id.clone(), sampled.get(&b.id).unwrap_or(&b.pose).clone()))",
        ".map(|b| (b.id.clone(), sampled.remove(&b.id).unwrap_or_else(|| b.pose.clone())))")
replace("    let original = poses.clone();",
        "    let original_rotations = [poses[&c.root_bone_id].rotation, poses[&c.joint_bone_id].rotation];")
replace("    for id in [&c.root_bone_id, &c.joint_bone_id] {",
        "    for (id, original_rotation) in [&c.root_bone_id, &c.joint_bone_id].into_iter().zip(&original_rotations) {")
replace("            &original[id].rotation,","            original_rotation,")
replace("    let mut output = sampled.clone();","    let mut output = sampled;")
(target/"src/animation_ik.rs").write_text(text,encoding="utf-8")
constraint=target/"src/controller_constraints.rs";text=constraint.read_text(encoding="utf-8")
a="animation_ik::solve_pose_admitted(&self.receiver_hierarchy, &retargeted, &constraint)?"
b="animation_ik::solve_pose_admitted_owned(&self.receiver_hierarchy, retargeted, &constraint)?"
assert text.count(a)==1;constraint.write_text(text.replace(a,b),encoding="utf-8")
probe=root/"scripts/engine-product/owned-ik-probe.rs";sources[str(probe)]=sha(probe)
shutil.copyfile(probe,target/"src/animation_ik/owned_probe.rs")
with (target/"src/animation_ik.rs").open("a",encoding="utf-8") as f:
    f.write('\n#[cfg(test)]\n#[path="animation_ik/owned_original.rs"]\nmod owned_original;\n#[cfg(test)]\n#[path="animation_ik/owned_probe.rs"]\nmod owned_probe;\n')
fixture=base/"studio-engine-profile-prepared-JMeFyT/fixture/mixed/animations/controllers.json"
sources[str(fixture)]=sha(fixture);shutil.copyfile(fixture,target/"src/animation_ik/n08-controllers.json")
record=dict(identity="n08-owned-ik-candidate/1",status="PREPARED_NOT_RUN",productionChanged=False,
            qualification="NOT_RUN",createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
            sources=sources,edits=edits,constraintEdit=dict(before=a,after=b),
            candidateHashes={str(p):sha(p) for p in iso.rglob("*") if p.is_file()},
            runtimeFiles=["src/animation_ik.rs","src/controller_constraints.rs"],
            note="Before runtime build remove only appended diagnostic test modules; no production source changed.")
(out/"prepared.json").write_text(json.dumps(record,indent=2),encoding="utf-8")
print(json.dumps(dict(prepared=str(out/"prepared.json"),manifest=str(iso/"Cargo.toml"))))
