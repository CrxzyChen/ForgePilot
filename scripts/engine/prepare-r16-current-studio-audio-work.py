"""Prepare current-source Studio audio work observation without changing product behavior."""
import hashlib
import importlib.util
import json
import re
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PRIOR = ROOT / 'artifacts/engine-functional/r16-scheduled-audio-cohort/candidate-qkczvdli'
SOURCE = ROOT / 'studio/electron/renderer/native-audio-output-v2.ts'
HOST = ROOT / 'artifacts/engine-functional/r16-current-public-audio/prepared-4SIzYA/host-build-binding.json'
CURRENT_OUTPUT = ROOT / 'artifacts/engine-functional/r16-current-audio-negatives/prepared-c60plh8p/output.ts'
CURRENT_TARGET = ROOT / 'artifacts/engine-functional/r16-current-workbench-audio-collection/run-LrzLbA/app/target'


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


def main():
    base = ROOT / 'artifacts/engine-functional/r16-current-studio-audio-work'
    base.mkdir(parents=True, exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='prepared-', dir=base))
    source = SOURCE.read_text(encoding='utf8')
    host = read(HOST)
    assert host['status'] == 'PASS_CURRENT_PRIVATE_HOST_BINARIES'
    original_contract = ROOT / 'docs/testing/R16-STUDIO-AUDIO-COHORT-OBSERVER-CONTROL.json'
    groups = []
    for name in ['off', 'on']:
        old = PRIOR / name
        target = out / name
        target.mkdir()
        prior = read(old / 'method.json')
        # Scheduling has already been adopted by product. Apply only the original
        # six observation insertions, never the historical candidate feature edits.
        patches = prior['patches'][3:]
        assert len(patches) == 6
        measured = source
        for patch in patches:
            assert measured.count(patch['original']) == 1, patch['original']
            measured = measured.replace(patch['original'], patch['replacement'])
        recovered = measured
        for patch in reversed(patches):
            assert recovered.count(patch['replacement']) == 1
            recovered = recovered.replace(patch['replacement'], patch['original'])
        assert recovered == source
        observer = (old / 'observer.mjs').read_text(encoding='utf8')
        (target / 'observer.mjs').write_text(observer, encoding='utf8')
        (target / 'audio-output-original.ts').write_bytes(SOURCE.read_bytes())
        instrumented = measured + '\n' + observer
        (target / 'audio-output-measured.ts').write_text(instrumented, encoding='utf8')
        (target / 'audio-output-node.ts').write_text(relocate(instrumented, SOURCE), encoding='utf8')
        # The original probe is copied byte for byte, including the single input
        # attempt, 700 ticks, capture assertions and full error preservation.
        (target / 'probe.mjs').write_bytes((old / 'probe.mjs').read_bytes())
        capture = (old / 'capture.ts').read_text(encoding='utf8')
        edits = []
        def edit(before, after, count=1):
            nonlocal capture
            assert capture.count(before) == count, before
            capture = capture.replace(before, after)
            edits.append(dict(before=before, after=after, count=count))
        edit(str(old).replace('\\', '\\\\'), str(target).replace('\\', '\\\\'), 3)
        edit("const buildRoot = join(\n  dirname(receipts[2].cases[0].details.receipt),\n  'app/dist/electron',\n);",
             'const buildRoot = ' + json.dumps(str(target / 'app/dist/electron')) + ';')
        edit("for (const name of ['target', 'templates', 'schemas', 'third-party', 'assets'])",
             'symlinkSync(' + json.dumps(str(CURRENT_TARGET)) + ", join(appRoot, 'target'), 'junction');\n"
             "process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(out, 'owned-compute-service');\n"
             "for (const name of ['templates', 'schemas', 'third-party', 'assets'])")
        edit('r16-studio-scheduled-audio-' + name, 'r16-current-studio-audio-work-' + name, 2)
        edit("'studio-scheduled-audio-" + name + "-capture'", "'current-studio-audio-work-" + name + "-capture'")
        (target / 'capture.ts').write_text(capture, encoding='utf8')
        original_capture = (old / 'capture.ts').read_text(encoding='utf8')
        begin = "  [\n    {\n      id: 'actual-complete-Workbench"
        end = '  ],\n  [\n    ...new Set(['
        assert original_capture[original_capture.index(begin):original_capture.index(end)] == capture[capture.index(begin):capture.index(end)]
        builder_path = ROOT / 'scripts/build-electron.mjs'
        builder = builder_path.read_text(encoding='utf8')
        for helper in ['mikktspace-bundle-plugin.mjs', 'copy-installed-authoring-fixtures.mjs']:
            before = "'./" + helper + "'"
            assert builder.count(before) == 1
            builder = builder.replace(before, json.dumps((ROOT / 'scripts' / helper).as_uri()))
        plugin = "{name:'r16-current-audio-work',enforce:'pre',transform(code,id){const p=id.replaceAll(" + json.dumps('\\') + ",'/').split('?')[0];if(p!==" + json.dumps(SOURCE.as_posix()) + ")return;if(code.replaceAll(" + json.dumps('\r\n') + "," + json.dumps('\n') + ")!==" + json.dumps(source) + ")throw Error('OBSERVED_SOURCE_CHANGED');return{code:" + json.dumps(instrumented) + ",map:null};}}"
        anchor = 'plugins: [mikktspaceBundlePlugin(), ...(options.plugins ?? [])],'
        assert builder.count(anchor) == 1
        builder = builder.replace(anchor, 'plugins: [' + plugin + ', mikktspaceBundlePlugin(), ...(options.plugins ?? [])],')
        (target / 'build-measured.mjs').write_text(builder, encoding='utf8')
        test = relocate(CURRENT_OUTPUT.read_text(encoding='utf8'), CURRENT_OUTPUT)
        assert test.count(SOURCE.as_uri()) == 1
        test = test.replace(SOURCE.as_uri(), (target / 'audio-output-node.ts').as_uri())
        test = test.replace("'current-audio2-output'", "'current-audio-work-" + name + "-output'")
        boundary = '  ],\n  [\n    ...Object.keys(deps.metafile!.inputs),'
        assert test.count(boundary) == 1
        test = test.replace(boundary, "  ].map(item => ({ ...item, async run() {\n    try { return await item.run(); }\n    finally { raw('observer-' + item.id, globalThis.__r16AudioSourceWork.drain()); }\n  }})),\n  [\n    " + json.dumps(str(target / 'method.json')) + ',\n    ...Object.keys(deps.metafile!.inputs),')
        (target / 'output-original-cases.ts').write_text(test, encoding='utf8')
        inputs = [Path(__file__).resolve(), SOURCE, HOST, CURRENT_OUTPUT, original_contract, old / 'method.json', old / 'observer.mjs', old / 'probe.mjs', old / 'capture.ts', builder_path,
                  ROOT / 'scripts/engine/check-r16-audio-source-work-controls.mjs', ROOT / 'scripts/engine/check-r16-audio-cohort-off-controls.mjs']
        method = dict(identity='r16-current-studio-audio-work-' + name + '/1', status='FROZEN_BEFORE_BUILD_AND_CAPTURE',
                      richEnabled=name == 'on', source=str(SOURCE), sourceSha256=sha(SOURCE), observer=str(target / 'observer.mjs'),
                      observerSha256=sha(target / 'observer.mjs'), patches=patches, capturePatches=edits,
                      originalProbeByteIdentical=True, originalCaptureCaseByteIdentical=True, reversibleObservationOnly=True,
                      buildOutput=str(target / 'app/dist/electron'), qualification='NOT_RUN', formalAdmission=False,
                      hashes={str(p):sha(p) for p in inputs}, generatedHashes={str(p):sha(p) for p in target.iterdir() if p.is_file()})
        write(target / 'method.json', method)
        groups.append(dict(name=name, root=str(target), method=str(target / 'method.json')))
    assert (out / 'off/observer.mjs').read_text(encoding='utf8').replace('const __r16RichEnabled = false;', 'const __r16RichEnabled = true;') == (out / 'on/observer.mjs').read_text(encoding='utf8')
    write(out / 'contract.json', dict(identity='r16-current-studio-audio-work/1', status='FROZEN_BEFORE_EXECUTION',
        originalCase='P85-02-C4', parent=str(original_contract), parentSha256=sha(original_contract), groups=groups,
        method='One off/on pair. Preserve original 700-Tick workload, real PCM, single pending-input attempt and actual source/control observations. No hold, sleep injection, fake success, changed threshold or retry for green.',
        currentProductBehavior='Already-adopted scheduling and retirement; only six reversible observation insertions.',
        qualification='NOT_RUN', formalAdmission=False, actualDistinctDeviceSwitch='DEFERRED_NOT_RUN'))
    print(json.dumps(dict(prepared=str(out), groups=groups)))


if __name__ == '__main__':
    main()
