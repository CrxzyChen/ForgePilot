"""Build the workspace's arm64 Android Player and bind it to its source inventory."""
import argparse
import json
import os
from pathlib import Path
import platform
import subprocess
import sys
import tempfile


REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "scripts/engine-product/layered"))
from sources import host_sources, native_sources, sha


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--android-sdk", required=True, type=Path)
    parser.add_argument("--receipt", required=True, type=Path)
    parser.add_argument("--rust-sysroot", type=Path, help="Optional extracted Android rust-std sysroot for the pinned rustc")
    args = parser.parse_args()
    target = "aarch64-linux-android"
    config = json.loads((REPO / "packaging/mobile/toolchain.json").read_text())["android"]
    ndk = args.android_sdk.resolve() / "ndk" / config["ndk"]
    windows = platform.system() == "Windows"
    host = {"Windows":"windows-x86_64", "Darwin":"darwin-x86_64", "Linux":"linux-x86_64"}[platform.system()]
    llvm = ndk / "toolchains/llvm/prebuilt" / host
    tools = llvm / "bin"
    exe = ".exe" if windows else ""
    clang = tools / ("clang" + exe)
    if not clang.is_file():
        parser.error(f"Missing NDK compiler at {clang}")
    api = target + str(config["minimumApi"])
    resource_dir=Path(subprocess.check_output([str(clang),"-print-resource-dir"],text=True).strip())
    env = dict(os.environ)
    env.update(
        ANDROID_NDK_HOME=str(ndk), ANDROID_NDK_ROOT=str(ndk),
        CC_aarch64_linux_android=str(clang), CXX_aarch64_linux_android=str(tools / ("clang++" + exe)),
        AR_aarch64_linux_android=str(tools / ("llvm-ar" + exe)),
        CFLAGS_aarch64_linux_android="--target=" + api, CXXFLAGS_aarch64_linux_android="--target=" + api,
        CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER=str(clang),
        BINDGEN_EXTRA_CLANG_ARGS_aarch64_linux_android=(
            f'--target={api} --sysroot="{(llvm / "sysroot").as_posix()}" '
            f'-resource-dir="{resource_dir.as_posix()}"'
        ),
    )
    if windows:
        env["LIBCLANG_PATH"] = str(tools)
    flags = ["-Clink-arg=--target=" + api]
    if args.rust_sysroot:
        flags.append("--sysroot=" + str(args.rust_sysroot.resolve()))
    env.setdefault("CARGO_BUILD_JOBS", "6")
    # The bundled QuickJS C atom table misinitializes on tested ARM64 runners
    # when NDK r30 loop-vectorizes it at O2/O3. Limit this Android dependency.
    cmd = ["cargo", "--config", "profile.release.package.rquickjs-sys.opt-level=1",
           "--config", f"target.{target}.rustflags={json.dumps(flags)}",
           "build", "--release", "--locked", "-p", "ai-game-player-mobile-entry", "--target", target, "--lib"]
    sources = native_sources()
    status = subprocess.run(cmd, cwd=REPO, env=env).returncode
    if status:
        return status
    if sources != native_sources():
        raise RuntimeError("Native sources changed during the Android build")
    binary = Path(env.get("CARGO_TARGET_DIR", REPO / "target")).resolve() / target / "release/libaigame_mobile.so"
    receipt = {
        "version": "mobile-native-build/1", "contentIndexVersions": [1, 2], "buildProfile":"release", "target":target, "command":cmd,
        "binary":str(binary), "binarySha256":sha(binary), "source":sources, "hostSource":host_sources(),
        "sourcesUnchanged":True, "exit":0, "status":"PASS_BUILD_ONLY",
        "tools":{"rustc":subprocess.check_output(["rustc","--version"], cwd=REPO,text=True).strip(),
                 "ndk":config["ndk"],"compiler":str(clang),"abiBuilderSha256":sha(__file__)},
    }
    output=args.receipt.resolve()
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=output.parent, delete=False) as handle:
        json.dump(receipt, handle, separators=(",",":"),ensure_ascii=False)
        candidate=Path(handle.name)
    candidate.replace(output)
    print(output, flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
