"""Build exact native Player sources with one isolated read-only trace projection."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import tomllib
import traceback

ROOT = Path(__file__).resolve().parents[2]
CONTRACT = ROOT / 'docs/testing/R16-NATIVE-UI-RESOURCE-FRAMES.json'
NAME = 'ai-game-player-resource-observer'
ANCHOR = '"controller":self.controller_presentation.as_ref().map(|p|p.report())}));'
PROJECTION = '''"controller":self.controller_presentation.as_ref().map(|p|p.report()),
                                "uiResources":self.native_ui.as_ref().map(|ui|{
                                    let report=ui.report();
                                    json!({"version":report["version"],"document":report["document"],"sourceSha256":report["sourceSha256"],
                                        "dpi":report["dpi"],"viewport":report["viewport"],"closed":report["closed"],
                                        "work":report["work"],"glyphWork":report["glyphWork"],"glyphResidency":report["glyphResidency"],
                                        "paintNodesBuilt":report["paintNodesBuilt"],"paintNodes":report["paintNodes"],"paintItems":report["paintItems"]})
                                }),
                                "uiTextureResidency":{"owners":renderer.ui_texture_sources.len(),
                                    "entries":renderer.ui_texture_sources.keys().filter(|key|renderer.texture_cache.contains_key(*key)).count(),
                                    "payloadBytes":renderer.ui_texture_sources.keys().filter_map(|key|renderer.texture_cache.get(key))
                                        .map(|binding|u64::from(binding.dimensions[0])*u64::from(binding.dimensions[1])*4).sum::<u64>(),
                                    "work":renderer.ui_texture_work}}));'''

def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream,'sha256').hexdigest()
def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))
def write(path, data):
    Path(path).write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n',encoding='utf8')

def execute(out, label, command):
    with (out / (label + '.stdout.txt')).open('w',encoding='utf8') as stdout, (out / (label + '.stderr.txt')).open('w',encoding='utf8') as stderr:
        result = subprocess.run(command,cwd=ROOT,stdout=stdout,stderr=stderr,
            creationflags=subprocess.CREATE_NO_WINDOW)
    write(out / (label+'.json'),dict(command=command,exit=result.returncode,
        stdout=str(out/(label+'.stdout.txt')),stderr=str(out/(label+'.stderr.txt'))))
    assert result.returncode == 0, (label,(out/(label+'.stderr.txt')).read_text(encoding='utf8')[-12000:])

def prepare(out):
    contract = read(CONTRACT)
    assert contract['identity'] == 'r16-native-ui-resource-frames/3'
    assert sha(ROOT/'target/release/ai-game-player.exe') == contract['originalBinarySha256']
    assert sha(ROOT/'Cargo.lock') == contract['rootLockSha256']
    original = ROOT/contract['originalBuild']
    receipt = read(original)
    assert receipt['status'] == 'PASS' and not receipt['failures'] and not receipt['skips'] and not receipt['changedInputs']
    bindings = {}
    for role in ['hashes','artifactHashes']:
        for p, expected in receipt[role].items():
            path = (ROOT/p).resolve()
            assert sha(path) == expected, str(path)
            bindings[str(path)] = expected
    for p in [Path(__file__).resolve(),CONTRACT,original,ROOT/'crates/player/Cargo.toml',ROOT/'Cargo.toml']:
        bindings[str(p)] = sha(p)
    isolated = out/'isolated-root'
    root_manifest = ROOT/'Cargo.toml'
    workspace = tomllib.loads(root_manifest.read_text(encoding='utf8'))
    for member in workspace['workspace']['members']:
        shutil.copytree(ROOT/member,isolated/member,
            ignore=shutil.ignore_patterns('target','.git','artifacts','__pycache__','.aigame'))
    for folder in ['schemas','templates','sdk','third-party/noto-sans-sc','third-party/ai-game-sans-sc']:
        shutil.copytree(ROOT/folder,isolated/folder,
            ignore=shutil.ignore_patterns('target','.git','artifacts','__pycache__','.aigame'))
    shutil.copyfile(root_manifest,isolated/'Cargo.toml')
    shutil.copyfile(ROOT/'Cargo.lock',isolated/'Cargo.lock')
    copied = {}
    for path in isolated.rglob('*'):
        if path.is_file():
            origin = ROOT/path.relative_to(isolated)
            assert sha(path) == sha(origin)
            copied[str(path)] = dict(original=str(origin),originalSha256=sha(origin))
            bindings[str(origin)] = sha(origin)
    edits = []
    def edited(path,patches):
        source = path.read_text(encoding='utf8')
        for item in patches:
            assert source.count(item['original']) == item['occurrences'],item['original']
            source=source.replace(item['original'],item['replacement'])
        path.write_text(source,encoding='utf8')
        origin=ROOT/path.relative_to(isolated)
        edits.append(dict(original=str(origin),generated=str(path),originalSha256=sha(origin),
            generatedSha256=sha(path),patches=patches))
    main=isolated/'crates/player/src/main.rs'
    edited(main,[dict(original=ANCHOR,replacement=PROJECTION,occurrences=1)])
    player_manifest=isolated/'crates/player/Cargo.toml'
    edited(player_manifest,[dict(original='default-run = "ai-game-player"',
        replacement='default-run = "'+NAME+'"\nautobins = false',occurrences=1),
        dict(original='[dependencies]',replacement='[[bin]]\nname = "'+NAME+'"\npath = "src/main.rs"\n\n[dependencies]',occurrences=1)])
    for path in [isolated/'Cargo.toml',*[isolated/m/'Cargo.toml' for m in workspace['workspace']['members']]]:
        text=path.read_text(encoding='utf8')
        patches=[]
        for relative in re.findall(r'path = "([^"]+)"',text):
            resolved=(ROOT/path.relative_to(isolated).parent/relative).resolve()
            if resolved.is_relative_to(ROOT/'third-party'):
                old='path = "'+relative+'"'
                patches.append(dict(original=old,replacement='path = '+json.dumps(resolved.as_posix()),occurrences=text.count(old)))
        if patches:edited(path,patches)
    manifest_path = isolated/'Cargo.toml'
    method = dict(identity='r16-native-ui-resource-observer-build/1',
        contractSha256=sha(CONTRACT),originalBuild=str(original),sourceCopies=copied,
        sourceEdits=edits,
        isolatedRoot=str(isolated),manifest=str(manifest_path),
        binName=NAME,packageNameUnchanged=True,workspaceMembersUnchanged=True,
        isolatedLock=str(isolated/'Cargo.lock'),lockSha256=sha(isolated/'Cargo.lock'),
        productChanges=False,qualification='NOT_RUN',hashes=bindings)
    write(out/'method.json',method)
    return manifest_path,method

def dependency_check(out, manifest):
    command = ['cargo','metadata','--locked','--format-version','1',
        '--filter-platform','x86_64-pc-windows-msvc','--manifest-path',str(manifest)]
    execute(out,'metadata',command)
    metadata = read(out/'metadata.stdout.txt')
    locked = tomllib.loads((ROOT/'Cargo.lock').read_text(encoding='utf8'))
    keys = {(p['name'],p['version'],p.get('source')):p for p in locked['package']}
    selected = []
    for p in metadata['packages']:
        key = (p['name'],p['version'],p.get('source'))
        assert key in keys, key
        if p.get('source'):
            assert keys[key].get('checksum'), key
        selected.append(dict(name=p['name'],version=p['version'],source=p.get('source'),
            checksum=keys[key].get('checksum'),manifest=p['manifest_path']))
    lock_hash = sha(manifest.parent/'Cargo.lock')
    assert sha(ROOT/'Cargo.lock') == lock_hash
    write(out/'dependencies.json',dict(status='PASS',selected=selected,
        lockedRegistryIdentitiesAndChecksums=True,rootAndIsolatedLocksIdentical=True,
        workspaceMembersPreserved=True))
    return lock_hash

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--prepare-only',action='store_true')
    args=parser.parse_args()
    base=ROOT/'artifacts/engine-functional/r16-native-ui-resource-frames'
    base.mkdir(exist_ok=True)
    out=Path(tempfile.mkdtemp(prefix='build-',dir=base))
    failure,method,binary=None,None,None
    try:
        manifest,method=prepare(out)
        print(json.dumps(dict(output=str(out),phase='prepared',manifest=str(manifest))),flush=True)
        if args.prepare_only:return 0
        method['lockSha256'] = dependency_check(out,manifest)
        method['rootAndIsolatedLocksIdentical'] = True
        write(out/'method.json',method)
        command=['cargo','build','--locked','--offline','--release','--manifest-path',str(manifest),
            '--target-dir',str(ROOT/'target'),'-p','ai-game-player','--bin',NAME]
        print(json.dumps(dict(phase='building',command=command)),flush=True)
        execute(out,'build',command)
        produced=ROOT/'target/release'/ (NAME+'.exe')
        binary=out/(NAME+'.exe')
        shutil.copyfile(produced,binary)
        assert all(sha(p)==v for p,v in method['hashes'].items())
        changed={e['generated']:e['generatedSha256'] for e in method['sourceEdits']}
        for p,row in method['sourceCopies'].items():
            assert sha(p)==changed.get(p,row['originalSha256']), p
        assert sha(method['isolatedLock'])==method['lockSha256']
    except Exception:
        failure=traceback.format_exc()
    report=dict(identity='r16-native-ui-resource-observer-build/1',status='FAIL' if failure else 'PASS',
        qualification='NOT_RUN',failure=failure,failures=[] if failure is None else [failure],skips=[],changedInputs=[],
        binary=str(binary) if binary else None,binarySha256=sha(binary) if binary and binary.exists() else None,
        method=str(out/'method.json'),hashes=method['hashes'] if method else {},
        artifactHashes={str(p):sha(p) for p in out.rglob('*') if p.is_file()},
        scope='Isolated source-identical Player except one pure scalar trace projection; compilation is not window qualification or productbinary replacement.')
    write(out/'result.json',report)
    print(json.dumps(dict(path=str(out/'result.json'),status=report['status'],failure=failure)))
    return 1 if failure else 0

if __name__=='__main__':
    raise SystemExit(main())
