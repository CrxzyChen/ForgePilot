"""Recheck installed knowledge, preserved local rules and real reopen evidence."""
import hashlib
import json
from pathlib import Path
import re
import tempfile

ROOT = Path(__file__).resolve().parents[2]
PROFILE = ROOT / 'docs/testing/R18-TEMPLATE-LIFECYCLE-CASE-v1.json'


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def main():
    cfg = read(PROFILE)
    bindings = {}

    def bind(path, expected=None):
        path = (ROOT / path).resolve()
        if str(path) not in bindings:
            bindings[str(path)] = sha(path)
        if expected is not None:
            assert bindings[str(path)] == expected, str(path)
        return path

    def reference(value):
        return read(bind(value['path'], value['sha256']))

    bind(__file__); bind(PROFILE)
    for name in ['integration', 'journeys', 'mcp']:
        proof = reference(cfg['proofs'][name])
        assert proof['qualification'] == 'NOT_RUN' and proof['formalAdmission'] is False
        for p, digest in proof['bindings'].items():
            bind(p, digest)
        if name == 'integration':
            assert proof['failures'] == proof['skips'] == []
            assert {c['id'] for c in proof['cases'] if c['status'] == 'PASS_FROZEN_FUNCTIONAL_SCOPE'} == {'P91-01-C2', 'P91-01-C4', 'P92-01-C1'}
    admission = reference(cfg['admission'])
    assert {r['preset'] for r in admission} == {'2d', '3d', 'mixed'}
    installed = []
    for row in admission:
        root = Path(row['templateRoot']).resolve()
        manifest = read(bind(root / 'scripts/runtime.json'))
        assert manifest['version'] == cfg['templateManifests'][row['preset']]
        bind(root / 'scripts/game-sdk.d.ts', cfg['installedSdk']['sha256'])
        links = []
        knowledge = row['installedKnowledge']
        assert len(knowledge) == cfg['knowledgeFiles'][row['preset']]
        for name in knowledge:
            path = bind(root / name)
            assert path.is_relative_to(root)
            candidates = [ROOT / 'templates' / layer / 'files' / path.relative_to(root) for layer in ['base', '3d', 'sdk']]
            matches = [p for p in candidates if p.is_file() and sha(p) == bindings[str(path)]]
            assert matches, str(path)
            for candidate in matches:
                bind(candidate)
        for path in [root / 'AGENTS.md', *[root / p for p in knowledge if p.endswith('.md')]]:
            source = bind(path).read_text(encoding='utf8')
            # Markdown links are relative to the document; project paths are root-relative.
            targets = [(path.parent, target.split('#')[0]) for target in re.findall(r'\[[^\]]*\]\(([^)]+)\)', source)
                       if not re.match(r'[a-z]+:', target) and not target.startswith('#')]
            targets += [(root, target) for target in re.findall(r'`((?:\.agents/|schemas/)[^`\n]+\.(?:md|json))`', source)]
            for base, target in targets:
                linked = (base / target).resolve()
                assert linked.is_relative_to(root) and linked.is_file(), str(linked)
                bind(linked); links.append(str(linked.relative_to(root)))
        assert len(links) >= cfg['minimumLinks'][row['preset']]
        installed.append(dict(preset=row['preset'], manifest=manifest['version'], knowledgeFiles=len(knowledge), checkedLinks=len(links)))
    local_rules = []
    for value in cfg['localRuleRaw']:
        row = reference(value)
        assert row['status'] == 'PASS' and row['closed']
        assert row['finalSource'] == row['expectedFinal']
        assert row['expectedFinal'] == {**row['before'], 'docs/r18-local-rule.txt': cfg['localRuleSha256']}
        for p, digest in row['finalSource'].items():
            bind(Path(row['root']) / p, digest)
        local_rules.append(row['preset'])
    assert set(local_rules) == {'2d', '3d', 'mixed'} and len(local_rules) == 3
    journeys = reference(cfg['reopenRaw'])
    assert len(journeys) == 3 and {r['id'] for r in journeys} == set(local_rules)
    for row in journeys:
        assert row['status'] == 'PASS' and row['reopenedSourcePreserved']
        assert row['applicationExit'] == {'code': 0, 'signal': None}
        for p, digest in row['completedSource'].items():
            bind(Path(row['root']) / p, digest)
    plan = reference(cfg['plan'])
    original = next(c for r in plan['rounds'] for t in r['tasks'] for c in t['cases'] if c['id'] == 'P92-01-C3')
    result = dict(identity='r18-template-lifecycle-case/1', status='PASS_SELECTED_FUNCTIONAL_CASE',
                  case={**original, 'status': 'PASS_FROZEN_FUNCTIONAL_SCOPE'}, installed=installed,
                  localRulesPreservedPresets=local_rules, actualWorkbenchReopens=3,
                  failures=[], skips=[], bindings=bindings, references=cfg,
                  qualification='NOT_RUN', formalAdmission=False, formalTasksPromoted=0,
                  limits=['Default templates retain their installed supported /6,/7,/8 manifests; combined fixtures select /10. SDK identity is not host or performance qualification.',
                          'Reuses actual project/resource/task failure recovery in the bound integration proof; source inverse does not imply solver or external-I/O rollback.',
                          'Original admission inline-path scan produced no Markdown links. This check validates installed local Markdown targets without changing or relabeling the old raw observation.'])
    base = ROOT / 'artifacts/engine-functional/r18-template-lifecycle-case'; base.mkdir(exist_ok=True)
    path = Path(tempfile.mkdtemp(prefix='run-', dir=base)) / 'result.json'
    path.write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
    print(json.dumps(dict(path=str(path), sha256=sha(path), case=result['case']['id'], status=result['status'], installed=installed, bindings=len(bindings))))


if __name__ == '__main__':
    main()
