"""Preserve v1, freeze exact schema corrections and reuse its successful tick1."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream,'sha256').hexdigest()


def main():
    contract_path = ROOT/'docs/testing/R16-P86-CROSS-HOST-AUDIO-STATES-V2.json'
    contract = json.loads(contract_path.read_text(encoding='utf8'))
    prior_path = ROOT/contract['previousResult']
    prior = json.loads(prior_path.read_text(encoding='utf8'))
    assert prior['status'] == 'FAIL' and len(prior['cases']) == len(prior['failures']) == 4
    hashes = {str(p):sha(p) for p in [contract_path,prior_path,Path(__file__).resolve()]}
    for field in ('hashes','artifactHashes'):
        for p,h in prior[field].items():
            assert sha(p) == h,p
            hashes[p] = h
    source_path = ROOT/'scripts/engine/check-r16-p86-cross-host-audio-states.py'
    source = source_path.read_text(encoding='utf8')
    original = source
    patches = []
    def patch(before,after):
        nonlocal source
        assert source.count(before) == 1,before
        source = source.replace(before,after)
        patches.append(dict(original=before,replacement=after))
    patch("'docs/testing/R16-P86-CROSS-HOST-AUDIO-STATES.json'","'docs/testing/R16-P86-CROSS-HOST-AUDIO-STATES-V2.json'")
    patch("contract = read('docs/testing/R16-P86-CROSS-HOST-AUDIO-STATES-V2.json')", """contract = read('docs/testing/R16-P86-CROSS-HOST-AUDIO-STATES-V2.json')
    previous = receipt(contract['previousResult'], 'FAIL')
    assert len(previous['failures']) == 4
    read(contract['inherits'])
    bind(contract['primarySchema'])""")
    patch("active=value['enabled']", "active=component.get('enabled',True) and observation['checkpoint']['object_metadata'][key['object']]['effective']['enabled']")
    before = """            run = subprocess.run(command,cwd=ROOT,capture_output=True,timeout=30,creationflags=subprocess.CREATE_NO_WINDOW)
            (out/f'command-{tick}.json').write_text(json.dumps(dict(command=command,exit=run.returncode,stdout=run.stdout.decode('utf8'),stderr=run.stderr.decode('utf8')),indent=2)+'\\n',encoding='utf8')
            assert run.returncode == 0, run.stderr.decode('utf8')
            observation = read(observation_path)"""
    after = """            reuse = contract['oracleReuse'].get(str(tick))
            if reuse:
                previous_command = read((ROOT/reuse).with_name(f'command-{tick}.json'))
                assert previous_command['exit'] == 0
                assert previous_command['command'][0:4] == command[0:4]
                observation_path = ROOT/reuse
            else:
                run = subprocess.run(command,cwd=ROOT,capture_output=True,timeout=30,creationflags=subprocess.CREATE_NO_WINDOW)
                (out/f'command-{tick}.json').write_text(json.dumps(dict(command=command,exit=run.returncode,stdout=run.stdout.decode('utf8'),stderr=run.stderr.decode('utf8')),indent=2)+'\\n',encoding='utf8')
                assert run.returncode == 0, run.stderr.decode('utf8')
            observation = read(observation_path)"""
    patch(before,after)
    patch("            assert a is not None and b is not None", """            assert (a is None) == (b is None), 'OBSERVATION_CHANGED_NO_AUDIO_PUBLICATION'
            if a is None:
                pairs.append(off['tick'])
                continue""")
    patch("return dict(matchedPublications=700,ignoredComparisonFields=['snapshot.session'],", "return dict(matchedPublications=700,actualAudioMessages=13,noChangePublications=687,ignoredComparisonFields=['snapshot.session'],")
    patch("        assert pairs == list(range(1,701))", """        assert pairs == list(range(1,701))
        assert sum(r.get('audio') is not None for r in studio['off']['final']['publications'][:700]) == 13
        assert sum(r.get('audio') is not None for r in studio['on']['final']['publications'][:700]) == 13""")
    # Generated code lives below artifacts; repository modules remain addressed.
    patch("ROOT = Path(__file__).resolve().parents[2]", "ROOT = Path("+repr(str(ROOT))+')')
    restored = source
    for p in reversed(patches):
        assert restored.count(p['replacement']) == 1
        restored = restored.replace(p['replacement'],p['original'])
    assert restored == original
    out = Path(tempfile.mkdtemp(prefix='prepared-v2-',dir=prior_path.parent.parent))
    path = out/'check.py'
    path.write_text(source,encoding='utf8')
    compile(source,str(path),'exec')
    method = dict(identity=contract['identity'],status='PREPARED_NOT_EXECUTED',contract=str(contract_path),generated=str(path),
                  generatedSha256=sha(path),source=str(source_path),patches=patches,hashes=hashes,
                  sourceChanged=False,oldFailuresRetained=True,physicalRecollection=False,qualification='NOT_RUN')
    (out/'method.json').write_text(json.dumps(method,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print(json.dumps(dict(status=method['status'],checker=str(path),method=str(out/'method.json'))))


if __name__ == '__main__':
    main()
