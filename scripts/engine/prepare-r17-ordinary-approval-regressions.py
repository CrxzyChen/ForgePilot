"""Bind unchanged authorization and complete-review actors to the new private build."""
import hashlib
import json
from pathlib import Path
import re
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):
    with Path(p).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()
def save(p, value):
    p.write_text(json.dumps(value, indent=2, ensure_ascii=False) + '\n', encoding='utf8')
prepared_path = Path(sys.argv[1]).resolve()
prepared = read(prepared_path)
assert prepared['status'] == 'PREPARED_CURRENT_BUILD_NOT_GUI_OR_LATENCY'
for p, h in (prepared['sources'] | prepared['copied'] | prepared['hashes']).items():
    assert sha(p) == h, p
base = ROOT / 'artifacts/engine-functional/r17-ordinary-approval-isolation'
out = Path(tempfile.mkdtemp(prefix='regressions-', dir=base))

original = ROOT / 'scripts/engine/check-r17-authorization-integration.mjs'
profile_path = ROOT / 'docs/testing/R17-AUTHORIZATION-INTEGRATION-v1.json'
profile = read(profile_path)
profile['preparedDelivery'] = str(prepared_path)
save(out / 'authorization-profile.json', profile)
source = original.read_text(encoding='utf8')
needle = "'docs/testing/R17-AUTHORIZATION-INTEGRATION-v1.json'"
assert source.count(needle) == 1
projected = source.replace(needle, json.dumps(str(out / 'authorization-profile.json')))
def relocate(source, original):
    return re.sub(r"from '([.][^']+)'", lambda m: 'from ' + json.dumps((original.parent / m.group(1)).resolve().as_uri()), source)
authorization = out / 'authorization.mjs'
authorization.write_text(relocate(projected, original), encoding='utf8')

resource_receipt_path = ROOT / 'artifacts/engine-functional/R17/P88-01-workbench-resource-review/run-lLPD4h/result.json'
resource_receipt = read(resource_receipt_path)
assert resource_receipt['status'] == 'PASS'
assert resource_receipt['failures'] == resource_receipt['skips'] == resource_receipt['changedInputs'] == []
resource_config = Path(next(p for p in resource_receipt['artifactHashes'] if p.endswith('config.json')))
assert sha(resource_config) == resource_receipt['artifactHashes'][str(resource_config)]
fixture = read(resource_config)
# Reuse the fixture's exact authoritative bytes, not its old compiled application.
fixture_inputs = {p: h for p, h in resource_receipt['hashes'].items()
                  if Path(p).is_relative_to(Path(fixture['root']))}
assert fixture_inputs
for p, h in fixture_inputs.items():
    assert sha(p) == h, p
fixture['appRoot'] = prepared['applicationRoot']
fixture_path = out / 'resource-fixture.json'
save(fixture_path, fixture)
original_gui = ROOT / 'scripts/engine/check-r17-workbench-complete-review.mjs'
source = original_gui.read_text(encoding='utf8')
start = source.index('const receipt=')
end = source.index('assert.equal(fixture.extraFormats', start)
replacement = '''const receipt=process.argv[2];assert(receipt);const delivery=readJson(receipt);
assert.equal(delivery.status,'PREPARED_CURRENT_BUILD_NOT_GUI_OR_LATENCY');
for(const[p,h]of Object.entries({...delivery.sources,...delivery.copied,...delivery.hashes}))assert.equal(hashFile(p),h,p);
const fixture=readJson(FIXTURE_PATH);
const fixtureInputs=FIXTURE_INPUTS;
for(const[p,h]of Object.entries(fixtureInputs))assert.equal(hashFile(p),h,p);
const source={hashes:{...delivery.sources,...delivery.copied,...fixtureInputs,[FIXTURE_PATH]:hashFile(FIXTURE_PATH)},artifactHashes:delivery.hashes};
'''.replace('FIXTURE_PATH', json.dumps(str(fixture_path))).replace('FIXTURE_INPUTS', json.dumps(fixture_inputs))
projected = source[:start] + replacement + source[end:]
assert projected.split('assert.equal(fixture.extraFormats', 1)[1] == source.split('assert.equal(fixture.extraFormats', 1)[1]
gui = out / 'complete-review.mjs'
gui.write_text(relocate(projected, original_gui), encoding='utf8')
bindings = {str(p): sha(p) for p in [Path(__file__), prepared_path, original, original_gui,
    profile_path, resource_receipt_path, resource_config, fixture_path,
    out / 'authorization-profile.json', authorization, gui, ROOT / 'scripts/engine/r17-workbench-complete-review-probe.mjs']}
save(out / 'method.json', dict(status='FROZEN_BEFORE_REGRESSION_EXECUTION', bindings=bindings,
    sourceFixtureBindings=fixture_inputs, prepared=str(prepared_path), authorization=str(authorization), gui=str(gui),
    scope='Build/fixture substitution only. Original 15 authorization cases and original 18 GUI cases, assertions, probe and application/undo paths remain unchanged. Source fixture hashes checked; old build acceptance is not carried forward.',
    qualification='NOT_RUN', formalAdmission=False))
print(json.dumps(dict(out=str(out), authorization=str(authorization), gui=str(gui), prepared=str(prepared_path))))
