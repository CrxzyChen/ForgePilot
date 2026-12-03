"""Resolve the owner-adopted memory overlay without granting qualification."""
import hashlib
import json
from fractions import Fraction
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
POLICY = 'docs/design/ENGINE-MEMORY-ACCEPTANCE-v3.json'
PLAN = 'docs/design/ENGINE-FUNCTIONAL-PLAN.json'
BASE = 'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json'
CASES = ['P86-02-C2', 'P89-02-C2', 'P91-01-C3', 'P91-02-C3']
SCOPES = {'runtime': 512, 'Player': 1024, 'Studio owned viewport process tree': 1536,
          'R17 control process only': 1024}


def require(condition, code):
    if not condition:
        raise ValueError(code)


def reference(path):
    path = (ROOT/path).resolve()
    return dict(path=str(path), sha256=hashlib.sha256(path.read_bytes()).hexdigest())


def validate(policy, plan, adoption):
    require(plan['policy'].get('memoryAcceptancePolicy') == POLICY, 'MEMORY_POLICY_SELECTOR')
    require(plan['policy']['acceptancePolicy'] == BASE, 'BASE_POLICY_SELECTOR')
    require(policy['identity'] == 'engine-memory-acceptance/3' and policy['status'] == 'ACTIVE', 'MEMORY_POLICY_VERSION')
    require(policy['qualification'] == 'NOT_RUN' and policy['formalAdmission'] is False, 'POLICY_IS_NOT_ACCEPTANCE')
    require(policy['originalCases'] == CASES and policy['methodCase'] == 'P90-02-C4', 'MEMORY_CASE_SCOPE')
    require(adoption['identity'] == 'engine-memory-budget-owner-adoption/1'
            and adoption['authority'] == 'DIRECT_USER_INSTRUCTION'
            and adoption['instruction'] == '采用提案预算，继续完成验收接入', 'OWNER_ADOPTION')
    choice = dict(reserveFraction=0.2, reserveWindows=10, growthFraction=0.02)
    require(policy['riskChoice'] == adoption['approvedRiskChoice'] == choice, 'ADOPTED_RISK_BUDGET_CHANGED')
    profiles = policy['memoryEnvelopesMiB']
    require(len(profiles) == 4 and {p['scope'] for p in profiles} == set(SCOPES), 'MEMORY_OWNER_SCOPE')
    for p in profiles:
        cap = SCOPES[p['scope']]
        expected = dict(existingRssHardCap=cap, proposedPrivateCommitHardCap=cap,
                        qualificationPeakCeiling=Fraction(cap)*Fraction(4, 5), privateDriftBudgetPerWindow=Fraction(cap, 50))
        require(all(type(p[k]) in (int, float) and Fraction(str(p[k])) == value for k, value in expected.items()),
                'ADOPTED_ENVELOPE_CHANGED')
    require(policy['readiness']['wholeProfileAdmission'] == 'NOT_IMPLEMENTED', 'UNPROVED_ADMISSION_IMPLEMENTATION')
    require(type(adoption['recordedAtUnixNs']) is int and adoption['recordedAtUnixNs'] > 0, 'ADOPTION_TIME')


def load_active_policy(plan=None):
    hashes = {}
    def read(ref):
        actual = reference(ref['path'])
        require(actual['sha256'] == ref['sha256'], 'POLICY_BINDING_CHANGED:' + ref['path'])
        hashes[actual['path']] = actual['sha256']
        return json.loads(Path(actual['path']).read_text(encoding='utf-8-sig'))
    current_plan = read(reference(PLAN))
    if plan is None:
        plan = current_plan
    policy_ref = reference(POLICY); policy = read(policy_ref)
    adoption = read(policy['adoption'])
    base = read(policy['baseAcceptancePolicy'])
    require(policy['baseAcceptancePolicy'] == reference(BASE) and base['identity'] == 'engine-acceptance-policy/2',
            'BASE_POLICY_BINDING')
    proposal = read(adoption['proposal'])
    require(proposal['identity'] == 'engine-memory-acceptance-proposal/3'
            and proposal['memoryEnvelopesMiB'] == policy['memoryEnvelopesMiB'], 'APPROVED_PROPOSAL_BINDING')
    validate(policy, plan, adoption)
    before = read(adoption['planBefore'])
    validate_plan_scope(plan, before)
    hashes[str(Path(__file__).resolve())] = reference(Path(__file__))['sha256']
    return dict(policy=policy, reference=policy_ref, hashes=hashes, readiness='INCOMPLETE_WHOLE_MEMORY_ADMISSION',
                qualification='NOT_RUN', formalAdmission=False)


def validate_plan_scope(plan, before):
    # Preserve requirements, not a permanent33/48 ceiling. Evidence-based future
    # progress is checked by the acceptance validator, not rejected as source drift.
    def requirements(value):
        return dict(identity=value['identity'], tasks=value['fixedTaskCount'], cases=value['fixedCaseCount'],
                    rounds=[dict(code=r['code'], dependsOn=r['dependsOn'], tasks=[
                        {**{k: t[k] for k in ('id', 'kind', 'dependsOn', 'entryRoundDependencies')},
                         'cases': [{k: c[k] for k in ('id', 'scenario', 'expected')} for c in t['cases']]}
                        for t in r['tasks']]) for r in value['rounds']])
    require(requirements(plan) == requirements(before), 'ADOPTION_CHANGED_FORMAL_SCOPE')
