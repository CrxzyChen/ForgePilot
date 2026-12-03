"""Collect fixed 9+30 Workbench cycles under the owner-approved memory amendment.

The original frozen runner stays byte-identical. Exact, recorded substitutions
reuse its real workload and retirement assertions in an isolated generated runner.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
ORIGINAL = ROOT / 'scripts/engine/check-r16-ui-audio-workbench-lifecycle.ts'
CONTRACT = ROOT / 'docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json'
EVALUATOR = ROOT / 'scripts/engine/evaluate-r16-memory-lifecycle.py'
IDENTITY = 'r16-memory-acceptance-amendment/1'


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def specialize(source, manifest, generated):
    patches = []
    def replace(old, new, count=1):
        nonlocal source
        actual = source.count(old)
        if actual != count:
            raise ValueError(f'Original runner changed: expected {count}, found {actual}: {old[:100]}')
        source = source.replace(old, new)
        patches.append({'original': old, 'replacement': new, 'occurrences': count})

    replace('cycle<30', 'cycle<39')
    replace('total:30', 'total:39')
    replace('assert.equal(records.cycles, 30);', 'assert.equal(records.cycles, 39);')
    replace('assert.equal(records.observations, 61);', 'assert.equal(records.observations, 79);')
    replace('assert.equal(result.cycles, 30);', 'assert.equal(result.cycles, 39);')
    replace('          cycles: 30,', '          cycles: 39, warmupCycles: 9, measuredCycles: 30,')
    replace('same-real-Workbench-parent-30-cycles120-', 'same-real-Workbench-parent-9warmup30measured-cycles120-')
    replace('Every120 distinct composed captures and first-warm32MiB budget retained.',
            'Every120 distinct composed captures retained; nine fixed warmup plus thirty measured cycles. '
            'Owner amendment r16-memory-acceptance-amendment/1 reports32MiB as alert only. '
            'Trend calibration and whole-run peak qualification remain NOT_RUN.')
    replace('"ui-audio-workbench-lifecycle-repetition-" + repetition',
            '"memory-amendment-workbench-repetition-" + repetition')
    replace('"ACTUAL_PRODUCT_WORKBENCH_UI200_AUDIO32_LIFECYCLE_NOT_FULL_QUALIFICATION"',
            '"MEMORY_AMENDMENT_COLLECTION_NOT_QUALIFICATION"')
    # Prefix both mkdir and mkdtemp paths; the old artifact directory is untouched.
    replace('r16-ui-audio-workbench-lifecycle/', 'r16-memory-amendment-workbench/')
    replace('"artifacts/engine-functional/r16-ui-audio-workbench-lifecycle"',
            '"artifacts/engine-functional/r16-memory-amendment-workbench"')
    replace('"process", 600000);', '"process", 1200000);')
    replace('const inputs = [', 'const inputs = [\n' + ''.join(
        '  ' + json.dumps(str(p)) + ',\n' for p in [Path(__file__).resolve(), CONTRACT, EVALUATOR, manifest, generated]))
    # A new adapter must require every reused source to match current bytes.
    # The old runner's snapshot exception applies only when that same runner was
    # edited; requiring its optional snapshot file here would reject valid reuse.
    reuse_start = source.index('          const snapshots = JSON.parse(')
    reuse_end = source.index('          const priorRoot = join(', reuse_start)
    replace(source[reuse_start:reuse_end], '''          for (const [path, hash] of Object.entries(prior.hashes))
            assert.equal(hashFile(path), hash, path);
''')
    start = source.index('    {\n      id: "all30-post-close-process-tree-growth-and-close-budgets",')
    end = source.index('\n  ],\n  [...new Set(inputs)]', start)
    old = source[start:end]
    new = '''    {
      id: "amended-memory-resource-checks-and-report-not-qualification",
      async run() {
        const path = join(out, "memory-assessment.json");
        const assessed = await processRun(PYTHON, ["-X", "utf8", EVALUATOR,
          join(out, "cycles.json"), "--manifest", MANIFEST, "--output", path],
          process.env, "memory-assessment-process", 30000);
        if (existsSync(path)) files.push(path);
        assert.equal(assessed.exit, 0, assessed.stdout + assessed.stderr);
        const report = JSON.parse(readFileSync(path, "utf8"));
        assert.equal(report.observedResourceAndWorkChecks, "PASS");
        assert.equal(report.qualification, "NOT_RUN");
        return { assessment: path, collection: "PASS", memoryStatus: report.status,
          warmupCycles: 9, measuredCycles: 30, qualification: "NOT_RUN" };
      },
    },'''.replace('PYTHON', json.dumps(sys.executable)).replace('EVALUATOR', json.dumps(str(EVALUATOR))).replace(
        'MANIFEST', json.dumps(str(manifest)))
    replace(old, new)
    # Generated source lives under artifacts; imports keep their real source identity.
    for match in list(re.finditer(r'''from (["'])(\.[^"']+)\1''', source)):
        old = match.group(0)
        url = (ORIGINAL.parent / match.group(2)).resolve().as_uri()
        replace(old, 'from ' + json.dumps(url))
    return source, patches


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('repetition', type=int, choices=(1, 2, 3))
    parser.add_argument('delivery_receipt', type=Path)
    parser.add_argument('--reuse-build', type=Path)
    parser.add_argument('--prepare-only', action='store_true')
    args = parser.parse_args()
    base = ROOT / 'artifacts/engine-functional/r16-memory-amendment'
    base.mkdir(parents=True, exist_ok=True)
    output = Path(tempfile.mkdtemp(prefix='run-', dir=base))
    generated, manifest = output / 'collector.ts', output / 'method.json'
    contract = json.loads(CONTRACT.read_text(encoding='utf8'))
    if contract['identity'] != IDENTITY or contract['sampling']['warmupCycles'] != 9 or contract['sampling']['measuredCycles'] != 30:
        raise ValueError('Unsupported amendment version')
    source, patches = specialize(ORIGINAL.read_text(encoding='utf8'), manifest, generated)
    generated.write_text(source, encoding='utf8')
    record = {'identity': IDENTITY, 'contractSha256': sha(CONTRACT), 'repetition': args.repetition,
              'warmupCycles': 9, 'measuredCycles': 30, 'qualification': 'NOT_RUN',
              'generatedSha256': sha(generated), 'originalSha256': sha(ORIGINAL),
              'hashes': {str(p): sha(p) for p in [Path(__file__), ORIGINAL, EVALUATOR, CONTRACT]},
              'patches': patches, 'scope': 'collection and diagnostic analysis, no calibrated memory PASS'}
    manifest.write_text(json.dumps(record, indent=2) + '\n', encoding='utf8')
    command = ['node', str(generated), str(args.repetition), str(args.delivery_receipt.resolve())]
    if args.reuse_build:
        command.append(str(args.reuse_build.resolve()))
    print(json.dumps({'output': str(output), 'command': command, 'preparedOnly': args.prepare_only}), flush=True)
    if args.prepare_only:
        return 0
    process = subprocess.Popen(command, cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                               encoding='utf8', errors='replace', creationflags=subprocess.CREATE_NO_WINDOW)
    with (output / 'process.log').open('w', encoding='utf8') as log:
        for line in process.stdout:
            log.write(line)
            log.flush()
            print(line, end='', flush=True)
    code = process.wait()
    changed = [p for p, h in record['hashes'].items() if sha(p) != h]
    (output / 'result.json').write_text(json.dumps({'identity': IDENTITY, 'exitCode': code,
        'status': 'FAIL' if code or changed else 'COLLECTED_REVIEW_REQUIRED', 'changedInputs': changed,
        'manifest': str(manifest), 'manifestSha256': sha(manifest), 'qualification': 'NOT_RUN'}, indent=2) + '\n', encoding='utf8')
    return code or int(bool(changed))


if __name__ == '__main__':
    raise SystemExit(main())
