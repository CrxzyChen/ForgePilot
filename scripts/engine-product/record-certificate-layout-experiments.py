"""Bind isolated certificate experiments, including rejected and timed-out runs."""
import datetime, hashlib, json, math, pathlib, shutil, tempfile

root = pathlib.Path.cwd()
base = root / 'artifacts/engine-product/N08'
gatebase = root / 'artifacts/engine-functional/N08'
hashes, archives, substitutions = {}, {}, []
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))

def sha(p):
    with pathlib.Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()

def bind(p):
    p = pathlib.Path(p).resolve()
    hashes[str(p)] = sha(p)
    return p

for pattern in ['certificate-mrt-before-*/*', 'gpu-morph-production-*/*.before-*',
                'gpu-morph-production-*/candidate.before-*.ts',
                'gpu-morph-production-*/probe.before-*.mjs',
                'gpu-morph-production-*/runner.before-*.mjs']:
    for p in base.glob(pattern):
        if p.is_file():
            archives[sha(p)] = p

def verify(rows):
    for name, expected in rows.items():
        p = pathlib.Path(name)
        if p.is_file() and sha(p) == expected:
            bind(p)
        else:
            assert expected in archives, (name, expected)
            row = dict(source=name, sha256=expected, snapshot=str(bind(archives[expected])))
            if row not in substitutions:
                substitutions.append(row)

contracts = [bind(root / 'docs/development/contracts' / ('N08-CERTIFICATE-' + name + '.json'))
             for name in ['MRT', 'TF', 'PACKED-RASTER']]
source = read(contracts[-1])['source']
assert sha(bind(source['path'])) == source['sha256'] == sha(bind(root / source['snapshot']))
gates = []
for prefix in ['certificate-mrt', 'certificate-tf', 'certificate-packed-raster']:
    for p in sorted(gatebase.glob(prefix + '*/run-*/result.json')):
        g = read(bind(p))
        assert not g['skips'] and not g['changedInputs']
        verify(g['hashes'])
        verify(g['artifactHashes'])
        if g['status'] == 'PASS':
            assert len(g['cases']) == 1 and not g['failures'] and g['cases'][0]['status'] == 'PASS'
            d = g['cases'][0]['details']
            if 'parity-cost' in str(p):
                assert d['comparisons'] == 350 and d['invalid'] == 289 and d['validFallbacks'] == 25
                assert len(d['controls']) == 4 and d['foreignStateRestored']
                assert d['actualParts'] == 128 and d['actualVertices'] == 49152 and d['pairs'] == 30
                assert all(len(v) == 30 for v in d['samples'].values())
            else:
                assert len(d['cases']) == 10 and d['allocated'] == d['deleted'] and not d['ownedAfterClose']
        else:
            assert g['status'] == 'FAIL' and g['failures']
        gates.append(dict(path=str(p), status=g['status'], cases=g['cases'], failures=g['failures']))

# The first TF timeout predates the repaired runner and has no result.json.
timeouts = []
for name in ['ewLFwL', 'j0XYPd', 'fXT6cG']:
    folder = base / ('gpu-morph-production-' + name)
    process = read(bind(folder / 'process.json'))
    assert 'ETIMEDOUT' in json.dumps(process)
    for p in folder.iterdir():
        if p.is_file():
            bind(p)
    timeouts.append(dict(folder=str(folder), process=process,
                         resultPresent=(folder / 'result.json').exists()))

def stats(values):
    values = sorted(values)
    assert len(values) == 30 and all(math.isfinite(v) and v >= 0 for v in values)
    return dict(p50=values[14], p95=values[28], maximum=values[-1])

timings = {}
for label, name in [('mrt', 'OHfcKb'), ('packed-raster', 'NWpoEC')]:
    raw = read(bind(base / ('gpu-morph-production-' + name) / 'result.json'))
    timings[label] = {owner: {key: stats([s[key] for s in samples])
                              for key in ['totalMs', 'enqueueMs', 'readMs', 'gpuMs']}
                      for owner, samples in raw['samples'].items()}
for prefix in ['certificate-mrt', 'certificate-tf', 'certificate-packed-raster']:
    for p in base.glob(prefix + '*.log'):
        bind(p)
    for p in (root / 'scripts/engine-product').glob('*' + prefix + '*'):
        if p.is_file():
            bind(p)
bind(__file__)
previous = bind(base / 'player-commit-endpoint-progress-4tn3bsrj/result.json')
report = dict(identity='n08-certificate-layout-experiments/1',
              createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
              status='ISOLATED_CANDIDATES_REJECTED_PRODUCTION_UNCHANGED',
              previous=str(previous), production=source, contracts=list(map(str, contracts)),
              gates=gates, timeouts=timeouts, timings=timings,
              archivedSourceSubstitutions=substitutions,
              findings=[
                  'MRT: 350 numerical comparisons and 10 lifecycle cases pass; two readbacks increase enqueue CPU cost. Initial 349-case gate failure retained. Not adopted.',
                  'TF: initial GL1282 failure repaired by removing own COPY_WRITE alias; intermediate lifecycle pass applies only to its archived version. Three timeouts retained. Bounded retry exposes original inactive-foreign-TF READ baseline; latest candidate then fails SUMMARY_SOURCE_SIZE under foreign state. No paired timings or current candidate acceptance. Not adopted.',
                  'Packed raster: 350 numerical comparisons, 4 fault controls, 10 lifecycle cases and 30 alternating actual 128-part/49152-vertex pairs pass. Total P95 remains about12.7ms on both arms; no material improvement. Not adopted.',
                  'Production source exact hash unchanged. User confirms no whole-Studio flicker. Input latest ordinary P95 remains100.8041ms FAIL100ms; earlier97.9275ms single pass does not qualify stability. No input/frame/physical-display qualification claimed.',
              ], hashes=hashes)
out = pathlib.Path(tempfile.mkdtemp(prefix='certificate-layout-progress-', dir=base))
result = out / 'result.json'
result.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
planpath = root / 'docs/development/ENGINE-PLAN.json'
plan = read(planpath)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
shutil.copyfile(planpath, out / 'ENGINE-PLAN.before.json')
task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('隔离证书布局试验已记录：MRT与紧凑光栅各350数值对照、4故障、10生命周期及30对实际128部件配对测试通过；MRT提交更慢，紧凑布局P95两组均约12.7ms，无明显收益，均未接入生产。TF初始GL错误、3次超时、外部TF基线与候选SUMMARY_SOURCE_SIZE失败完整保留，中间生命周期通过不代表最终版本通过。生产证书哈希未变，用户反馈整窗无闪烁；普通输入100.8041ms仍超100ms，不推进N08-02验收。')
task['implementation']['remaining'][0] = 'Preserve current no-flicker production and100ms budget. Do not repeat MRT/TF/packed-raster or previously rejected copy/overlap variants without new causal evidence. Establish repeat ordinary120-input baseline using hash-matched current build; use source-bound CPU attribution for a distinct recurring-cost fix if failure persists. All N08-02 qualification, repetition and device boundaries remain explicit.'
planpath.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(result), hashes=len(hashes), gates=len(gates))))
