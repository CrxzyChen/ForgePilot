"""Build an isolated two-role observer; no audio stream opens during preparation."""
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
CONTRACT = ROOT / 'docs/testing/R16-TWO-ENDPOINT-PACKET-OBSERVER.json'


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(path, value):
    Path(path).write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n',encoding='utf8')


def main():
    contract = json.loads(CONTRACT.read_text(encoding='utf8'))
    receipt_path = ROOT / contract['oldReceipt']
    old = json.loads(receipt_path.read_text(encoding='utf8'))
    assert old['status'] == 'PASS' and not old['changedInputs'] and not old['skips']
    hashes = {str(p):sha(p) for p in [CONTRACT,receipt_path,Path(__file__).resolve(),ROOT/contract['oldSource']]}
    for field in ['hashes','artifactHashes']:
        for item, expected in old.get(field,{}).items():
            assert sha(ROOT/item) == expected,item
            hashes[str((ROOT/item).resolve())] = expected
    old_root = Path(old['cases'][0]['details']['root'])
    installed = json.loads((old_root/'source-provenance.json').read_text(encoding='utf8'))['installed']
    for p,h in installed.items():
        assert sha(p) == h
        hashes[p] = h
    old_binary = old_root/'target/debug/r16-wasapi-packet-observer.exe'
    old_binary_hash = sha(old_binary)
    base = ROOT/'artifacts/engine-functional/r16-two-endpoint-packet-observer'
    base.mkdir(parents=True,exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='prepared-',dir=base))
    shutil.copytree(old_root/'cpal',out/'cpal')
    for p in (out/'cpal').rglob('*'):
        if p.is_file():
            origin = old_root/'cpal'/p.relative_to(out/'cpal')
            assert sha(p) == sha(origin)
            hashes[str(origin)] = sha(origin)
    device_path = out/'cpal/src/host/wasapi/device.rs'
    device_original = device_path.read_text(encoding='utf8')
    accessor = '''impl Device {
    /// R16 measurement copy only; never exposed through a game protocol.
    pub fn r16_endpoint_identity(&self) -> Result<String, String> {
        unsafe {
            let pointer = self.device.GetId().map_err(|error| error.to_string())?;
            let value = pointer.to_string().map_err(|error| error.to_string());
            windows::Win32::System::Com::CoTaskMemFree(Some(pointer.0.cast()));
            value
        }
    }
'''
    assert device_original.count('impl Device {') == 1
    device_path.write_text(device_original.replace('impl Device {',accessor),encoding='utf8')
    observer = (ROOT/contract['oldSource']).read_text(encoding='utf8')
    patches = []
    def patch(before,after):
        nonlocal observer
        assert observer.count(before) == 1,before
        observer = observer.replace(before,after)
        patches.append(dict(original=before,replacement=after))
    patch('fn main() -> Result<(), Box<dyn std::error::Error>> {','''fn same(a: &cpal::Device, b: &cpal::Device) -> bool {
    let (cpal::platform::DeviceInner::Wasapi(a), cpal::platform::DeviceInner::Wasapi(b)) = (a.as_inner(), b.as_inner());
    a == b
}
fn identity(device: &cpal::Device) -> Result<String, Box<dyn std::error::Error>> {
    use std::hash::{Hash, Hasher};
    let cpal::platform::DeviceInner::Wasapi(inner) = device.as_inner();
    let value = inner.r16_endpoint_identity()?;
    let mut hash = std::collections::hash_map::DefaultHasher::new();
    value.hash(&mut hash);
    Ok(format!("observer-endpoint:{:016x}", hash.finish()))
}
fn main() -> Result<(), Box<dyn std::error::Error>> {''')
    before='''    let host = cpal::default_host();
    if host.output_devices()?.count() != 1 {
        return Err("SINGLE_ENDPOINT_REQUIRED".into());
    }
    let device = host
        .default_output_device()
        .ok_or("DEFAULT_ENDPOINT_REQUIRED")?;'''
    after='''    let role = std::env::args().nth(2).ok_or("OBSERVER_ROLE_REQUIRED")?;
    if role != "default" && role != "other" { return Err("OBSERVER_ROLE_INVALID".into()); }
    let host = cpal::default_host();
    let default = host.default_output_device().ok_or("DEFAULT_ENDPOINT_REQUIRED")?;
    let mut devices: Vec<cpal::Device> = vec![];
    for device in host.output_devices()? {
        if devices.iter().any(|old| same(old, &device)) { continue; }
        if devices.len() >= 64 { return Err("ENDPOINT_INVENTORY_CAPACITY".into()); }
        devices.push(device);
    }
    let inventory: Vec<Value> = devices.iter().map(|d| -> Result<Value, Box<dyn std::error::Error>> {
        Ok(json!({"id":identity(d)?,"label":d.name()?,"isDefault":same(d,&default)}))
    }).collect::<Result<_,_>>()?;
    let ids: std::collections::HashSet<_> = inventory.iter().map(|d| d["id"].as_str().unwrap()).collect();
    if ids.len() != inventory.len() { return Err("ENDPOINT_IDENTITY_COLLISION".into()); }
    let default_count = inventory.iter().filter(|d| d["isDefault"] == true).count();
    let endpoint_count = inventory.len();
    if std::env::args().any(|a| a == "--inventory-only") {
        reply(json!({"status":"INVENTORY_ONLY_NOT_ACCEPTED","endpointCount":endpoint_count,"inventory":inventory,
            "fixtureReady":endpoint_count==2&&default_count==1,"role":role,"streamsCreated":0,"physicalJourney":"NOT_RUN"}));
        return Ok(());
    }
    if endpoint_count != 2 || default_count != 1 { return Err("TWO_ENDPOINT_FIXTURE_REQUIRED".into()); }
    let device = devices.into_iter().find(|d| same(d,&default) == (role=="default")).ok_or("ENDPOINT_ROLE_UNAVAILABLE")?;
    let selected_identity = identity(&device)?;'''
    patch(before,after)
    patch('"endpointCount":1,"sampleRate":rate','"endpointCount":endpoint_count,"endpointIdentity":selected_identity,"role":role,"inventory":inventory,"sampleRate":rate')
    restored = observer
    for p in reversed(patches):
        assert restored.count(p['replacement']) == 1
        restored = restored.replace(p['replacement'],p['original'])
    assert restored == (ROOT/contract['oldSource']).read_text(encoding='utf8')
    (out/'src').mkdir()
    (out/'src/main.rs').write_text(observer,encoding='utf8')
    (out/'Cargo.toml').write_text('[package]\nname="r16-two-endpoint-packet-observer"\nversion="0.0.0"\nedition="2024"\n[workspace]\nexclude=["cpal"]\n[dependencies]\ncpal={path="cpal"}\nserde_json="1.0"\n',encoding='utf8')
    shutil.copyfile(old_root/'Cargo.lock',out/'Cargo.lock')
    method = dict(identity=contract['identity'],status='FROZEN_BEFORE_BUILD',hashes=hashes,
        contract=str(CONTRACT),oldSource=contract['oldSource'],patches=patches,accessor=dict(original='impl Device {',replacement=accessor),
        oldBinary=str(old_binary),oldBinarySha256=old_binary_hash,
        generatedHashes={str(p):sha(p) for p in [out/'src/main.rs',device_path,out/'Cargo.toml']},
        actualTwoDeviceMeasurement='NOT_RUN',ordinaryPlayerCollector='NOT_IMPLEMENTED',qualification='NOT_RUN')
    write(out/'method.json',method)
    command=['cargo','build','--offline','--manifest-path',str(out/'Cargo.toml')]
    print(json.dumps(dict(phase='isolated-observer-build',out=str(out))),flush=True)
    with (out/'build.stdout.txt').open('w',encoding='utf8') as stdout,(out/'build.stderr.txt').open('w',encoding='utf8') as stderr:
        run=subprocess.run(command,cwd=ROOT,stdout=stdout,stderr=stderr,creationflags=subprocess.CREATE_NO_WINDOW)
    write(out/'build.json',dict(command=command,exit=run.returncode))
    binary = out/'target/debug/r16-two-endpoint-packet-observer.exe'
    assert all(sha(p)==h for p,h in hashes.items()) and sha(old_binary)==old_binary_hash
    result=dict(identity=contract['identity'],status='PASS' if run.returncode==0 and binary.is_file() else 'FAIL',
        scope='ISOLATED_BUILD_ONLY_NOT_TWO_DEVICE_ACCEPTANCE',method=str(out/'method.json'),binary=str(binary),
        hashes=hashes,artifactHashes={str(p):sha(p) for p in [out/'method.json',out/'Cargo.toml',out/'Cargo.lock',out/'src/main.rs',device_path,out/'build.json',out/'build.stdout.txt',out/'build.stderr.txt']},
        failures=[] if run.returncode==0 else ['isolated-observer-build'],skips=[],changedInputs=[],
        actualTwoDeviceMeasurement='NOT_RUN',ordinaryPlayerCollector='NOT_IMPLEMENTED',qualification='NOT_RUN')
    if binary.is_file():result['artifactHashes'][str(binary)]=sha(binary)
    write(out/'result.json',result)
    print(json.dumps(dict(status=result['status'],path=str(out/'result.json'),binary=str(binary))),flush=True)
    if result['status'] != 'PASS':raise SystemExit(1)


if __name__ == '__main__':
    main()
