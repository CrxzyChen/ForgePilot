"""Run original actual200% cases with an explicit owned-focus precondition."""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-current-player-font-window'
INPUT = 'scripts/engine/check-r16-mixed-player-dpi200-input-journey.ts'
FONT = 'scripts/engine/check-r16-font-profile-player-window.ts'
AUDIT = 'scripts/engine/check-r16-mixed-player-dpi200-input-evidence.py'
PREVIOUS_BUILD = 'artifacts/engine-functional/R16/release-player-build/run-5TJet0/result.json'
PREVIOUS_FONT = 'artifacts/engine-functional/R16/font-profile-player-window-dpi200/run-2lMc0W/result.json'


def read(path):
    return json.loads((ROOT / path).read_text(encoding='utf8'))


def sha(path):
    with (ROOT / path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(path, value):
    path.write_text(json.dumps(value, indent=2, ensure_ascii=False) + '\n', encoding='utf8')


def main():
    build = Path(sys.argv[1]).resolve()
    BASE.mkdir(exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='run-', dir=BASE))
    print(json.dumps({'output': str(out)}), flush=True)
    tracked = [__file__, str(build), INPUT, FONT, AUDIT, PREVIOUS_BUILD, PREVIOUS_FONT,
               'scripts/engine/check-r16-mixed-player-input-evidence.py',
               'scripts/engine/check-r16-mixed-player-input-window.py',
               'scripts/engine/check-r16-mixed-player-dpi200-input-window.py',
               'scripts/engine/check-r16-mixed-player-dpi150-input-window.py',
               'docs/testing/R16-PLAYER-FOCUS-PRECONDITION.json',
               'lib/roadmap.ts', 'docs/design/ENGINE-FUNCTIONAL-PLAN.json',
               'target/release/ai-game-player.exe']
    before = {str(p): sha(p) for p in tracked}
    old_build, old_font = read(PREVIOUS_BUILD), read(PREVIOUS_FONT)
    applicability = {}
    for name, receipt in [('previousBuild',old_build), ('previousFontWindow',old_font)]:
        applicability[name] = [dict(map=field, path=p, recorded=h, current=sha(p))
            for field in ['hashes','artifactHashes'] for p,h in receipt[field].items() if sha(p) != h]
    write(out/'prior-applicability.json', applicability)
    write(out/'method.json',dict(identity='r16-current-player-font-window/2',
        scope='Current ordinary Release Player200%DPI original eight input windows followed by two missing/explicit replacement windows. No physical150%DPI,performance or full P85-01 acceptance.',
        method='Unchanged original TS runners, shared helper body, case IDs and assertions. The actual192DPI wrapper establishes the posted active/focus precondition described by R16-PLAYER-FOCUS-PRECONDITION.json. Current locked build receipt; every source/binary/fixture/artifact binding required. No historical source exemptions. Posted input/composed capture remains explicitly synthetic.',
        workload=dict(inputWindows=8,inputPhaseAssertions=65,fontWindows=2,fontGateCases=3,titlePixelPairs=3,voicesPerWindow=32),
        qualification='NOT_RUN', hashes=before))
    receipts, failure = {}, None
    def node(name, runner, dependency, expected):
        command=['node',runner,str(dependency)]
        done=subprocess.run(command,cwd=ROOT,capture_output=True,encoding='utf8',errors='replace',
            timeout=780,creationflags=subprocess.CREATE_NO_WINDOW)
        write(out/(name+'-command.json'),dict(command=command,exitCode=done.returncode,stdout=done.stdout,stderr=done.stderr))
        locations=re.findall(r'; (.+)\r?$',done.stdout,re.MULTILINE)
        assert len(locations)==1,done.stdout[-1000:]+done.stderr[-1000:]
        path=Path(locations[0].strip())/'result.json';gate=read(path);receipts[name]=str(path)
        print(json.dumps(dict(stage=name,status=gate['status'],cases=len(gate['cases']),receipt=str(path))),flush=True)
        assert done.returncode==0 and gate['status']=='PASS',str(path)
        assert len(gate['cases'])==expected and all(c['status']=='PASS' for c in gate['cases'])
        assert gate['failures']==gate['skips']==gate['changedInputs']==[]
        for field in ['hashes','artifactHashes']:
            for p,h in gate[field].items():assert sha(p)==h,p
        return path,gate
    try:
        receipt=read(build)
        assert receipt['status']=='PASS' and receipt['failures']==receipt['skips']==receipt['changedInputs']==[]
        for field in ['hashes','artifactHashes']:
            for p,h in receipt[field].items():assert sha(p)==h,p
        assert receipt['cases'][0]['details']['sha256']==old_build['cases'][0]['details']['sha256']
        receipts['build']=str(build)
        input_path,_=node('input',INPUT,build,8)
        command=[sys.executable,'-X','utf8',AUDIT,str(input_path)]
        done=subprocess.run(command,cwd=ROOT,capture_output=True,encoding='utf8',errors='replace',timeout=180,creationflags=subprocess.CREATE_NO_WINDOW)
        write(out/'input-audit-command.json',dict(command=command,exitCode=done.returncode,stdout=done.stdout,stderr=done.stderr))
        result=json.loads(done.stdout.strip().splitlines()[-1]);receipts['inputAudit']=result['path']
        audit=read(result['path'])
        print(json.dumps(dict(stage='input-audit',status=audit['status'],cases=audit['cases'])),flush=True)
        assert done.returncode==0 and audit['status']=='PASS'
        _,font=node('font',FONT,input_path,3)
        assert [c['id'] for c in font['cases']]==[c['id'] for c in old_font['cases']]
        assert all(sha(p)==h for p,h in before.items())
    except Exception:
        failure=traceback.format_exc()
    report=dict(identity='r16-current-player-font-window/2',status='FAIL' if failure else 'CURRENT_ACTUAL200_INPUT_AND_FONT_PASS',
        qualification='NOT_RUN',receipts=receipts,failure=failure,hashes=before,
        artifactHashes={str(p):sha(p) for p in out.iterdir() if p.is_file()},
        scope='Original functional input and realreplacement font display on actual192DPI only; no Player144DPI,memory,CPU/GPU,physical input or wholeformalcase acceptance.')
    write(out/'result.json',report)
    print(json.dumps(dict(output=str(out/'result.json'),status=report['status'],failure=failure)),flush=True)
    return int(failure is not None)


if __name__=='__main__':
    raise SystemExit(main())
