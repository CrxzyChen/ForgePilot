"""Read-only admission of the already compiled isolated Player observer."""
import argparse
import ast
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import tomllib
import traceback

ROOT = Path(__file__).resolve().parents[2]
BUILDER = ROOT/'scripts/engine/build-r16-native-ui-resource-observer.py'
CONTRACT = ROOT/'docs/testing/R16-NATIVE-UI-RESOURCE-FRAMES.json'

def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream,'sha256').hexdigest()
def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))
def write(path,value):
    Path(path).write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n',encoding='utf8')

def audit(build,out):
    old=read(build/'result.json'); method=read(build/'method.json'); contract=read(CONTRACT)
    archived=build/'builder-at-failure.py'
    assert old['status']=='FAIL' and len(old['failures'])==1 and not old['skips'] and not old['changedInputs']
    assert 'AssertionError:' in old['failure'] and old['failure'].rstrip().endswith('isolated-root\\Cargo.toml')
    assert sha(archived)==old['hashes'][str(BUILDER)]
    before=archived.read_text(encoding='utf8')
    obsolete='''sourceEdits=[dict(original=str(ROOT/'crates/player/src/main.rs'),generated=str(main),
            originalSha256=sha(ROOT/'crates/player/src/main.rs'),generatedSha256=sha(main),
            patches=[dict(original=ANCHOR,replacement=PROJECTION,occurrences=1)])]'''
    assert before.count(obsolete)==1
    assert ast.dump(ast.parse(before.replace(obsolete,'sourceEdits=edits')))==ast.dump(ast.parse(BUILDER.read_text(encoding='utf8')))
    bindings={str(BUILDER):sha(BUILDER),str(CONTRACT):sha(CONTRACT),str(archived):sha(archived),str(build/'result.json'):sha(build/'result.json')}
    for role in ['hashes','artifactHashes']:
        for p,expected in old[role].items():
            if Path(p)==BUILDER and role=='hashes':continue
            assert sha(p)==expected,p
            bindings[p]=expected
    isolated=Path(method['isolatedRoot'])
    assert sha(ROOT/'target/release/ai-game-player.exe')==contract['originalBinarySha256']
    assert sha(ROOT/'Cargo.lock')==sha(isolated/'Cargo.lock')==contract['rootLockSha256']
    edits={}
    def replay(path,patches):
        original=ROOT/path.relative_to(isolated)
        text=original.read_text(encoding='utf8')
        for patch in patches:
            assert text.count(patch['original'])==patch['occurrences'],patch
            text=text.replace(patch['original'],patch['replacement'])
        assert path.read_bytes()==text.replace('\n',os.linesep).encode('utf8'),str(path)
        edits[str(path)]=dict(original=str(original),patches=patches,generatedSha256=sha(path))
    main=isolated/'crates/player/src/main.rs'
    assert len(method['sourceEdits'])==1 and method['sourceEdits'][0]['generated']==str(main)
    replay(main,method['sourceEdits'][0]['patches'])
    name='ai-game-player-resource-observer'
    replay(isolated/'crates/player/Cargo.toml',[
        dict(original='default-run = "ai-game-player"',replacement='default-run = "'+name+'"\nautobins = false',occurrences=1),
        dict(original='[dependencies]',replacement='[[bin]]\nname = "'+name+'"\npath = "src/main.rs"\n\n[dependencies]',occurrences=1)])
    workspace=tomllib.loads((ROOT/'Cargo.toml').read_text(encoding='utf8'))
    for relative in ['Cargo.toml',*[m+'/Cargo.toml' for m in workspace['workspace']['members']]]:
        origin=ROOT/relative; text=origin.read_text(encoding='utf8'); patches=[]
        for reference in re.findall(r'path = "([^"]+)"',text):
            resolved=(origin.parent/reference).resolve()
            if resolved.is_relative_to(ROOT/'third-party'):
                old_path='path = "'+reference+'"'
                patches.append(dict(original=old_path,replacement='path = '+json.dumps(resolved.as_posix()),occurrences=text.count(old_path)))
        if patches:
            assert str(isolated/relative) not in edits
            replay(isolated/relative,patches)
    for p,row in method['sourceCopies'].items():
        assert sha(row['original'])==row['originalSha256'],row['original']
        assert sha(p)==edits.get(p,{}).get('generatedSha256',row['originalSha256']),p
    build_run=read(build/'build.json')
    assert build_run['exit']==0
    assert build_run['command']==['cargo','build','--locked','--offline','--release','--manifest-path',str(isolated/'Cargo.toml'),'--target-dir',str(ROOT/'target'),'-p','ai-game-player','--bin',name]
    assert sha(old['binary'])==old['binarySha256']==sha(ROOT/'target/release'/ (name+'.exe'))
    metadata_command=['cargo','metadata','--locked','--offline','--format-version','1','--filter-platform','x86_64-pc-windows-msvc','--manifest-path',str(ROOT/'Cargo.toml')]
    result=subprocess.run(metadata_command,cwd=ROOT,capture_output=True,text=True,encoding='utf8',creationflags=subprocess.CREATE_NO_WINDOW)
    (out/'metadata.stdout.json').write_text(result.stdout,encoding='utf8')
    (out/'metadata.stderr.txt').write_text(result.stderr,encoding='utf8')
    write(out/'metadata-command.json',dict(command=metadata_command,exit=result.returncode))
    assert result.returncode==0,result.stderr[-3000:]
    root_metadata=json.loads(result.stdout); measured_metadata=read(build/'metadata.stdout.txt')
    def norm(value):
        if isinstance(value,str):return value.replace(isolated.as_posix(),ROOT.as_posix()).replace(str(isolated),str(ROOT))
        if isinstance(value,list):return [norm(v) for v in value]
        if isinstance(value,dict):return {k:norm(v) for k,v in value.items()}
        return value
    a=norm(root_metadata); b=norm(measured_metadata)
    assert a['workspace_members']==b['workspace_members']
    assert a['workspace_default_members']==b['workspace_default_members']
    assert a['resolve']==b['resolve'],'Resolved dependency/features graph differs'
    def packages(value):
        return {p['id']:{k:p[k] for k in ['name','version','source','dependencies','features','manifest_path']} for p in value['packages']}
    assert packages(a)==packages(b),'Package contracts differ'
    assert sha(ROOT/'Cargo.lock')==sha(isolated/'Cargo.lock')==contract['rootLockSha256']
    for p,expected in bindings.items():assert sha(p)==expected,p
    return dict(binary=old['binary'],binarySha256=old['binarySha256'],preservedFailure=str(build/'result.json'),
        readOnlyAdmission=True,recompiled=False,sourceCopies=len(method['sourceCopies']),sourceEdits=edits,
        dependencyGraphAndFeaturesExact=True,registryPackages=len(a['packages']),hashes=bindings,
        scope='Compilation and exact isolated measurement lineage only; window/resource qualification NOT_RUN.')

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('build',type=Path)
    args=parser.parse_args()
    out=Path(tempfile.mkdtemp(prefix='build-audit-',dir=ROOT/'artifacts/engine-functional/r16-native-ui-resource-frames'))
    value={}; failure=None
    try:value=audit(args.build.resolve(),out)
    except Exception:failure=traceback.format_exc()
    value.update(identity='r16-native-ui-resource-build-readmission/1',status='FAIL' if failure else 'PASS',
        qualification='NOT_RUN',failures=[] if failure is None else [failure],skips=[],changedInputs=[])
    value['hashes']={**value.get('hashes',{}),str(Path(__file__).resolve()):sha(__file__)}
    value['artifactHashes']={str(p):sha(p) for p in out.rglob('*') if p.is_file()}
    write(out/'result.json',value)
    print(json.dumps(dict(path=str(out/'result.json'),status=value['status'],failure=failure)))
    return 1 if failure else 0

if __name__=='__main__':raise SystemExit(main())
