"""Record actual bundled full-review parity, with unchanged formal acceptance."""
import hashlib
import json
import subprocess
import tempfile
from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def read(path):
    return json.loads((ROOT / path).read_text(encoding='utf8'))


@lru_cache(maxsize=None)
def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def sha(path):
    return digest((ROOT / path).resolve())


def ref(path):
    return dict(path=str((ROOT / path).resolve()), sha256=sha(path))


def verify(bindings):
    for path, expected in bindings.items():
        assert sha(Path(path)) == expected, path


paths = dict(
    sourceAggregate='artifacts/engine-functional/R17/P88-01-paged-proposal-admission-v2/run-sYZbGJ/result.json',
    bundledAggregate='artifacts/engine-functional/R17/P88-01-bundled-paged-admission-v2/run-sk47Ji/result.json',
    sourceBinary='artifacts/engine-functional/R17/P88-01-binary-review-v2/run-LPWv6i/result.json',
    bundledBinary='artifacts/engine-functional/R17/P88-01-bundled-binary-review-v2/run-taPByJ/result.json',
    methods='artifacts/engine-functional/r17-bundled-review-methods/run-2kCSpq/result.json',
)
data = {key: read(path) for key, path in paths.items()}
counts = dict(sourceAggregate=4,bundledAggregate=4,sourceBinary=3,bundledBinary=3)
for key,count in counts.items():
    result=data[key]
    assert result['status']=='PASS' and len(result['cases'])==count, key
    assert result['failures']==result['skips']==result['changedInputs']==[], key
    assert all(c['status']=='PASS' for c in result['cases'])
    verify(result['hashes'])
    verify(result['artifactHashes'])
methods=data['methods']
assert methods['status']=='PASS' and methods['lintExitCode']==0
verify(methods['sources'])
verify(methods['artifactHashes'])
assert sum(c['currentAssertions'] for c in methods['assertions'])==52
assert all(c['structurallyIdentical'] and c['originalAssertions']==c['currentAssertions'] for c in methods['assertions'])
for source,bundled in [('sourceAggregate','bundledAggregate'),('sourceBinary','bundledBinary')]:
    assert [c['id'] for c in data[source]['cases']]==[c['id'] for c in data[bundled]['cases']]
    for a,b in zip(data[source]['cases'],data[bundled]['cases']):
        assert a['details']['restored'] and b['details']['restored']
        if source=='sourceBinary':
            assert a['details']==b['details']
        else:
            for key in ['atomicFiles','outcomes','pages']:
                assert a['details'][key]==b['details'][key], (a['id'],key)
            assert a['details']['appliedTransaction'] and b['details']['appliedTransaction']

launch_path=Path('artifacts/engine-functional/r17-bundled-review-control/prepared-dc8O1v/launch.json')
launch=read(launch_path)
verify(launch['sources']);verify(launch['hashes'])
assert launch['installed']==launch['activeClientReplaced']==False
live=[]
for key in ['bundledAggregate','bundledBinary']:
    path=Path(next(p for p in data[key]['artifactHashes'] if p.endswith('live-bundled-hosts.json')))
    report=read(path)
    commands=[p['CommandLine'].replace('\\','/') for p in report['processes']]
    assert any(launch['server'].replace('\\','/') in c for c in commands)
    host=str(Path(launch['root'])/'dist/electron/compute-service/host.js').replace('\\','/')
    assert any(host in c for c in commands)
    live.append(ref(path))
wire={}
for key in counts:
    count=0;maximum=0
    for path in data[key]['artifactHashes']:
        if path.endswith('.jsonl'):
            for line in (ROOT/path).read_bytes().splitlines(keepends=True):
                json.loads(line);assert len(line)<=262144
                count+=1;maximum=max(maximum,len(line))
    wire[key]=dict(actualResponseLines=count,maximumCompleteUtf8Bytes=maximum,limitBytes=262144)

native=read(Path('artifacts/engine-functional/r16-current-public-audio/prepared-Ak33UA/build-binding.json'))
verify(native['protectedHashes'])
product_paths=[p for p in data['sourceBinary']['hashes'] if p.replace('\\','/').startswith('studio/')]
previous=read(Path('artifacts/engine-functional/R17/P88-01-binary-review-v2/run-gwDnqt/result.json'))
for path in product_paths:
    assert previous['hashes'][path]==data['sourceBinary']['hashes'][path],path

parent=ROOT/'artifacts/engine-functional/r17-bundled-review-record';parent.mkdir(parents=True,exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='record-',dir=parent))
closed=subprocess.run(['powershell.exe','-NoProfile','-File',str(ROOT/'scripts/engine/observe-r17-bundled-review.ps1'),'-Root',launch['root']],capture_output=True,encoding='utf8',timeout=15)
assert closed.returncode==0,closed.stderr
retired=json.loads(closed.stdout.lstrip('\ufeff'))
assert retired==[],retired
retirement=out/'retirement.json';retirement.write_text(json.dumps(dict(remainingMatchingNodeProcesses=retired,scope='Post-run ownership retirement observation only; no shutdown latency claim'),indent=2)+'\n',encoding='utf8')
commands={}
for key in counts:
    script='scripts/engine/check-r17-binary-review-v2.mjs' if key.endswith('Binary') else 'scripts/engine/check-r17-paged-proposal-admission-v2.mjs'
    commands[key]=dict(command='node',args=[script]+(['--bundled',str(launch_path)] if key.startswith('bundled') else []))
record=dict(
    identity='r17-bundled-complete-review-record/2',status='CURRENT_SOURCE_AND_ORDINARY_BUNDLED_REVIEW_PARITY_VERIFIED',
    contract=ref(Path('docs/design/R17-BUNDLED-COMPLETE-REVIEW-CONTRACT-v2.json')),recorder=ref(Path(__file__)),
    launch=ref(launch_path),receipts={key:ref(Path(path)) for key,path in paths.items()},
    exactInvocations=commands,legacyGateCommandNote='Shared gate command strings omit optional argv; use these exactInvocations and the launch bound in each bundled receipt to reproduce.',
    scopedCaseCounts=counts,originalAssertionsRetained=52,actualWire=wire,actualBundledHosts=live,retirement=ref(retirement),
    productSourceUnchangedSincePriorBinaryReview=True,productSourceBindingsChecked=len(product_paths),
    firstCurrentBundledResult='PASS: four aggregate and three binary scenarios. No product fix or invented failure baseline was needed.',
    preservedMethodLintFailure=dict(log=ref(Path('artifacts/engine-functional/r17-bundled-review-methods/run-t0yLCw/lint.txt')),checker=ref(Path('artifacts/engine-functional/r17-bundled-review-methods/run-t0yLCw/failed-checker.mjs')),correction='Added explicit string comparator to AST assertion-list sorting. No product or acceptance assertion changed.'),
    limitations=[
        'Only four required control entries were built with normal Studio Node settings. This is not an installer/package/release acceptance, and no active client was replaced.',
        'The ordinary bundled compute service was discovered and started by actual bundled MCP, with no source service injection. Live OS process paths establish MCP/compute .js execution; successful proposal/inverse operations cover preview and mutex worker behavior.',
        'PNG, PCM WAV and supported static GLB paths are covered; no visual-quality review, playback, GPU rendering, animated GLB, other binary formats or whole runtime delivery admission is claimed.',
        'Native Player inspection reuses its unchanged bound native implementation; kernel/world/guard binaries retain exact existing source-test hashes. Their whole-engine qualification is outside this review-path scope.',
        'Timing, memory peaks/trends, capacity maxima and sustained concurrent cancellation remain NOT_RUN. Functional tests may run concurrently and their elapsed times cannot support performance qualification.',
        'Workbench still substitutes empty strings for omitted file contents at initial open and restored Diff; its full text/binary review and v2 UI proposal admission remain incomplete.',
        'Formal R16 dependency, original48 tasks/192 cases, deferred second physical audio output and R16/R18 remaining qualification requirements are unchanged.',
    ],
    next='Implement and exercise complete revision-bound ChangeSet content in Workbench, including omitted text, binary evidence, stale/error/loading/cancel states and restored tabs; preserve approval authority and use real Electron checks before UI v2 admission.',
    qualification='NOT_RUN',formalAdmission=False,formalProgress=dict(accepted=33,total=48),
)
path=out/'record.json';path.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
status_path=ROOT/'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json';before=status_path.read_bytes();(out/'status-before.json').write_bytes(before)
status=json.loads(before);status['currentBundledCompleteReview']=ref(path);status_path.write_text(json.dumps(status,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(record=str(path),journeys=sum(counts.values()),retainedAssertions=52,wire=wire,formalProgress='33/48')))
