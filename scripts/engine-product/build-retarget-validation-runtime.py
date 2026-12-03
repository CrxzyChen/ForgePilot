"""Build a current-source isolated ordinary runtime with the two measured edits."""
from pathlib import Path
import datetime,hashlib,json,re,shutil,subprocess,tempfile,tomllib
root=Path.cwd();base=root/"artifacts/engine-product/N08"
read=lambda p:json.loads(Path(p).read_text(encoding="utf-8"))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
measured=read(base/"retarget-validation-micro-result.json");assert measured["decision"]=="PROCEED_TO_RUNTIME"
prepared_path=Path(measured["prepared"]);prepared=read(prepared_path)
for p,h in {**measured["hashes"],**prepared["sources"]}.items():assert sha(p)==h,p
out=Path(tempfile.mkdtemp(prefix="retarget-validation-runtime-",dir=base));iso=out/"isolated-root"
workspace=tomllib.loads((root/"Cargo.toml").read_text(encoding="utf-8"));sources={};edits=[]
for member in workspace["workspace"]["members"]:
    shutil.copytree(root/member,iso/member,ignore=shutil.ignore_patterns("target",".git","artifacts","__pycache__",".aigame"))
for folder in ["schemas","fixtures/engine","fixtures/r10/native-render-2d/capabilities",".cargo"]:
    shutil.copytree(root/folder,iso/folder,ignore=shutil.ignore_patterns("target",".git","artifacts","__pycache__",".aigame"))
for name in ["Cargo.toml","Cargo.lock","rust-toolchain.toml"]:shutil.copyfile(root/name,iso/name)
for p in iso.rglob("*"):
    if p.is_file():sources[str(root/p.relative_to(iso))]=sha(p)
for p in [iso/"Cargo.toml",*[iso/m/"Cargo.toml" for m in workspace["workspace"]["members"]]]:
    original=root/p.relative_to(iso);text=p.read_text(encoding="utf-8")
    for path in set(re.findall(r'path = "([^"]+)"',text)):
        dest=(original.parent/path).absolute()
        # Resolve '..' for the manifest dependency path only (not thousands of bindings).
        dest=dest.resolve()
        if dest.is_relative_to(root/"third-party"):text=text.replace('path = "'+path+'"',"path = "+json.dumps(dest.as_posix()))
    p.write_text(text,encoding="utf-8")
manifest=iso/"crates/engine-runtime/Cargo.toml";text=manifest.read_text(encoding="utf-8")
text=text.replace("[package]","[package]\nautobins = false",1).replace("[dependencies]",'[[bin]]\nname = "game-runtime-retarget-validation"\npath = "src/bin/game-runtime.rs"\n\n[dependencies]',1)
manifest.write_text(text,encoding="utf-8")
for name in prepared["runtimeFiles"]:
    src=prepared_path.parent/"workspace/animation"/name;assert sha(src)==prepared["candidateHashes"][str(src)]
    dest=iso/"crates/animation"/name;shutil.copyfile(src,dest);edits.append(dict(source=str(src),target=str(dest),sha256=sha(dest)))
baseline_path=base/"clock-promoted-runtime-nc1j6a_4/result.json";baseline=read(baseline_path)
exe=next(p for p in baseline["binaries"] if p.endswith("game-runtime.exe"));assert sha(exe)==baseline["binaries"][exe]
expected=read(root/"docs/development/contracts/N08-CLOCK-CANDIDATE-RUNTIME.json")
method=dict(identity="n08-retarget-validation-runtime/1",productionChanged=False,qualification="NOT_RUN",
            baseline=str(baseline_path),baselineExecutable=exe,baselineSha256=sha(exe),prepared=str(prepared_path),
            expectedCounts=expected["expectedTestCounts"],expectedNames=expected["expectedTestNames"],
            sourceHashes=sources,edits=edits,createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
            scope="Current source copied; only two measured animation changes. No diagnostic trace hooks or runtime scheduling changes. Historical test names reused as identities only.")
(out/"method.json").write_text(json.dumps(method,indent=2),encoding="utf-8")
print(json.dumps(dict(out=str(out),stage="PREPARED")),flush=True)
runs=[]
filters=["native_program::animation_","native_program::advance_controller_tests::","native_session::"]
for i in range(4):
    args=["cargo","test" if i<3 else "build","--locked","--offline","--release","--manifest-path",str(iso/"Cargo.toml"),"--target-dir",str(root/"target"),"-p","ai-game-runtime"]
    args+=["--lib",filters[i],"--","--test-threads=1"] if i<3 else ["--bin","game-runtime-retarget-validation"]
    log=out/f"cargo-{i}.log"
    with log.open("w",encoding="utf-8") as f:run=subprocess.run(args,cwd=root,stdout=f,stderr=subprocess.STDOUT,timeout=1200,creationflags=subprocess.CREATE_NO_WINDOW)
    text=log.read_text(encoding="utf-8");cases=re.findall(r"^test (\S+) \.\.\. (ok|FAILED|ignored)$",text,re.M)
    ok=run.returncode==0
    if i<3:
        ok=ok and len(cases)==method["expectedCounts"][i] and all(s=="ok" for _,s in cases) and "0 failed; 0 ignored;" in text
        if i<2:ok=ok and sorted(n.split("::")[-1] for n,_ in cases)==method["expectedNames"][i]
    runs.append(dict(command=args,exit=run.returncode,status="PASS" if ok else "FAIL",cases=cases,log=str(log),sha256=sha(log)))
    (out/"runs.json").write_text(json.dumps(runs,indent=2),encoding="utf-8")
    print(json.dumps(dict(stage=i,status=runs[-1]["status"],cases=len(cases))),flush=True)
    assert ok,text[-4000:]
for p,h in sources.items():assert sha(p)==h,p
assert sha(exe)==method["baselineSha256"]
binary=out/"game-runtime.exe";shutil.copyfile(root/"target/release/game-runtime-retarget-validation.exe",binary)
ui=root/"target/release/ui-runtime-v2.exe"
hashes={**sources,str(prepared_path):sha(prepared_path),str(out/"method.json"):sha(out/"method.json"),
        str(base/"retarget-validation-micro-result.json"):sha(base/"retarget-validation-micro-result.json"),str(Path(__file__).absolute()):sha(__file__)}
for p in iso.rglob("*"):
    if p.is_file():hashes[str(p)]=sha(p)
result=dict(identity="n08-studio-commit-clock-build/1",status="PASS",productionChanged=False,qualification="NOT_RUN",
            runs=runs,changedInputs=[],hashes=hashes,binaries={str(binary):sha(binary),str(ui):sha(ui)})
(out/"result.json").write_text(json.dumps(result,indent=2),encoding="utf-8")
print(json.dumps(dict(result=str(out/"result.json"))),flush=True)
