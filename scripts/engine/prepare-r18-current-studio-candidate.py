"""Reuse verified Studio bundles with an isolated current native Release pair.

Only the two reviewed Rust sources drift from the previous window candidate.
Retain previous bundles, binaries and evidence; redirect the diagnostic outputs
and copy the installation layout before replacing any private native file.
"""
import hashlib
import json
from pathlib import Path
import shutil
import tempfile

ROOT = Path(__file__).resolve().parents[2]


def read(p):
    return json.loads(Path(p).read_text(encoding='utf-8-sig'))


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def write(p, value):
    with Path(p).open('x', encoding='utf8') as stream:
        json.dump(value, stream, indent=2)


def replace_once(code, before, after):
    assert code.count(before) == 1, before
    return code.replace(before, after)


phase = ROOT / 'artifacts/engine-functional/r18-studio-phases/prepared-0f30Sv'
prior = read(phase / 'prepared.json')
release_path = ROOT / 'artifacts/engine-functional/r18-controller-field-schema/admission-1xkiniva/reviewed-build-binding.json'
assert sha(release_path) == 'c65ad48b3c2312d1b27b9511fbbbcf23a9e579e8163b9ebe60cf726527566fc3'
release = read(release_path)
registration_path = ROOT / 'artifacts/engine-functional/r18-controller-field-schema/verified-zhqfp727/record.json'
assert sha(registration_path) == '5650a697bc585a8734b029747b88755cdbf3d5784c41565094ff32508776667c'
registration = read(registration_path)
assert registration['tests']['passed'] == 48 and registration['tests']['failed'] == 0 and registration['tests']['ignored'] == 0
prior_review = phase / 'renderer-review.json'
assert sha(prior_review) == '4d143db01f0c937107618f84caa97f2a7fa9a0c2aeec2824cabbd5d2e264687d'
assert read(prior_review)['recoveries'] == 5
for p,h in {**release['sourceHashes'], **release['protectedHashes']}.items():
    assert sha(p) == h, p
old = {
    ROOT/'crates/engine-runtime/src/native_execution/animation_clock/controllers.rs':'7f66da0137a4a75cb0ace579c0c23154e3d625057c98503336078555c2cb3a0f',
    ROOT/'crates/engine-runtime/src/native_program/animation_controller_tests.rs':'02536061555632df584d4aed64a3d2a47574e6ef011fae1cbe70ab523b073e68',
}
assert sha(registration['source']['path']) == registration['source']['sha256']
recovered = registration['tests']['recoveredOriginalSource']
assert sha(recovered['path']) == recovered['sha256']
# The registration's Windows text write stored CRLF; its original-source
# recovery assertion used LF. Verify both bytes and the explicit normalization.
assert hashlib.sha256(Path(recovered['path']).read_text().encode()).hexdigest() == old[ROOT/'crates/engine-runtime/src/native_program/animation_controller_tests.rs']
reviewed=[]
def reviewed_bindings(values):
    result={}
    for p,h in values.items():
        current=sha(p)
        if current!=h:
            path=Path(p).resolve()
            assert path in old and old[path]==h, p
            assert release['sourceHashes'][str(path)]==current, p
            reviewed.append(dict(path=p,oldSha256=h,currentSha256=current,registration=str(registration_path)))
        result[p]=current
    return result

bindings=reviewed_bindings(prior['bindings'])
assert {Path(r['path']).resolve()for r in reviewed} == set(old)
profile=read(phase/'profile.json')
desktop=read(profile['preparedDelivery']['path'])
out=Path(tempfile.mkdtemp(prefix='current-candidate-',dir=phase.parent))
app=out/'app';original=Path(desktop['applicationRoot'])
for p,h in desktop['hashes'].items():
    source=Path(p);assert sha(source)==h,p
    relative=source.relative_to(original);target=app/relative
    assert target.resolve().is_relative_to(app.resolve())
    target.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(source,target)
replacements=[]
for binary in release['executables']:
    assert sha(binary['path'])==binary['sha256']
    target=app/'target/debug'/(binary['name']+'.exe')
    previous=sha(target);shutil.copyfile(binary['path'],target)
    replacements.append(dict(target=str(target),beforeSha256=previous,afterSha256=sha(target),releaseBinding=binary))
desktop.update(applicationRoot=str(app),sources=reviewed_bindings(desktop['sources']),
    copied=reviewed_bindings(desktop['copied'])|desktop['hashes'],
    hashes={str(p):sha(p)for p in app.rglob('*')if p.is_file()},
    replacements=replacements,installed=False,activeClientReplaced=False,
    scope='Current native Release runtime/Player with the unchanged verified current mixed-projection and MessagePort main/worker/renderer bundles. Other native helpers remain development. Actual mixed preview applicability only, not full Release Studio or performance qualification.')
write(out/'desktop.json',desktop)
profile['preparedDelivery']=dict(path=str(out/'desktop.json'),sha256=sha(out/'desktop.json'))
profile['currentNativeAdmission']=dict(path=str(release_path),sha256=sha(release_path))
write(out/'profile.json',profile)
wrapper=replace_once((phase/'main.mjs').read_text(),json.dumps(str(phase/'phases.json')),json.dumps(str(out/'phases.json')))
(out/'main.mjs').write_text(wrapper,encoding='utf8')
# Record executable paths at the existing process snapshot points. No extra
# process sampling cadence or per-Tick I/O is introduced.
probe_source=ROOT/'scripts/engine/r18-owned-process-snapshot.py'
probe=replace_once(probe_source.read_text(),"row.update(status='MEASURED', rss=memory.rss, private=memory.private,", "row.update(executable=process.exe(), status='MEASURED', rss=memory.rss, private=memory.private,")
(out/'process-probe.py').write_text(probe,encoding='utf8')
actor=replace_once((phase/'actor.mjs').read_text(),json.dumps(str(phase/'main.mjs')),json.dumps(str(out/'main.mjs')))
actor=replace_once(actor,"resolve('scripts/engine/r18-owned-process-snapshot.py')",json.dumps(str(out/'process-probe.py')))
(out/'actor.mjs').write_text(actor,encoding='utf8')
for name in ['edits.json','worker-edits.json','ui-edits.json','renderer-edits.json']:
    shutil.copyfile(phase/name,out/name)
for p in [Path(__file__).resolve(),phase/'prepared.json',prior_review,release_path,registration_path,probe_source,*out.iterdir()]:
    if p.is_file():bindings[str(p)]=sha(p)
bindings.update(desktop['hashes'])
for p,h in bindings.items():assert sha(p)==h,p
record={**prior,'status':'PREPARED_NOT_EXECUTED','actor':str(out/'actor.mjs'),'profile':str(out/'profile.json'),
        'phaseOutput':str(out/'phases.json'),'bindings':bindings,'currentNativeReplacements':replacements,
        'reviewedNativeChanges':reviewed,'productSourceChanged':False,'scope':desktop['scope'],
        'preservedPreparationFailure':'Initial recovered-test comparison omitted the registration snapshot CRLF-to-LF normalization. Preparation stopped before copying/launching; fixed by checking stored snapshot bytes and explicitly normalized original hash.',
        'required':'Existing five actual-window recovery events, source preservation, normal exit, PID/birth retirement, and every observed game-runtime executable located in this isolated current candidate. No changed original assertions.',
        'originalCases':['P91-01-C1','P91-01-C2','P92-01-C4'],'qualification':'NOT_RUN','formalAdmission':False}
write(out/'prepared.json',record)
print(json.dumps(dict(prepared=str(out/'prepared.json'),actor=record['actor'],profile=record['profile'])),flush=True)
