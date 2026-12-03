"""Record production private patch ownership, current windows and retained failures."""
import datetime, hashlib, json, pathlib, shutil, tempfile

root = pathlib.Path.cwd(); base = root / 'artifacts/engine-product/N08'
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
hashes, archives, substitutions = {}, {}, []

def sha(p):
    with pathlib.Path(p).open('rb') as f: return hashlib.file_digest(f, 'sha256').hexdigest()

def bind(p):
    p = pathlib.Path(p).resolve(); hashes[str(p)] = sha(p); return p

contract = bind(root / 'docs/development/contracts/N08-PRIVATE-PATCH-OWNER.json')
spec = read(contract)
for row in spec['sources']:
    assert sha(bind(row['snapshot'])) == row['sha256']; archives[row['sha256']] = row['snapshot']; bind(row['path'])
failedcheck = root / 'artifacts/engine-functional/N08/private-patch-owner/run-6hDAHL/check.before-closed-state-fix.mjs'
archives[sha(bind(failedcheck))] = str(failedcheck)

def verify(rows):
    for name, expected in rows.items():
        p = pathlib.Path(name)
        if p.is_file() and sha(p) == expected: bind(p)
        else:
            assert expected in archives, (name, expected)
            row = dict(source=name, sha256=expected, snapshot=str(bind(archives[expected])))
            if row not in substitutions: substitutions.append(row)

previous = bind(root / spec['basis']); verify(read(previous)['hashes'])
entries = [
    ('private-patch', 'private-patch-owner/run-RTcTMf', 4),
    ('game-scene', 'gpu-morph-production-window/run-jb1lGj', 2),
    ('ordinary-1', 'input-diagnostics-off/run-5qVGAS', 1),
    ('ordinary-2', 'input-diagnostics-off/run-KCj9yJ', 1),
    ('ordinary-3', 'input-diagnostics-off/run-4V3wUq', 1),
    ('sustained-mixed', 'studio-engine-profile-window/run-aD7po7', 1),
]
gates = []
for label, folder, count in entries:
    p = bind(root / 'artifacts/engine-functional/N08' / folder / 'result.json'); g = read(p)
    assert g['status'] == 'PASS' and len(g['cases']) == count and all(c['status'] == 'PASS' for c in g['cases'])
    assert not g['failures'] and not g['skips'] and not g['changedInputs']
    verify(g['hashes']); verify(g['artifactHashes'])
    gates.append(dict(label=label, path=str(p), scope=g['scope'], cases=g['cases']))
detail = lambda label: next(g for g in gates if g['label'] == label)['cases'][0]['details']
work = detail('private-patch')
assert work['ticks'] == 136 and work['snapshots'] == 137 and work['completeValuesEqual'] and work['hostClosed']
assert work['original'] == dict(walks=55951, repeatedWalks=22649, freezes=78851)
assert work['candidate'] == dict(walks=33302, repeatedWalks=0, freezes=56202)
measurements = []
for label in ['ordinary-1', 'ordinary-2', 'ordinary-3']:
    rawpath = bind(detail(label)['raw']); raw = read(rawpath)
    analysis = read(bind(rawpath.parent / 'input-latency-analysis.json')); verify(analysis['hashes'])
    assert analysis['upperBoundMs']['samples'] == 120 and len(analysis['negativeControls']) == 5
    assert raw['retirement'] == dict(checked=13, alive=[]) and raw['exit'] == dict(code=0, signal=None)
    assert raw['webglContext']['desynchronized'] is False and raw['webglContext']['preserveDrawingBuffer'] is True
    assert raw['optionalDiagnostics'] == dict(fence='undefined', gpu='undefined', schedule='undefined', drawControl='undefined')
    measurements.append(dict(label=label, path=str(rawpath), analysis={k:v for k,v in analysis.items() if k != 'hashes'}))
assert [round(m['analysis']['upperBoundMs']['p95'],4) for m in measurements] == [100.7406,117.0595,99.8091]
assert [m['analysis']['budget'] for m in measurements] == ['FAIL','FAIL','PASS']
sustained = detail('sustained-mixed'); raw = read(bind(sustained['raw']))
assert sustained['commits'] == 5395 and sustained['drawCallbacks'] == 4200 and len(sustained['negativeControls']) == 12
assert sustained['observedOwners'] == 13 and sustained['normalExit']
assert raw['retirement'] == dict(checked=13, alive=[]) and raw['exit'] == dict(code=0, signal=None)
assert sustained['pause']['afterHold'] == dict(tick=5395, status='paused')
assert abs(sustained['commitWindow']['commitsPerSecond'] - 60) < .001

failedpath = bind(root / 'artifacts/engine-functional/N08/private-patch-owner/run-6hDAHL/result.json')
failed = read(failedpath); assert failed['status'] == 'FAIL' and len(failed['failures']) == 1
assert 'reading \'session\'' in failed['failures'][0]['error']
verify(failed['hashes']); verify(failed['artifactHashes'])
archpaths = [root / 'artifacts/r10-architecture/P66-02' / run / 'result.json' for run in ['run-jxYJYW','run-Nui8IH']]
arch = [read(bind(p)) for p in archpaths]
for g in arch:
    assert g['status'] == 'FAIL' and [(c['id'],c['status']) for c in g['cases']] == [('P66-02-C1','PASS'),('P66-02-C2','FAIL'),('P66-02-C3','FAIL')]
    assert 'Voice components require' in g['cases'][1]['error'] and 'Audio components require their explicit supported audio selection.' in g['cases'][1]['error']
    assert '0 !== 1' in g['cases'][2]['error'] and 'PASS immutable projection reuse and isolation' in g['cases'][2]['error']
verify(arch[1]['hashes'])
# Bind unchanged failing assertion sources across the previous/current gates.
unchanged = []
for name, h in arch[0]['hashes'].items():
    if name in arch[1]['hashes'] and arch[1]['hashes'][name] == h and ('native-audio-project' in name or 'architecture-presentation' in name):
        assert sha(bind(name)) == h; unchanged.append(name)
guardpath = bind(root / 'artifacts/r10-architecture/P68-01/run-5eBVkM/result.json'); guard = read(guardpath)
assert guard['status'] == 'PASS' and len(guard['cases']) == 4 and not guard['failures'] and not guard['skips'] and not guard['changedInputs']; verify(guard['hashes'])
regressions = []
for name in ['private-patch-owner-identity.log','private-patch-owner-refresh-ownership.log','private-patch-owner-refresh-liveness.log']:
    p = bind(base / name); g = json.loads(p.read_text(encoding='utf8')); assert g['status'] == 'PASS'; regressions.append(g)
for p in base.glob('private-patch-owner-*.log'): bind(p)
bind(__file__)
report = dict(identity='n08-private-patch-owner-progress/1', createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
              status='PRODUCTION_DUPLICATE_TRAVERSAL_REMOVED_INPUT_BUDGET_STILL_UNSTABLE', previous=str(previous), contract=str(contract),
              gates=gates, measurements=measurements, sustained=sustained, work=work, regressions=regressions,
              preservedFailures=dict(firstCheck=str(failedpath), previousArchitecture=str(archpaths[0]), currentArchitecture=str(archpaths[1]), unchangedAssertions=unchanged),
              archivedSourceSubstitutions=substitutions,
              findings=[
                  'Ordinary private MessagePort delta admission now uses the complete receiver-owned freezer while applying changed entries. Subscriber ownership reuses the module-private proof. Default patch API and mutable callback copying unchanged; no new public protocol/SDK data, no skipped validation, same eager child capture/prototype/cycle checks and rollback baseline.',
                  '136real Worker ticks/137snapshots match frozen original and full native oracle. Entire apply-plus-owner graph walks55951->33302, repeated22649->0, freezes78851->56202. Four targeted cases include5bad deltas, baseline preservation, cycle recovery, generic detachment, sparse/named/shared children, cross-owner reuse, removal/reorder and replacement.',
                  'Current Game/Scene2case PNG/pointer/idle/device retirement passes; original identity6cases and refresh ownership/liveness pass; architecture guard4cases passes. Typecheck completed with no diagnostics; targeted oxlint emitted no diagnostics. Original presentation gate remains1/3: unchanged old audio error wording and obsolete expected-failure assertion, matching prior run-jxYJYW; original assertions/failures retained.',
                  'Current ordinary mixed input3x120 P95100.7406FAIL,117.0595FAIL,99.8091PASS against100ms. All360pixels/order,3ledgers/audio and13owner retirements per window plus5controls each pass. No demonstrated stable input latency improvement; this is retained as verified duplicate-work removal, not input qualification.',
                  'Current1198object mixed sustained window:5395native commits,4200draw callbacks,600..4200 average60.0000012Hz; CPU callbackP956.6ms,cadence33.5ms,simulation3.367ms.12corruption controls,13normalownerretirement and pause hold pass. Screenshot inspected: shell, scene and UI present. This is one window, not complete GPU/compositor frame, physical input, all presets or repetition qualification.',
                  'First targeted gate failed only while reading identity.session after actual host.close cleared identity. Checker fixed to assert identity===undefined; originalfailedreport/source preserved. Production candidate source unchanged between failed and passing check.',
              ], next='Keep current private patch single traversal and no-flicker context settings. Input remains unstable; next investigate whether completed prepared-frame publication waits unnecessarily for a later RAF using current queue evidence, without repeating rejected ready/pending-input replacement or main/animation overlap. Freeze any scheduling contract change first and preserve whole-frame atomicity, ordering, ownership and ordinary UI composition. Complete remaining current preset/repetition/device/frame acceptance without claiming physical-display results.', hashes=hashes)
out = pathlib.Path(tempfile.mkdtemp(prefix='private-patch-owner-progress-', dir=base)); result = out / 'result.json'
result.write_text(json.dumps(report, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
planpath = root / 'docs/development/ENGINE-PLAN.json'; plan = read(planpath)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
shutil.copyfile(planpath, out / 'ENGINE-PLAN.before.json'); task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('普通私有消息端口增量准入合并冻结和所有权登记：136真实Worker Tick/137快照完整一致，遍历55951→33302，重复22649→0，冻结78851→56202；4专项含5坏补丁、原基线保持、循环恢复、复制隔离和成员变更通过。Game/Scene两场景、身份6项、刷新生命周期与架构守卫4项通过；展示旧门禁1/3失败原样保留并与既有同类失败对照。普通输入三轮100.7406/117.0595/99.8091ms仍FAIL/FAIL/PASS，不宣称延迟修复。当前混合持续窗口5395提交/4200回调，60.0000012Hz，CPU回调P95 6.6ms、间隔33.5ms；12负控、13回收和暂停保持通过。保留减少重复工作的生产改动，N08-02资格未推进。')
task['implementation']['remaining'][0] = report['next']; planpath.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(result), hashes=len(hashes), gates=len(gates), retainedProduction=True, inputQualification='NOT_MET')))
