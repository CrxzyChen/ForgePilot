"""Review the trace-view delta and reuse its unchanged executed projection checks."""
import difflib
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


bindings = {}


def bind(path, expected=None):
    path = Path(path).resolve(); digest = sha(path)
    assert expected is None or digest == expected, str(path)
    bindings[str(path)] = digest
    return dict(path=str(path), sha256=digest)


delivery_path = ROOT/'artifacts/engine-functional/r17-ordinary-approval-isolation/desktop-c0uv3zyo/prepared.json'
gate_path = ROOT/'artifacts/engine-functional/R18/native-observation-view/run-iVnaEk/result.json'
delivery, gate = read(delivery_path), read(gate_path)
assert gate['status'] == 'PASS' and gate['failures'] == gate['skips'] == gate['changedInputs'] == []
expected = ['large-render-payload-small-selected-observation', 'exact-and-over-complete-response-boundary',
            'stale-missing-null-and-filter-rejections', 'discovery-selection-and-existing-view-semantics']
assert [(case['id'], case['status']) for case in gate['cases']] == [(name, 'PASS') for name in expected]
for field in ['hashes', 'artifactHashes']:
    for path, digest in gate[field].items():
        bind(path, digest)
out = Path(tempfile.mkdtemp(prefix='observation-applicability-', dir=ROOT/'artifacts/engine-functional/r17-current-candidate-functional'))
wanted = {'studio/workspace/runtime-report-view.ts', 'studio/server/engine-mcp-server.ts'}
rows = []
for map_path in (Path(delivery['applicationRoot'])/'dist/electron').glob('**/*.map'):
    if not wanted:
        break
    source_map = read(map_path)
    for name, content in zip(source_map.get('sources', []), source_map.get('sourcesContent', [])):
        for target in list(wanted):
            if not content or not name.replace('\\', '/').endswith('/'+target):
                continue
            digest = hashlib.sha256(content.encode()).hexdigest()
            if digest != delivery['sources'][target]:
                continue
            bind(map_path, delivery['hashes'][str(map_path)])
            current_path = ROOT/target
            current = current_path.read_bytes().decode('utf8')
            old_normal, new_normal = content.replace('\r', ''), current.replace('\r', '')
            if target.endswith('engine-mcp-server.ts'):
                description = 'Read bounded current runtime evidence. Large traces return summaries; page collections using expectedTraceId from the summary to reject changed runs.'
                extended = description+' Use section=observation with semantic components for the selected native observation without the render snapshot; complete returned JSON remains limited to 1 MiB.'
                assert old_normal.count(description) == 1 and old_normal.replace(description, extended) == new_normal
                scope = 'Only the runtime.read_trace tool description changed after line-ending normalization. Dispatch and authorization code are unchanged.'
            else:
                assert any(Path(p).resolve() == current_path and h == sha(current_path) for p, h in gate['hashes'].items())
                scope = 'Added bounded detached observation view, shared discovery and identity placement. Existing unchanged four-case execution covers response boundary, stale/missing/null/filter errors and default summary/all behavior; broader diagnostic paths remain separate.'
            before = out/(Path(target).stem+'-before.ts'); before.write_bytes(content.encode())
            diff = out/(Path(target).stem+'.diff')
            diff.write_text(''.join(difflib.unified_diff(old_normal.splitlines(True), new_normal.splitlines(True), fromfile=str(before), tofile=str(current_path))), encoding='utf8')
            rows.append(dict(source=bind(current_path), before=bind(before, digest), sourceMap=bind(map_path), diff=bind(diff), scope=scope))
            wanted.remove(target)
assert not wanted
bind(delivery_path); bind(gate_path); bind(__file__)
record = dict(identity='r17-observation-source-applicability/1', status='VERIFIED_TRACE_PROJECTION_AND_MCP_DESCRIPTION_SCOPE',
              sources=rows, reusedGate=bind(gate_path), reusedCases=4, newExecutions=0, bindings=bindings,
              remaining='Other diagnostic/replay/build and registry dependencies still need original-case applicability reconciliation. This does not complete a whole original case.',
              qualification='NOT_RUN', formalAdmission=False, originalCasesCompleted=[])
(out/'record.json').write_text(json.dumps(record, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(record=bind(out/'record.json'), reusedCases=4, unchangedGateInputs=len(gate['hashes']))))
