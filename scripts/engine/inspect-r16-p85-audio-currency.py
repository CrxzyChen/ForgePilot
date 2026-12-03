"""Read-only inventory of the current audio evidence; no inherited acceptance."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-p85-audio-currency'
BASE.mkdir(parents=True,exist_ok=True)
OUT = Path(tempfile.mkdtemp(prefix='audit-',dir=BASE))
cache = {}
def sha(path):
    path = (ROOT / path).resolve()
    if path not in cache:
        with path.open('rb') as f: cache[path] = hashlib.file_digest(f,'sha256').hexdigest()
    return cache[path]
def read(path): return json.loads((ROOT / path).read_text(encoding='utf8'))
status_path = 'docs/design/R16-IMPLEMENTATION-STATUS.json'
status = read(status_path)
selected = {
    'releaseEndpoint': status['currentReleaseAudioObservationEndpoint']['audit'],
    'studioEndpoint': status['studioAudioPrecommitBound']['audit'],
    'negativeAggregate': status['audioNegativeCoverageAssembly']['audit'],
    'output': status['pcmCacheAdoption']['outputRegression'],
    'device': status['audioNegativeCoverageAssembly']['device'],
    'studioHost': status['pcmCacheAdoption']['hostRegression'],
    'compiler': status['audioNegativeCoverageAssembly']['compiler'],
    'publicDelivery': status['pcmCacheAdoption']['publicDelivery'],
    'distinctCapacity': status['audioNegativeCoverageAssembly']['distinctCapacity'],
    'pcmCache': status['pcmCacheAdoption']['unit'],
    'pcmWebAudio': status['pcmCacheAdoption']['webAudio'],
    'studioCurrentResource': read('docs/testing/R16-P85-01-CASE-ASSEMBLY.json')['receipts']['currentStudioResourceAudit'],
    'nativeCurrentResource': read('docs/testing/R16-P85-01-CASE-ASSEMBLY.json')['receipts']['currentNativeResourceAudit'],
}
rows = []
for name,path in selected.items():
    data = read(path)
    changes = []
    for role in ['hashes','artifactHashes']:
        for file,expected in data.get(role,{}).items():
            actual = sha(file)
            if actual != expected: changes.append(dict(role=role,path=file,expected=expected,actual=actual))
    rows.append(dict(name=name,receipt=path,receiptSha256=sha(path),originalStatus=data['status'],
        cases=[dict(id=c['id'],status=c['status']) for c in data.get('cases',[])],
        originalFailures=len(data.get('failures',[])),originalSkips=len(data.get('skips',[])),
        originalChangedInputs=len(data.get('changedInputs',[])),changedBindings=changes,
        sourceCurrency='CURRENT' if not changes else 'HISTORICAL_COMPLETE_BINDINGS',
        accepted=False))
report = dict(identity='r16-p85-audio-source-currency/1',status='INVENTORY_COMPLETE_NOT_ACCEPTANCE',
    task='P85-02',formalCaseStatus='NOT_RUN',qualification='NOT_RUN',rows=rows,
    checkedFiles=len(cache),changedBindings=sum(len(r['changedBindings']) for r in rows),
    currentReportCount=sum(not r['changedBindings'] for r in rows),
    distinctPhysicalEndpointSwitch='NOT_RUN',
    scope='Selected real endpoint, negative, PCM and resource receipts only. Every original FAIL/SKIP/NOT_RUN retained. No automatic case acceptance, new devices, window launch, long measurement or SDK/runtime support inference.',
    hashes={str((ROOT/status_path).resolve()):sha(status_path),str(Path(__file__).resolve()):sha(Path(__file__).resolve())},
    artifactHashes={str((ROOT/r['receipt']).resolve()):r['receiptSha256'] for r in rows})
(OUT/'result.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(status=report['status'],receipt=str(OUT/'result.json'),checkedFiles=len(cache),
    currentReportCount=report['currentReportCount'],changedBindings=report['changedBindings'],
    summaries=[dict(name=r['name'],status=r['originalStatus'],changed=len(r['changedBindings'])) for r in rows])))
