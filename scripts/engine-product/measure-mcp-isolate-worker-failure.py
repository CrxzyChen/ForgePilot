"""Keep the native 100ms collector; select the one new source Worker crash case."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
COLLECTOR = ROOT/'scripts/engine/measure-r17-mcp-active-retirement.py'
ACTOR = ROOT/'scripts/engine-product/check-mcp-isolate-worker-failure.mjs'
out = Path(tempfile.mkdtemp(prefix='mcp-worker-failure-', dir=ROOT/'artifacts/engine-product/N08'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
profile = json.loads((ROOT/'docs/testing/R17-MCP-ACTIVE-RETIREMENT-v1.json').read_text(encoding='utf8'))
profile.update(identity='engine-mcp-worker-failure/1', cases=['worker-failure-with-active-native-test'],
    trigger='Same actual advance and 300ms active interval; test preload throws in the ordinary MCP request Worker. External OS PID+birth must retire; no child close callback or rollback inferred.')
profile_path = out/'profile.json'; profile_path.write_text(json.dumps(profile, indent=2), encoding='utf8')
dependency_script = out/'dependencies.mjs'
dependency_script.write_text("""import {build} from 'esbuild';
const r=await build({entryPoints:['studio/server/engine-mcp-server.ts','studio/workspace/runtime-session-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:'unused',metafile:true,logLevel:'silent'});console.log(JSON.stringify(Object.keys(r.metafile.inputs)));
""", encoding='utf8')
deps = json.loads(subprocess.check_output(['node', str(dependency_script)], cwd=ROOT, text=True, encoding='utf8'))
inputs = [Path(__file__).resolve(), COLLECTOR, ACTOR, profile_path, dependency_script,
    ROOT/'docs/development/contracts/N08-MCP-ISOLATE-CAPACITY.md', ROOT/'package-lock.json',
    ROOT/'scripts/engine/r17-active-native-observer.mjs', ROOT/'target/debug/game-runtime.exe', ROOT/'target/debug/kernelctl.exe',
    ROOT/'target/debug/ai-game-player.exe', *[ROOT/p for p in deps]]
prepared = out/'prepared.json'; prepared.write_text(json.dumps(dict(sources={str(p):sha(p) for p in inputs},
    profile=str(profile_path), entry=str(ROOT/'studio/server/engine-mcp-server.ts'), env=dict(AIGAME_STUDIO_ROOT=str(ROOT),
    AIGAME_STUDIO_THREAD_BINDING='', AIGAME_STUDIO_WORLD_RUNTIME=str(ROOT/'target/debug/game-runtime.exe'),
    AIGAME_STUDIO_GAME_RUNTIME=str(ROOT/'target/debug/ai-game-player.exe'), AIGAME_STUDIO_KERNEL_CLI=str(ROOT/'target/debug/kernelctl.exe'))), indent=2), encoding='utf8')
source = COLLECTOR.read_text(encoding='utf8'); changes = []
for before, after in [
    ('ROOT = Path(__file__).resolve().parents[2]', f'ROOT = Path({str(ROOT)!r})'),
    ("PROFILE = ROOT / 'docs/testing/R17-MCP-ACTIVE-RETIREMENT-v1.json'", f'PROFILE = Path({str(profile_path)!r})'),
    ("ACTOR = ROOT / 'scripts/engine/check-r17-mcp-active-retirement.mjs'", f'ACTOR = Path({str(ACTOR)!r})'),
    ('assert len(roots) == len(electron_roots) == 3, (roots, electron_roots)',
     "assert len(roots) == 1 and not electron_roots, (roots, electron_roots)\n    assert any(p['pid'] == receipt['cases'][0]['details']['nativePid'] and p['name'].lower() == 'game-runtime.exe' for p in owners.values()), 'Active native process absent from OS capture'")]:
    assert source.count(before) == 1, before
    source = source.replace(before, after); changes.append(dict(before=before, after=after))
collector = out/'collector.py'; collector.write_text(source, encoding='utf8')
(out/'method.json').write_text(json.dumps(dict(identity='engine-mcp-worker-failure-observation/1', changes=changes,
    originalCollectorSha256=sha(COLLECTOR), collectorSha256=sha(collector), sourceEntryOnly=True,
    forcedGc=False, performanceQualification='NOT_RUN', installation=False), indent=2), encoding='utf8')
print(json.dumps(dict(method=str(out/'method.json'))), flush=True)
sys.exit(subprocess.run([sys.executable, '-X', 'utf8', str(collector), str(prepared)], cwd=ROOT).returncode)
