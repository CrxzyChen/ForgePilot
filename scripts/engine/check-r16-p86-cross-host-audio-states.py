"""Same SDK source, two actual host recordings and current semantic oracle."""
import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import subprocess
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]


def load(name,path):
    spec = importlib.util.spec_from_file_location(name,ROOT/path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def main():
    admission = load('p86_scoped_source_admission','scripts/engine/check-r16-scheduled-audio-source-readmission.py')
    admission.source_map = {}
    read,receipt,bind = admission.read,admission.receipt,admission.bind
    contract = read('docs/testing/R16-P86-CROSS-HOST-AUDIO-STATES.json')
    owner = read(contract['ownerDeferral'])
    assert owner['status'] == 'TEMPORARILY_DEFERRED_BY_OWNER' and owner['workOrder']['nextTask'] == 'P86-01'
    proof = receipt(contract['sources']['studioApplicability'])
    admission.source_map = proof['mappings']
    fixture = receipt(contract['sources']['fixture'])
    player = receipt(contract['sources']['player'])
    pair = receipt(contract['sources']['nativePair'])
    audit = receipt(contract['sources']['nativeAudit'])
    assert len(audit['cases']) == 10 and len(pair['groups']) == 2
    binary = (ROOT/player['cases'][0]['details']['binary']).resolve()
    package_path = Path(fixture['cases'][0]['details']['package'])
    package = read(package_path)
    program = package['runtime']['native']['program']
    assert program['seed'] == 1601 and len(program['audio']['voices']) == 32 and len(program['audio']['clips']) == 4
    base = ROOT/'artifacts/engine-functional/r16-p86-cross-host-audio-states'
    base.mkdir(parents=True,exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='run-',dir=base))
    cases,failures = [],[]
    def case(name,function):
        try:
            details = function()
            cases.append(dict(id=name,status='PASS',details=details))
            return details
        except Exception:
            cases.append(dict(id=name,status='FAIL',error=traceback.format_exc()))
            failures.append(name)
            return None

    studio = {}
    for group in proof['groups']:
        receipt(group['capture'])
        studio[group['name']] = read(group['raw'])
    native = {}
    for group in pair['groups']:
        receipt(group['capture'])
        native[group['name']] = read(group['raw'])
    ticks = contract['ticks']
    ids = [v['id'] for v in program['audio']['voices']]
    assert len(set(ids)) == 32
    expected_by_key = {(v['key']['object'],v['key']['component']):v['id'] for v in program['audio']['voices']}
    references = {}

    def oracle():
        for tick in ticks:
            request_path,observation_path = out/f'request-{tick}.json',out/f'observed-{tick}.json'
            request_path.write_text(json.dumps(dict(ticks=tick))+'\n',encoding='utf8')
            command = [str(binary),'--package',str(package_path),'--observe-runtime',str(observation_path),'--request',str(request_path)]
            run = subprocess.run(command,cwd=ROOT,capture_output=True,timeout=30,creationflags=subprocess.CREATE_NO_WINDOW)
            (out/f'command-{tick}.json').write_text(json.dumps(dict(command=command,exit=run.returncode,stdout=run.stdout.decode('utf8'),stderr=run.stderr.decode('utf8')),indent=2)+'\n',encoding='utf8')
            assert run.returncode == 0, run.stderr.decode('utf8')
            observation = read(observation_path)
            assert observation['tick'] == tick and observation['status'] == 'completed'
            voices = {}
            for key,component in observation['checkpoint']['components']:
                if component['component_type'] != 'audio:voice':
                    continue
                semantic = expected_by_key[(key['object'],key['component'])]
                assert semantic not in voices
                value = component['value']
                assert value['voiceId'] == semantic
                voices[semantic] = dict(id=semantic,active=value['enabled'],clip=value['clipId'],
                    anchorTick=value['anchorTick'],positionUnits=value['positionUnits'],playSequence=value['playSequence'],
                    playing=value['playing'],looping=value['loop'])
            assert set(voices) == set(ids)
            references[tick] = dict(revision=observation['revision'],voices=voices)
        return dict(ticks=ticks,voicesPerTick=32,states=160,currentRelease=str(binary),package=str(package_path),
                    scope='Current ordinary SDK headless reference only; actual two-host recordings are separately compared.')

    case('current-sdk-reference-at-five-original-action-ticks',oracle)
    def studio_compare():
        assert len(references) == 5
        matches = []
        for name,raw in studio.items():
            rows = raw['final']['publications']
            assert [r['tick'] for r in rows] == list(range(1,raw['lastTick']+1)) and raw['lastTick'] >= 700
            assert len({(r['session'],r['generation']) for r in rows}) == 1
            assert raw['fullWorkbench'] and raw['final']['starts'] == raw['final']['stops'] == 96
            for tick in ticks:
                publication = rows[tick-1]['audio']
                snapshot = publication['snapshot']
                payload = snapshot['payload'] if publication['kind'] == 'replace' else publication
                assert snapshot['revision'] == references[tick]['revision'] and snapshot['tick'] == tick
                states = {}
                for row in payload['voices']:
                    value = row['state']
                    states[row['id']] = dict(id=row['id'],active=row['active'],clip=value['clipId'],
                        anchorTick=value['anchorTick'],positionUnits=value['positionUnits'],playSequence=value['playSequence'],
                        playing=value['playing'],looping=value['loop'])
                assert states == references[tick]['voices'], 'STUDIO_SDK_STATE_MISMATCH'
                matches.append(dict(group=name,tick=tick,voices=32,execution=snapshot['revision']))
        return dict(actualHost='Full ordinary Workbench actual recorded window and endpoint',matches=matches,states=320)

    case('actual-studio-states-match-current-sdk-reference',studio_compare)
    def native_compare():
        assert len(references) == 5
        matches = []
        for name,raw in native.items():
            assert raw['status'] == 'CAPTURED_NOT_QUALIFIED' and raw['lastTick'] >= 700
            assert raw['playerExit'] == raw['observerExit'] == 0 and raw['terminal']['ok']
            cursor = raw['cursorTrace']
            assert cursor['retired'] and not cursor['truncated'] and not cursor['clockFailed'] and cursor['failure'] is None
            rows = cursor['records']
            assert len({(r['session'],r['execution']) for r in rows}) == 1
            for tick in ticks:
                selected = [r for r in rows if r['stage'] == 'voice-admitted' and r['tick'] == tick]
                assert len(selected) == 32 and all(r['execution'] == references[tick]['revision'] for r in selected)
                states = {r['voice']['id']:r['voice'] for r in selected}
                assert states == references[tick]['voices'], 'PLAYER_SDK_STATE_MISMATCH'
                matches.append(dict(group=name,tick=tick,voices=32,execution=selected[0]['execution']))
        return dict(actualHost='Ordinary native Player recorded window/endpoint; isolated measurement source applicability bound by original native audit.',
                    matches=matches,states=320,callbackCpu='NOT_MEASURED')

    case('actual-player-states-match-current-sdk-reference',native_compare)
    def studio_neutrality():
        pairs = []
        for off,on in zip(studio['off']['final']['publications'][:700],studio['on']['final']['publications'][:700]):
            a,b = copy.deepcopy(off.get('audio')),copy.deepcopy(on.get('audio'))
            assert a is not None and b is not None
            # These are distinct actual sessions. Exclude that identity alone;
            # retain revision, Tick, ordered members, gains, source and resources.
            a['snapshot'].pop('session')
            b['snapshot'].pop('session')
            assert a == b, 'OBSERVATION_CHANGED_AUTHORITATIVE_AUDIO_PUBLICATION'
            pairs.append(off['tick'])
        assert pairs == list(range(1,701))
        return dict(matchedPublications=700,ignoredComparisonFields=['snapshot.session'],
                    scope='Actual default/detailed-observation state equivalence only; timing and UI pixel neutrality are separate.')

    case('actual-studio-observation-keeps-all700-audio-publications',studio_neutrality)
    bind(__file__)
    changed = [p for p,h in admission.hashes.items() if hashlib.sha256(Path(p).read_bytes()).hexdigest() != h]
    result = dict(identity=contract['identity'],status='PASS' if not failures and not changed else 'FAIL',
                  scope=contract['scope'],cases=cases,failures=failures,changedInputs=changed,skips=[],
                  hashes=admission.hashes,projections=admission.projections,
                  artifactHashes={str(p):admission.sha(p) for p in out.rglob('*') if p.is_file()},
                  retainedFailures=proof['retainedFailures'],actualDistinctDeviceSwitch='DEFERRED_NOT_RUN',
                  coverageLimits=contract['coverageLimits'],qualification='NOT_RUN',formalCaseAdmission=False)
    path = out/'result.json'
    path.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print(json.dumps(dict(status=result['status'],path=str(path),cases=len(cases),failures=failures,bindings=len(admission.hashes))),flush=True)
    return 0 if result['status'] == 'PASS' else 1


if __name__ == '__main__':
    raise SystemExit(main())
