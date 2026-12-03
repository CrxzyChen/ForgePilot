"""Bounded per-selection semantic key reuse; preserve failed adjacent candidate."""
from pathlib import Path
import hashlib,json,tempfile
root=Path.cwd();base=root/'artifacts/engine-product/N08'
original=root/'scripts/engine-product/prepare-adjacent-animation-key-candidate.py'
code=original.read_text(encoding='utf-8').replace('adjacent-animation-key','selection-animation-key').replace('N08-ADJACENT-ANIMATION-KEY','N08-SELECTION-ANIMATION-KEY')
changes=[
("let previousAnimation: { catalog: unknown; resourceId: string; hash: string;",
 "const animationKeys = new Map<string, { catalog: unknown; resourceId: string; hash: string;"),
("sourceHash: string; skinId: string; key: string } | undefined;",
 "sourceHash: string; skinId: string; key: string }>();"),
("const prior = previousAnimation;","const prior = animationKeys.get(target.resourceId);"),
("previousAnimation = { catalog: target.controller, resourceId: target.resourceId,",
 "if (prior || animationKeys.size < 64) animationKeys.set(target.resourceId, { catalog: target.controller, resourceId: target.resourceId,"),
("descriptorPath: binding.descriptorPath, sourceHash: binding.sourceHash, skinId: binding.skinId, key };",
 "descriptorPath: binding.descriptorPath, sourceHash: binding.sourceHash, skinId: binding.skinId, key });"),
("          previousAnimation = undefined;\n",""),
("One local previous native key per complete resource selection.","One local at-most64 semantic resource keys per complete resource selection."),
]
for a,b in changes:
    assert code.count(a)==1,a
    code=code.replace(a,b)
out=Path(tempfile.mkdtemp(prefix='selection-animation-key-generator-',dir=base))
generated=out/'prepare.py';generated.write_text(code,encoding='utf-8')
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
(out/'derivation.json').write_text(json.dumps(dict(source=str(original),sourceSha256=sha(original),changes=changes,generated=str(generated),generatedSha256=sha(generated)),indent=2)+'\n',encoding='utf-8')
exec(compile(code,str(generated),'exec'),dict(__file__=str(generated),__name__='__main__'))
