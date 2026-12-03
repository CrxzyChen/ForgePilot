"""One-shot additive host wiring, after frozen actual command rejection."""
from pathlib import Path
import json

root = Path(__file__).resolve().parents[2]
baseline = json.loads((root/'artifacts/engine-functional/R17/player-diagnostic-commands-v9/run-Quva8T/result.json').read_text())
assert len(baseline['failures']) == 4 and all('PLAYER_DIAGNOSTIC_ARGUMENT' in c['error'] for c in baseline['cases'])

def edit(path, transform):
    p = root/path
    old = p.read_text(encoding='utf8')
    new = transform(old)
    assert new != old, path
    p.write_text(new, encoding='utf8', newline='\n')

def contract(s):
    assert 'native-player-control/8' not in s
    s = "import { validatePlayerUploadSnapshot, type PlayerUploadSnapshot } from './native-player-uploads.ts';\n" + s
    s = s.replace("| 'native-player-control/7';", "| 'native-player-control/7' | 'native-player-control/8';")
    s = s.replace("  { status: 'CONTROLLER_GPU_OBSERVED';", "  { status: 'UPLOADS_OBSERVED'; data: PlayerUploadSnapshot; error: null } |\n  { status: 'CONTROLLER_GPU_OBSERVED';")
    s = s.replace("protocol === 'native-player-control/7'", "(protocol === 'native-player-control/7' || protocol === 'native-player-control/8')")
    s = s.replace("    else if (v.status === 'AUDIO')", "    else if (v.status === 'UPLOADS_OBSERVED' && protocol === 'native-player-control/8') validatePlayerUploadSnapshot(v.data);\n    else if (v.status === 'AUDIO')")
    return s
edit('studio/contracts/native-player-control.ts', contract)

def client(s):
    assert 'readRendererUploads' not in s
    s = s.replace("| 'read-controller-gpu' |", "| 'read-controller-gpu' | 'read-renderer-uploads' |")
    s = s.replace("this.#protocol !== 'native-player-control/7'", "this.#protocol !== 'native-player-control/7' && this.#protocol !== 'native-player-control/8'")
    s = s.replace('  async audioRequest(', "  async readRendererUploads() {\n    if (this.#protocol !== 'native-player-control/8') throw failure('PLAYER_CONTROL_VERSION');\n    return this.#request({ op: 'read-renderer-uploads' });\n  }\n  async audioRequest(")
    s = s.replace("p.operation.op === 'audio-device' ? 'AUDIO'", "p.operation.op === 'read-renderer-uploads' ? 'UPLOADS_OBSERVED' : p.operation.op === 'audio-device' ? 'AUDIO'")
    return s
edit('studio/runtime-host/adapters/native-player-control-client.ts', client)

def service(s):
    assert 'const v9' not in s
    s = s.replace('type Version =', "const v9 = 'native-player-diagnostic-session/9';\ntype Version =")
    s = s.replace('| typeof v8;', '| typeof v8 | typeof v9;')
    s = s.replace('args.version !== v8', 'args.version !== v8 && args.version !== v9')
    s = s.replace("command === 'player.diagnostics.controller-gpu' ||", "command === 'player.diagnostics.uploads' || command === 'player.diagnostics.controller-gpu' ||")
    s = s.replace('session.version !== v8', 'session.version !== v8 && session.version !== v9')
    s = s.replace('session.version === v8', '(session.version === v8 || session.version === v9)')
    s = s.replace('version === v8 ?', "version === v9 ? 'native-player-control/8' : version === v8 ?")
    s = s.replace("    const controller =", "    const uploads = command === 'player.diagnostics.uploads';\n    if (uploads && (session.version !== v9 || !(session.diagnostic instanceof NativePlayerControlClient))) throw error('PLAYER_DIAGNOSTIC_VERSION');\n    const controller =")
    s = s.replace('sample = controller ?', 'sample = uploads ? await (session.diagnostic as NativePlayerControlClient).readRendererUploads() : controller ?')
    s = s.replace("scope: controller ?", "scope: uploads ? 'next-render-attempt-sprite-cpu-upload-calls' : controller ?")
    return s
edit('studio/workspace/player-diagnostic-service.ts', service)
edit('studio/commands/player-diagnostic-commands.ts', lambda s: s.replace("'player.diagnostics.controller-gpu']", "'player.diagnostics.controller-gpu', 'player.diagnostics.uploads']"))
edit('studio/server/mcp-wire-admission.ts', lambda s: s.replace("  'player.diagnostics.controller-gpu': 1048576,", "  'player.diagnostics.controller-gpu': 1048576,\n  'player.diagnostics.uploads': 1048576,"))

def mcp(s):
    assert "case 'player.diagnostics.uploads':" not in s
    s = s.replace("'native-player-diagnostic-session/8']", "'native-player-diagnostic-session/8','native-player-diagnostic-session/9']")
    s = s.replace('No release build. Version 8', 'No release build. Version 9 adds explicit next-render-attempt sprite CPU upload calls with source bindings; these are not GPU completion timing. Version 8')
    for a,b in [('versions 3/4/5/6/7/8 support','versions 3/4/5/6/7/8/9 support'),('versions 2/3/4/5/6/7/8 support','versions 2/3/4/5/6/7/8/9 support'),('Versions 2-8:','Versions 2-9:'),('Versions 3-8:','Versions 3-9:'),('Versions 6-8 include','Versions 6-9 include'),('Version 8 additionally','Versions 8/9 additionally'),('Versions 7/8:','Versions 7/8/9:'),('Versions 4-8:','Versions 4-9:'),('Versions 5-8 measure','Versions 5-9 measure')]:
        s=s.replace(a,b)
    s = s.replace("  ['player.diagnostics.controller-gpu',", "  ['player.diagnostics.uploads', 'Version 9 only: read bounded actual sprite buffer initialization/write CPU calls in the next renderer attempt. Source Tick/session/revision and device/attempt context identify consumed presentation; known component-field dependencies are not causal proof. Explicit dropped/unattributed events, failed/deferred outcome and excluded categories. Compiler source bindings require a fresh raw-source hash check before navigation. No GPU completion timing, performance qualification, polling, history or retry.', { type: 'object', properties: { sessionId: { type: 'string', maxLength: 107 } }, required: ['sessionId'], additionalProperties: false }],\n  ['player.diagnostics.controller-gpu',")
    s = s.replace("    case 'player.diagnostics.controller-gpu':", "    case 'player.diagnostics.uploads':\n    case 'player.diagnostics.controller-gpu':")
    return s
edit('studio/server/engine-mcp-server.ts', mcp)
print('Host v9 wiring applied; validation pending.')
