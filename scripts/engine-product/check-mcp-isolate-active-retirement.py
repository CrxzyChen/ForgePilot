"""Run the original active-retirement cases/100ms collector on the source entry.

Only launch identity, module addresses and receipt identity change. Keep the
original active native ticks, cancellation, EOF, stopped-reader and assertions.
The installed Rust/Electron launcher is not claimed by this source check.
"""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
ACTOR = ROOT / 'scripts/engine/check-r17-mcp-active-retirement.mjs'
COLLECTOR = ROOT / 'scripts/engine/measure-r17-mcp-active-retirement.py'
out = Path(tempfile.mkdtemp(prefix='mcp-active-source-', dir=ROOT / 'artifacts/engine-product/N08'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
changes = []


def replace(source, before, after):
    assert source.count(before) == 1, before
    changes.append(dict(before=before, after=after))
    return source.replace(before, after)


source = ACTOR.read_text(encoding='utf8')
source = replace(source, "const config = engineMcpLaunch(prepared.applicationRoot, prepared.runtimeExecutable, '', null), beforeUnixMs = Date.now();",
    "const config = {command: process.execPath, args: [prepared.entry, '--project', root], env: prepared.env}, beforeUnixMs = Date.now();")
source = replace(source, "'R17', 'r17-studio-ai-delivery/1', 'P88-02-mcp-active-retirement', 'ACTUAL_PRIVATE_ACTIVE_NATIVE_RETIREMENT'",
    "'N08', 'engine-mcp-isolate-capacity/1', 'mcp-isolate-active-retirement', 'ACTUAL_SOURCE_ACTIVE_NATIVE_RETIREMENT'")
source = re.sub(r"from '([.]{1,2}/[^']+)'", lambda m: "from '" + (ACTOR.parent/m[1]).resolve().as_uri() + "'", source)
actor = out / 'actor.mjs'
actor.write_text(source, encoding='utf8')
dependency_script = out / 'dependencies.mjs'
dependency_script.write_text("""import {build} from 'esbuild';
const r=await build({entryPoints:['studio/server/engine-mcp-server.ts','studio/workspace/runtime-session-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:'unused',metafile:true,logLevel:'silent'});
console.log(JSON.stringify(Object.keys(r.metafile.inputs)));
""", encoding='utf8')
dependencies = json.loads(subprocess.check_output(['node', str(dependency_script)], cwd=ROOT, text=True, encoding='utf8'))
inputs = [Path(__file__).resolve(), ACTOR, COLLECTOR, actor, dependency_script,
    ROOT/'docs/development/contracts/N08-MCP-ISOLATE-CAPACITY.md', ROOT/'package-lock.json',
    ROOT/'target/debug/game-runtime.exe', ROOT/'target/debug/kernelctl.exe',
    ROOT/'target/debug/ai-game-player.exe', *[ROOT/p for p in dependencies]]
prepared = out / 'prepared.json'
prepared.write_text(json.dumps(dict(sources={str(p): sha(p) for p in inputs}, copied={}, hashes={},
    entry=str(ROOT/'studio/server/engine-mcp-server.ts'), env=dict(
        AIGAME_STUDIO_ROOT=str(ROOT), AIGAME_STUDIO_THREAD_BINDING='',
        AIGAME_STUDIO_WORLD_RUNTIME=str(ROOT/'target/debug/game-runtime.exe'),
        AIGAME_STUDIO_GAME_RUNTIME=str(ROOT/'target/debug/ai-game-player.exe'),
        AIGAME_STUDIO_KERNEL_CLI=str(ROOT/'target/debug/kernelctl.exe'))), indent=2), encoding='utf8')
source = COLLECTOR.read_text(encoding='utf8')
source = replace(source, 'ROOT = Path(__file__).resolve().parents[2]', f'ROOT = Path({str(ROOT)!r})')
source = replace(source, "ACTOR = ROOT / 'scripts/engine/check-r17-mcp-active-retirement.mjs'", f'ACTOR = Path({str(actor)!r})')
source = replace(source, 'assert len(roots) == len(electron_roots) == 3, (roots, electron_roots)',
    'assert len(roots) == 3 and len(electron_roots) == 0, (roots, electron_roots) # Source Node entry, no Rust/Electron wrapper.')
collector = out / 'collector.py'
collector.write_text(source, encoding='utf8')
(out/'method.json').write_text(json.dumps(dict(identity='engine-mcp-isolate-active-source/1', changes=changes,
    originalActorSha256=sha(ACTOR), originalCollectorSha256=sha(COLLECTOR), actorSha256=sha(actor), collectorSha256=sha(collector),
    sourceEntryOnly=True, installation=False, performanceQualification='NOT_RUN'), indent=2), encoding='utf8')
print(json.dumps(dict(method=str(out/'method.json'))), flush=True)
result = subprocess.run([sys.executable, '-X', 'utf8', str(collector), str(prepared)], cwd=ROOT)
sys.exit(result.returncode)
