"""Independently audit current P89 C2/C3 scoped host evidence, never admit the round."""
import copy
import hashlib
import json
from pathlib import Path
import sys
import tempfile


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


bindings = {}


def bind(path, expected=None):
    path = str(Path(path).resolve())
    actual = sha(path)
    if expected is not None:
        assert actual == expected, path
    bindings[path] = actual


def gate(path, count):
    g = read(path)
    assert g['status'] == 'PASS' and len(g['cases']) == count
    assert not g['failures'] and not g['skips'] and not g['changedInputs']
    assert all(c['status'] == 'PASS' for c in g['cases'])
    bind(path)
    for key in ['hashes', 'artifactHashes']:
        for p, h in g[key].items():
            bind(p, h)
    return g


authorization_path = sys.argv[1]
template_path = 'artifacts/engine-functional/R17/P89-01-template-integration/run-xyZpTS/result.json'
static_path = 'artifacts/engine-functional/r17-authoring-integration-verification/run-ywofybdm/result.json'
authorization = gate(authorization_path, 15)
template = gate(template_path, 3)
fixture = read('docs/testing/R17-AUTHORIZATION-INTEGRATION-v1.json')['fixture']
inputs = read(fixture)
presets = ['2d', '3d', 'mixed']
root = Path(next(p for p in authorization['artifactHashes'] if p.endswith('rejections.json'))).parent
template_root = Path(next(p for p in template['artifactHashes'] if p.endswith('2d-observations.json'))).parent
data = {
    'authorization': authorization,
    'template': template,
    'journeys': {p: read(root / (p + '-journey.json')) for p in presets},
    'rejections': read(root / 'rejections.json'),
    'templates': {p: read(template_root / (p + '-observations.json')) for p in presets},
}


def validate(d):
    for g, count in [(d['authorization'], 15), (d['template'], 3)]:
        assert g['status'] == 'PASS' and len(g['cases']) == count
        assert all(c['status'] == 'PASS' for c in g['cases'])
        assert not g['skips'] and not g['failures'] and not g['changedInputs']
        assert g['qualification'] == 'NOT_RUN'
    assert set(d['journeys']) == set(presets) and set(d['templates']) == set(presets)
    assert len(d['rejections']) == 15
    for preset in presets:
        steps = d['journeys'][preset]
        assert len(steps) == 24
        expected = next(p['cycles'] for p in inputs['inputs'] if p['preset'] == preset)
        initial = next(p['sourceHashes'] for p in inputs['presets'] if p['preset'] == preset)
        prior = initial
        for n, step in enumerate(steps):
            assert (step['preset'], step['cycle'], step['slot']) == (preset, n // 8 + 1, n % 8 + 1)
            assert step['operation'] == expected[n // 8]['operations'][n % 8]
            assert step['before'] == prior and step['after'] != prior
            prior = step['after']
            for role, authority, approval in [('human', 'human', 'changeset.approve'), ('mcp', 'codex', 'changeset.policy-approve')]:
                p = step[role]['proposal']
                events = step[role]['events']
                assert p['status'] == 'awaitingApproval' and p['approval'] is None
                assert len(events) == 3
                assert [e['action'] for e in events] == ['changeset.propose', approval, 'changeset.apply']
                assert all(e['status'] == 'ok' and e['changeId'] == p['id'] and e['proposalHash'] == p['proposalHash'] for e in events)
                assert events[-1]['approvalAuthority']['kind'] == authority
                assert events[-1]['approvalHash'] == events[-2]['approvalHash']
                if role == 'mcp':
                    a = step[role]['applied']
                    assert a['status'] == 'applied' and a['id'] == p['id'] and a['proposalHash'] == p['proposalHash']
                    assert a['transactionId'] and a['approval']['authority']['kind'] == 'codex'
                    for file in a['files']:
                        assert file['beforeHash'] == step['before'].get(file['path'])
                        assert file['afterHash'] == step['after'].get(file['path'])
        rejected = [r for r in d['rejections'] if Path(r['root']).parent.name == preset]
        required = {'unapproved': 'CHANGESET_APPROVAL_REQUIRED', 'wrong-hash': 'CHANGESET_REVIEW_STALE', 'stale-source': 'CHANGESET_BASE_CHANGED', 'revoked-policy': 'CHANGESET_POLICY_EXPIRED', 'duplicate-applied-request': 'CHANGESET_APPROVAL_REQUIRED'}
        assert len(rejected) == 5 and {r['kind'] for r in rejected} == set(required)
        for r in rejected:
            assert r['code'] == required[r['kind']] and r['before'] == r['after'] and r['recordBefore'] == r['recordAfter']
            assert len(r['events']) == 1
            e = r['events'][0]
            assert (e['action'], e['status'], e['errorCode'], e['changeId'], e['proposalHash']) == ('changeset.apply-validation', 'rejected', r['code'], r['proposal']['id'], r['proposal']['proposalHash'])
            assert not {'input', 'message', 'details'} & e.keys()
            record = json.loads(r['recordAfter'])
            assert record['proposalHash'] == r['proposal']['proposalHash']
        t = d['templates'][preset]
        assert t['qualification'] == 'NOT_RUN' and t['formalAdmission'] is False
        assert t['localSourcesBefore'] == t['localSourcesAfter'] and t['existingBefore'] == t['existingAfter']
        assert t['compilerComponents'] == 0 and t['reopenCount'] == 4
        assert t['selectedManifest'] == {'2d': 'game-project/6', '3d': 'game-project/7', 'mixed': 'game-project/8'}[preset]
        assert len(t['comparisons']) == (42 if preset == '2d' else 53)
        assert sum('/references/' in c['path'] for c in t['comparisons']) == (16 if preset == '2d' else 23)
        assert t['rejected'] == ['historical-sdk', 'invalid-manifest', 'missing-registry'] and t['missingError']['code']
        if preset != '2d':
            assert len(t['modelKnowledgePlan']['files']) == 13
            assert all(f['path'] != '.agents/skills/author-gameplay-feature/SKILL.md' for f in t['modelKnowledgePlan']['files'])


validate(data)
# Read actual final project files and durable records, rather than trusting PASS labels.
for preset, steps in data['journeys'].items():
    for role in ['direct', 'reviewed', 'mcp']:
        for path, h in steps[-1]['after'].items():
            bind(root / preset / role / path, h)
    for role, directory in [('human', 'reviewed'), ('mcp', 'mcp')]:
        audit_path = root / preset / directory / '.aigame/audit.jsonl'
        bind(audit_path)
        events = [json.loads(line) for line in audit_path.read_text().splitlines()]
        successes = [e for e in events if e['action'] == 'changeset.apply' and e['status'] == 'ok']
        assert len(successes) == 24
        for step in steps:
            p = step[role]['proposal']
            path = root / preset / directory / '.aigame/local/changes' / (p['id'].replace(':', '_') + '.json')
            bind(path)
            durable = read(path)
            assert durable['status'] == 'applied' and durable['proposalHash'] == p['proposalHash']
            assert all(e in events for e in step[role]['events'])
for r in data['rejections']:
    for path, h in r['after'].items():
        bind(Path(r['root']) / path, h)
    path = Path(r['root']) / '.aigame/local/changes' / (r['proposal']['id'].replace(':', '_') + '.json')
    assert path.read_text() == r['recordAfter']
    bind(path)
    audit_path = Path(r['root']) / '.aigame/audit.jsonl'
    bind(audit_path)
    assert r['events'][0] in [json.loads(line) for line in audit_path.read_text().splitlines()]
for t in data['templates'].values():
    for path, h in t['localSourcesAfter'].items():
        bind(Path(t['root']) / path, h)
    for path, h in t['existingAfter'].items():
        bind(Path(t['existing']) / path, h)
    assert not (Path(t['root']) / '.aigame/local/project.lock').exists()
    assert not (Path(t['existing']) / '.aigame/local/project.lock').exists()
static = read(static_path)
assert static['status'] == 'PASS' and len(static['checks']) == 3 and all(c['exitCode'] == 0 for c in static['checks'])
bind(static_path)
for path, h in static['sources'].items():
    bind(path, h)
prepared = read(read('docs/testing/R17-AUTHORIZATION-INTEGRATION-v1.json')['preparedDelivery'])
for field in ['sources', 'copied', 'hashes']:
    for path, h in prepared[field].items():
        bind(path, h)
preserved_failures = []
for path, count in [
    ('artifacts/engine-functional/R17/P89-01-authorization-integration/run-O8jOZw/result.json', 15),
    ('artifacts/engine-functional/R17/P89-01-authorization-integration/run-6V3LRt/result.json', 6),
    ('artifacts/engine-functional/R17/P89-01-template-integration/run-g6s8Sw/result.json', 3),
]:
    failed = read(path)
    assert failed['status'] == 'FAIL' and len(failed['failures']) == count and not failed['skips']
    snapshot = Path(path).parent / 'actor-before-exact.mjs'
    if not snapshot.exists():
        snapshot = Path(path).parent / 'actor-before.mjs'
    actor = next(p for p in failed['hashes'] if Path(p).name in ['check-r17-authorization-integration.mjs', 'check-r17-template-integration.mjs'])
    bind(snapshot, failed['hashes'][actor])
    bind(path)
    for artifact, h in failed['artifactHashes'].items():
        bind(artifact, h)
    preserved_failures.append({'path': path, 'failures': count, 'actorSnapshot': str(snapshot), 'classification': 'TEST_CONFIGURATION_OR_ORACLE_FAILURE_NOT_PRODUCT_DEFECT'})
controls = []


def control(name, damage):
    d = copy.deepcopy(data)
    damage(d)
    try:
        validate(d)
    except (AssertionError, KeyError):
        controls.append({'id': name, 'rejected': True})
        return
    raise AssertionError('Accepted damaged evidence: ' + name)


control('missing-preset', lambda d: d['journeys'].pop('mixed'))
control('reduced-journey', lambda d: d['journeys']['2d'].pop())
control('wrong-operation', lambda d: d['journeys']['2d'][1].update(operation={}))
control('wrong-approval-authority', lambda d: d['journeys']['3d'][0]['mcp']['events'][-1]['approvalAuthority'].update(kind='human'))
control('duplicate-success-audit', lambda d: d['journeys']['2d'][0]['mcp']['events'].append(d['journeys']['2d'][0]['mcp']['events'][-1]))
control('rejected-source-write', lambda d: d['rejections'][0]['after'].update(unexpected='0' * 64))
control('missing-rejection-audit', lambda d: d['rejections'][0].update(events=[]))
control('replaced-local-rule', lambda d: d['templates']['mixed']['localSourcesAfter'].update({'AGENTS.md': '0' * 64}))
control('implicit-manifest-upgrade', lambda d: d['templates']['2d'].update(selectedManifest='game-project/10'))
control('missing-template-resource', lambda d: d['templates']['3d']['comparisons'].pop())
control('hidden-skip', lambda d: d['authorization']['skips'].append('unmeasured'))
control('fabricated-qualification', lambda d: d['template'].update(qualification='PASS'))
bind(__file__)
base = Path('artifacts/engine-functional/r17-authoring-integration-record')
base.mkdir(exist_ok=True)
output = Path(tempfile.mkdtemp(prefix='record-', dir=base))
record = {
    'identity': 'r17-authoring-integration/1', 'status': 'PASS_SCOPED_HOST_AUTHORIZATION_AND_TEMPLATE_ADMISSION',
    'receipts': {'authorization': authorization_path, 'templates': template_path, 'static': static_path},
    'scopedChecks': 18, 'negativeControls': controls,
    'workload': {'presets': 3, 'originalChanges': 72, 'authoringPaths': 3, 'successfulReviewedApplies': 144, 'rejectionsWithDurableAudit': 15, 'templateFilesCompared': 148, 'templateReferenceFilesCompared': 62, 'reopens': 12, 'templateRejections': 9},
    'actorCorrections': ['Separate source and private bundled compute installations; original setup rejection preserved.', 'Retain distinct human approve/Codex policy-approve audit identities; wrong hash is rejected by current review preflight as CHANGESET_REVIEW_STALE.', 'Empty templates compile to exactly zero components, matching authoritative empty scene; do not invent generated objects.', 'Initialize empty observer transcript for unused MCP channels so evidence hashing does not mask case failures.'],
    'preservedFailures': preserved_failures,
    'dimensions': {'functional': 'PASS_SCOPED', 'workloadCapacity': 'ORIGINAL_FIXED_AUTHORING_JOURNEY_ONLY', 'performance': 'NOT_RUN', 'diagnostic': 'RECORDED'},
    'productChanges': [], 'qualification': 'NOT_RUN', 'formalAdmission': False, 'formalProgress': '33/48; R16 3/6; R17 0/6',
    'limitations': ['No GUI/native permission-dialog, adversarial host authentication or arbitrary invalid request audit qualification.', 'Asynchronous stale tasks, full transaction recovery, runtime resource invalidation and R16/R18 qualification remain separate.', 'Selected source authoring binaries and prepared installed-layout binaries are hash-bound, not a new runtime/device qualification.', 'Current default template selections remain /6 /7 /8; original Project10 source preserved without migration.'],
    'bindings': bindings,
}
(output / 'record.json').write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps({'path': str(output / 'record.json'), 'sha256': sha(output / 'record.json'), 'checks': 18, 'negativeControls': len(controls), 'bindings': len(bindings)}))
