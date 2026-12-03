"""Observe the actual deadline-origin clock read in a private Studio build."""
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CONTRACT = ROOT / 'docs/testing/R16-STUDIO-AUDIO-DEADLINE-ORIGIN-v1.json'
DEVICE = ROOT / 'studio/electron/renderer/native-audio-web-device-v2.ts'
OUTPUT = ROOT / 'studio/electron/renderer/native-audio-output-v2.ts'


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))


def write(path, value):
    Path(path).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


def relocate(text, origin):
    def replace(match):
        value = match[3]
        return match[0] if not value.startswith('.') else match[1] + match[2] + (origin.parent / value).resolve().as_uri() + match[2]
    return re.sub(r"(from\s*)(['\"])([^'\"]+)\2", replace, text)


LEDGER = '''
const __r16DeadlineOrigins = { events: [], bytes: 0, overflow: false, errors: [], owners: new WeakMap(), ownerCount: 0 };
function __r16ObserveDeadlineOrigin(context, cohort, origin, deadline) {
  try {
    if (!__r16DeadlineOrigins.owners.has(context)) __r16DeadlineOrigins.owners.set(context, ++__r16DeadlineOrigins.ownerCount);
    const row = { index: __r16DeadlineOrigins.events.length, owner: __r16DeadlineOrigins.owners.get(context),
      cohort: globalThis.__r16AudioSourceWork.cohortToken(cohort), origin, deadline };
    const bytes = new TextEncoder().encode(JSON.stringify(row)).byteLength;
    if (__r16DeadlineOrigins.events.length >= 32 || __r16DeadlineOrigins.bytes + bytes > 65536) __r16DeadlineOrigins.overflow = true;
    else { __r16DeadlineOrigins.events.push(row); __r16DeadlineOrigins.bytes += bytes; }
  } catch(error) { if (__r16DeadlineOrigins.errors.length < 8) __r16DeadlineOrigins.errors.push(String(error)); }
}
globalThis.__r16AudioDeadlineOrigins = { inspect: () => ({ events: __r16DeadlineOrigins.events.slice(), bytes: __r16DeadlineOrigins.bytes,
  overflow: __r16DeadlineOrigins.overflow, errors: __r16DeadlineOrigins.errors.slice(), ownerCount: __r16DeadlineOrigins.ownerCount,
  limits: { events: 32, bytes: 65536 } }) };
'''


def main():
    contract = read(CONTRACT)
    assert contract['status'] == 'FROZEN_BEFORE_ORIGIN_OBSERVER_IMPLEMENTATION'
    for p, expected in contract['sources'].items():
        assert sha(p) == expected, p
    parent = ROOT / 'scripts/engine/prepare-r16-current-studio-audio-work.py'
    prepared = json.loads(subprocess.check_output([sys.executable, '-X', 'utf8', str(parent)], cwd=ROOT, text=True, encoding='utf8').strip().splitlines()[-1])
    out = Path(prepared['prepared'])
    device = DEVICE.read_text(encoding='utf8')
    patches = [
        ('          let when = 0;', '          let when = 0;\n          let __r16ActualOrigin: number | undefined;'),
        ('              cohortWhen = context.currentTime + 0.02;', '              const __r16Origin = context.currentTime;\n              cohortWhen = __r16Origin + 0.02;\n              __r16ActualOrigin = __r16Origin;'),
        ('            source.start(when, seconds);', '            source.start(when, seconds);\n            if (__r16ActualOrigin !== undefined)\n              __r16ObserveDeadlineOrigin(context, cohort, __r16ActualOrigin, when);'),
    ]
    measured = device
    for before, after in patches:
        assert measured.count(before) == 1
        measured = measured.replace(before, after)
    recovered = measured
    for before, after in reversed(patches):
        assert recovered.count(after) == 1
        recovered = recovered.replace(after, before)
    assert recovered == device
    assert measured.count('context.currentTime') == device.count('context.currentTime')
    (out / 'web-device-original-node.ts').write_text(relocate(device, DEVICE), encoding='utf8')
    (out / 'web-device-node.ts').write_text(relocate(measured + LEDGER, DEVICE), encoding='utf8')
    (out / 'origin-observer.mjs').write_text(LEDGER, encoding='utf8')
    for group in prepared['groups']:
        target = Path(group['root'])
        prior_path = target / 'method.json'
        prior = read(prior_path)
        write(target / 'pre-origin-method.json', prior)
        observer_path = target / 'observer.mjs'
        observer = observer_path.read_text(encoding='utf8') + '\nglobalThis.__r16AudioSourceWork.cohortToken = __r16CohortToken;\n'
        observer_path.write_text(observer, encoding='utf8')
        source = OUTPUT.read_text(encoding='utf8')
        instrumented = source
        for patch in prior['patches']:
            assert instrumented.count(patch['original']) == 1
            instrumented = instrumented.replace(patch['original'], patch['replacement'])
        instrumented += '\n' + observer
        (target / 'audio-output-measured.ts').write_text(instrumented, encoding='utf8')
        (target / 'audio-output-node.ts').write_text(relocate(instrumented, OUTPUT), encoding='utf8')
        probe_path = target / 'probe.mjs'
        probe = probe_path.read_text(encoding='utf8')
        before = "    report.sourceWork = await js('globalThis.__r16AudioSourceWork.inspect()');"
        after = before + "\n    report.deadlineOrigins = await js('globalThis.__r16AudioDeadlineOrigins.inspect()');\n    assert(!report.deadlineOrigins.overflow && report.deadlineOrigins.errors.length===0);"
        assert probe.count(before) == 1
        probe_path.write_text(probe.replace(before, after), encoding='utf8')
        builder = (ROOT / 'scripts/build-electron.mjs').read_text(encoding='utf8')
        for helper in ['mikktspace-bundle-plugin.mjs', 'copy-installed-authoring-fixtures.mjs']:
            before_import = "'./" + helper + "'"
            assert builder.count(before_import) == 1
            builder = builder.replace(before_import, json.dumps((ROOT / 'scripts' / helper).as_uri()))
        sources = {OUTPUT.as_posix(): source, DEVICE.as_posix(): device}
        transforms = {OUTPUT.as_posix(): instrumented, DEVICE.as_posix(): measured + LEDGER}
        plugin = "{name:'r16-current-audio-origin',enforce:'pre',transform(code,id){const p=id.replaceAll(" + json.dumps('\\') + ",'/').split('?')[0];const source=" + json.dumps(sources) + ",next=" + json.dumps(transforms) + ";if(!next[p])return;if(code.replaceAll(" + json.dumps('\r\n') + "," + json.dumps('\n') + ")!==source[p])throw Error('OBSERVED_SOURCE_CHANGED');return{code:next[p],map:null};}}"
        anchor = 'plugins: [mikktspaceBundlePlugin(), ...(options.plugins ?? [])],'
        assert builder.count(anchor) == 1
        (target / 'build-measured.mjs').write_text(builder.replace(anchor, 'plugins: [' + plugin + ', mikktspaceBundlePlugin(), ...(options.plugins ?? [])],'), encoding='utf8')
        prior.update(identity='r16-current-studio-audio-origin-' + group['name'] + '/1', originalProbeByteIdentical=False,
                     probeChange=dict(before=before, after=after), deviceSource=str(DEVICE), deviceSourceSha256=sha(DEVICE),
                     devicePatches=[dict(original=a, replacement=b) for a, b in patches], originalClockReadCountPreserved=True,
                     originObserver=str(out / 'origin-observer.mjs'), actualOriginObserved=True)
        for p in [CONTRACT, Path(__file__).resolve(), DEVICE, out / 'origin-observer.mjs', out / 'web-device-node.ts', out / 'web-device-original-node.ts']:
            prior['hashes'][str(p)] = sha(p)
        prior['observerSha256'] = sha(observer_path)
        prior['generatedHashes'] = {str(p):sha(p) for p in target.iterdir() if p.is_file() and p.name != 'method.json'}
        write(prior_path, prior)
    pair = read(out / 'contract.json')
    write(out / 'pre-origin-contract.json', pair)
    pair.update(identity='r16-current-studio-audio-origin/1', originContract=str(CONTRACT), originContractSha256=sha(CONTRACT),
                earlierCapture='Retained measurement failure; this changed-origin observer is a new method, not an unchanged rerun.',
                currentProductBehavior='Original output observation plus bounded actual deadline-origin recording; no scheduling change.')
    write(out / 'contract.json', pair)
    write(out / 'origin-method.json', dict(identity='r16-studio-audio-deadline-origin-controls/1', source=str(DEVICE), sourceSha256=sha(DEVICE),
        devicePatches=[dict(original=a, replacement=b) for a, b in patches], originalClockReadCountPreserved=True,
        productSources={str(DEVICE):sha(DEVICE)}, candidateSources={str(p):sha(p) for p in [out / 'web-device-node.ts', out / 'web-device-original-node.ts', out / 'origin-observer.mjs', CONTRACT, Path(__file__).resolve()]},
        qualification='NOT_RUN', formalAdmission=False, rootProductChanged=False))
    print(json.dumps(prepared))


if __name__ == '__main__':
    main()
