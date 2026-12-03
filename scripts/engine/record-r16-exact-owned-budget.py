"""Register the amended fixture separately from immutable original outcomes."""
import hashlib
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(sys.argv[1]).resolve()
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def sha(p):
    with Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def ref(p):
    p = Path(p).resolve()
    return dict(path=str(p), sha256=sha(p))


spec, audit = read(OUT / 'contract.json'), read(OUT / 'audit-result.json')
assert audit['status'] == 'PASS_AMENDED_FIXTURE_AND_ORIGINAL_OWNERSHIP_CONTROL'
assert sha(audit['result']['path']) == audit['result']['sha256']
assert sha(audit['auditor']['path']) == audit['auditor']['sha256']
result = read(audit['result']['path'])
for p, h in {**result['hashes'], **result['artifactHashes']}.items():
    assert sha(p) == h, p
source = str(Path(spec['source']).resolve())
source_before = spec['before']['sha256']
release_path = ROOT / spec['currentPlayerBuild']
release = read(release_path)
prepared_path = ROOT / 'artifacts/engine-functional/r17-native-launcher-tail/prepared-hl_8n5vl/prepared.json'
prepared = read(prepared_path)
scoped_reuse = []
for path, hashes in [(release_path, release['sourceHashes']), (prepared_path, prepared['hashes'])]:
    drift = {str(Path(p).resolve()): dict(before=h, current=sha(p)) for p, h in hashes.items() if sha(p) != h}
    assert set(drift) == {source} and drift[source]['before'] == source_before
    scoped_reuse.append(dict(receipt=ref(path), changedBinding=drift,
                             scope='Only the named cfg(test) fixture setup differs; executable bytes and every other bound input remain identical. This does not refresh unrelated historical sources or qualify additional behavior.'))
depfile = release_path.parent / 'cargo-target/release/ai-game-player.d'
deps = depfile.read_text()
assert 'animation_revision_test.rs' not in deps and 'animation_gpu_cache.rs' in deps
main = (ROOT / 'crates/player/src/main.rs').read_text()
assert '#[cfg(test)]\nmod animation_revision_test;' in main
assert sha(release['executable']) == release['executableSha256']
assert sha(Path(prepared['applicationRoot']) / 'bin/ai-game-player.exe') == release['executableSha256']
record = dict(identity=spec['identity'], status='FIXTURE_SCOPE_CORRECTED_AND_GPU_VERIFIED',
              audit=ref(OUT / 'audit-result.json'), contract=ref(OUT / 'contract.json'), recorder=ref(Path(__file__)),
              changedSource=ref(source), before=spec['before'], preservedAssertions=16,
              historicalFailure=ref(ROOT / spec['baseline']), historicalProposal=ref(ROOT / spec['historicalProposal']),
              exactFit=dict(staticAssetBytes=92224, totalOwnedBudgetBytes=93408, previouslyOmittedOwnedBytes=1184),
              ordinaryBudgetBytes=384 * 1024 * 1024, productionBudgetChanged=False,
              actualNativeTests=2, sceneSwitches=100, exactRgbaPairs=8, rejectedCorruptions=12,
              productionReleaseApplicability=dict(depfile=ref(depfile), cfgGuard=ref(ROOT / 'crates/player/src/main.rs'),
                                                  executable=ref(release['executable']), scopes=scoped_reuse),
              originalLedger='Preserve historical112/109/3 outcome ledger; the amended setup has a separate currentPASS. Do not rewrite old failure or claim the other two pixel baselines resolved.',
              remaining=['Two historical default-GPU pixel oracle failures remain unresolved.',
                         'Complete frame/GPU association and bounded memory qualification remain incomplete.',
                         'Second physical audio output remains DEFERRED_NOT_RUN.'],
              formalProgress=dict(accepted=33, total=48), qualification='NOT_RUN', formalAdmission=False)
for scenario in audit['scenarios']:
    assert scenario['residentPayloadBytes'] == 92224
    assert scenario['budgetBytes'] == (93408 if scenario['mode'] == 'exact-fit' else 384 * 1024 * 1024)
target = OUT / 'record.json'
assert not target.exists()
target.write_text(json.dumps(record, indent=2) + '\n', encoding='utf8')
status_path = ROOT / 'docs/testing/R16-ACCEPTANCE-V2-STATUS.json'
(OUT / 'status-before.json').write_bytes(status_path.read_bytes())
status = read(status_path)
status['receipts']['currentExactOwnedBudgetFixture'] = ref(target)
status['currentExactOwnedBudgetFixture'] = dict(status=record['status'], test=spec['test'],
    preservedHistoricalAssertions=16, exactFit=record['exactFit'], ordinaryBudgetBytes=record['ordinaryBudgetBytes'],
    actualNativeTests=2, sceneSwitches=100, exactRgbaPairs=8, rejectedCorruptions=12,
    productionBudgetChanged=False, sourceChangeScope='One cfg(test) fixture setup expression',
    originalHistoricalLedgerUnchanged=True, formalAdmission=False, qualification='NOT_RUN')
status_path.write_text(json.dumps(status, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(record=str(target), status=record['status'], formalProgress='33/48')))
