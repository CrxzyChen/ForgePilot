"""Bind the built production bytes after a cfg(test)-only fixture correction."""
import hashlib
import json
from pathlib import Path
import tempfile


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def ref(path):
    return {'path': str(Path(path).resolve()), 'sha256': sha(path)}


build_path = Path('artifacts/engine-functional/r18-current-release/prepared-kyssva/build-binding.json').resolve()
build = read(build_path)
assert sha(build_path) == '4a386c23d2a12aa92c4bf801c26c3e8f3cb62345c3a6250cafb445980010a282'
test_path = Path('crates/engine-runtime/src/native_program/animation_controller_tests.rs').resolve()
snapshot = Path('artifacts/engine-functional/r18-controller-field-schema/baseline-tL11Kz/animation_controller_tests-before-fixture-fix.rs').resolve()
drift = [p for p, h in build['sourceHashes'].items() if sha(p) != h]
assert drift == [str(test_path)], drift
assert sha(snapshot) == build['sourceHashes'][str(test_path)]
module = Path('crates/engine-runtime/src/native_program.rs').resolve()
assert '#[cfg(test)]\nmod animation_controller_tests;' in module.read_text(encoding='utf-8')
dependencies = []
for executable in build['executables']:
    assert sha(executable['path']) == executable['sha256']
    assert not executable['compilerProfile']['test']
    dep = Path(executable['cargoOutputExecutable']).with_suffix('.d')
    assert 'animation_controller_tests.rs' not in dep.read_text(encoding='utf-8')
    dependencies.append(ref(dep))
for p, h in build['protectedHashes'].items():
    assert sha(p) == h, p
test_log = Path('artifacts/engine-functional/r18-controller-field-schema/baseline-tL11Kz/candidate-animation-tests-v2.txt')
assert '48 passed; 0 failed; 0 ignored; 0 measured; 190 filtered out' in test_log.read_text(encoding='utf-8')
assert read(test_log.with_name('candidate-animation-tests-v2-exit.json'))['exitCode'] == 0
out = Path(tempfile.mkdtemp(prefix='admission-', dir='artifacts/engine-functional/r18-controller-field-schema')).resolve()
build['sourceHashes'][str(test_path)] = sha(test_path)
build['currentSourceApplicability'] = {
    'status': 'EXACT_PRODUCTION_PLUS_CFG_TEST_FIXTURE_REVIEW',
    'originalBuild': ref(build_path), 'testBefore': ref(snapshot), 'testAfter': ref(test_path),
    'cfgModule': ref(module), 'productionDepInfo': dependencies, 'testExecution': ref(test_log),
    'scope': 'Only the cfg(test) fixture changed after the successful production build. Both compiler profiles exclude tests and emitted dependency files exclude this file. All production source and executable hashes remain exact; original build receipt is preserved.',
}
derived = out / 'reviewed-build-binding.json'
derived.write_text(json.dumps(build, indent=2) + '\n', encoding='utf-8')
profile = read('docs/testing/R18-CURRENT-RELEASE-ADMISSION-v1.json')
profile['build'] = ref(derived)
profile['candidate'] = {'identity': 'r18-controller-field-schema/1', 'note': 'Original3preset144Tick/full-component and standalone source-unavailable assertions unchanged.'}
profile_path = out / 'profile.json'
profile_path.write_text(json.dumps(profile, indent=2) + '\n', encoding='utf-8')
print(json.dumps({'profile': str(profile_path), 'build': ref(derived)}))
