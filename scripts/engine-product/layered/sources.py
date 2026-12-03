"""Source identities for the N11 migration; never infer identity from Git HEAD."""
from pathlib import Path
import hashlib, json, subprocess
ROOT = Path(__file__).resolve().parents[3]
NATIVE_ROOTS = ["crates", "schemas", "third-party/rapier2d", "third-party/rapier3d",
 "third-party/parry3d", "third-party/recastnavigation-rs", "third-party/wgpu-hal", "third-party/cpal",
 "third-party/accesskit-windows", "third-party/accesskit-atspi-common", "third-party/accesskit-macos",
 "studio/runtime-host/native-clock", "studio/electron/native-launcher", "fixtures/engine", "packaging/mobile", "packaging/web"]
HOST_ROOTS = ["studio", "lib", "sdk", "schemas"]
EXTENSIONS = {".rs", ".wgsl", ".json", ".toml", ".lock", ".c", ".cc", ".cpp",
 ".h", ".hpp", ".cmake", ".js", ".mjs", ".ts", ".tsx", ".txt", ".wasm", ".bin", ".hex", ".ttf", ".otf", ".m", ".java", ".xml", ".plist", ".html", ".css"}
FIXED = ["Cargo.toml", "Cargo.lock", "third-party/cpal/Cargo.lock", "rust-toolchain.toml", ".cargo/config.toml",
 "third-party/ai-game-sans-sc/AIGameSansSC.ttf", "third-party/noto-sans-sc/NotoSansSC.ttf",
 "third-party/noto-sans-sc/OFL.txt"]
def sha(path):
 with Path(path).open("rb") as f: return hashlib.file_digest(f, "sha256").hexdigest()
def inventory(roots, extra=()):
 paths=subprocess.check_output(["rg","--files","--hidden",*roots,"-g","!**/target/**","-g","!**/.git/**"],cwd=ROOT,text=True).splitlines()
 selected={Path(p).as_posix() for p in paths if Path(p).suffix in EXTENSIONS or Path(p).name in ("CMakeLists.txt","Cargo.toml.orig","LOCAL-CHANGES.md","UPSTREAM.json")}
 selected.update(Path(p).as_posix() for p in paths if Path(p).as_posix().startswith(("third-party/wgpu-hal/", "third-party/cpal/", "third-party/accesskit-")))
 selected.update(extra)
 assert len(selected)<=30000 and sum((ROOT/p).stat().st_size for p in selected)<=512*1024*1024
 return {p:sha(ROOT/p) for p in sorted(selected)}
def native_sources(): return inventory(NATIVE_ROOTS,FIXED)
def host_sources(): return inventory(HOST_ROOTS,["package.json","package-lock.json"])
def write_new(path,value):
 path=Path(path); path.parent.mkdir(parents=True,exist_ok=True)
 with path.open("x",encoding="utf8") as f: json.dump(value,f,ensure_ascii=False,indent=2);f.write("\n")
