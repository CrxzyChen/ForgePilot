"""Collect one independent active/idle pair; never infer a calibrated PASS."""
import argparse
import hashlib
import importlib.util
import json
import math
from pathlib import Path
import subprocess
import sys
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
CONTRACT = ROOT / 'docs/testing/R16-MEMORY-TREND-CALIBRATION.json'
LIFECYCLE = ROOT / 'scripts/engine/run-r16-memory-timeline-lifecycle.py'
IDLE = ROOT / 'scripts/engine/r16-memory-trend-idle-loop.js'
spec = importlib.util.spec_from_file_location('lifecycle', LIFECYCLE)
life = importlib.util.module_from_spec(spec)
spec.loader.exec_module(life)


def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def write(path, value):
    Path(path).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


def prepare(arm, mode, kind, schedule=None):
    generated = life.prepare(arm, mode)
    manifest = arm / 'method.json'
    method = read(manifest)
    source = generated.read_text(encoding='utf8')
    changes = []

    def replace(old, new):
        nonlocal source
        assert source.count(old) == 1, (old[:120], source.count(old))
        source = source.replace(old, new)
        changes.append({'original': old, 'replacement': new, 'occurrences': 1})

    extra = [Path(__file__).resolve(), CONTRACT, IDLE]
    if schedule:
        extra.append(schedule)
    replace('const inputs = [', 'const inputs = [\n' + ''.join('  ' + json.dumps(str(p)) + ',\n' for p in extra))
    replace('"memory-timeline-lifecycle-repetition-"', '"memory-trend-calibration-' + kind + '-repetition-"')
    replace('"MEMORY_TIMELINE_LIFECYCLE_COLLECTION_NOT_QUALIFICATION"', '"MEMORY_TREND_CALIBRATION_' + kind.upper() + '_NOT_QUALIFICATION"')
    if kind == 'active':
        replace('image=await screenshot(', 'const captureStarted=performance.now();image=await screenshot(')
        replace('captures.push({attempt,completedAt:', 'captures.push({attempt,captureStarted,completedAt:')
        replace('frames.push({frame,captures,dpi:', 'frames.push({frame,captures,captureClip:{x:Math.round(rect.x*z),y:Math.round(rect.y*z),width:Math.round(rect.width*z),height:Math.round(rect.height*z)},contentBounds:win.getContentBounds(),dpi:')
        replace(" const beforeCloseTree=await tree('before-close-'+cycle)", " const beforeCloseAt=performance.now();const beforeCloseTree=await tree('before-close-'+cycle)")
        replace('const sample={beforeCloseMain,', 'const sample={openedAt,beforeCloseAt,closedAt,beforeCloseMain,')
    else:
        assert kind == 'idle' and schedule is not None
        replace("import {writeFileSync,existsSync} from 'node:fs'", "import {writeFileSync,existsSync,readFileSync} from 'node:fs'")
        start = source.index('for(let cycle=0;cycle<39;cycle++){')
        stop = source.index("write('timeline-workload-end'", start)
        loop = IDLE.read_text(encoding='utf8').replace('SCHEDULE_PATH_LITERAL', json.dumps(schedule.as_posix()))
        loop = loop.replace('MAXIMUM_LATENESS_LITERAL', str(read(CONTRACT)['scheduling']['maximumStartLatenessMs']))
        replace(source[start:stop], loop + '\n')
        replace('same-real-Workbench-parent-9warmup30measured-cycles120-committed-ticks120-composed-captures-live-DPI-transition-and-retirement',
                'same-real-Workbench-parent-39-idle-calibration-rounds-with-frozen-capture-schedule')
        replace('warmClosed});', 'warmClosed,calibrationArm:"idle",gameWorkload:false});')
        start = source.index("scope:'Mixed UI200/audio32 actual complete Workbench lifecycle.")
        stop = source.index("Source and explicit scene replacement remain separate.'", start) + len("Source and explicit scene replacement remain separate.'")
        replace(source[start:stop], "scope:'Independent idle shell control only. Same build, logical dimensions, capture rectangles/attempts, DPI sequence and fixed minimum phase deadlines from active calibration. No game, UI or audio workload acceptance. No memory qualification.'")
        start = source.index('    {\n      id: "amended-memory-resource-checks-and-report-not-qualification",')
        stop = source.index('\n  ],\n  [...new Set(inputs)]', start)
        replace(source[start:stop], '''    {
      id: "idle-shell-fixed-schedule-availability-not-game-acceptance",
      run() {
        const cycles = JSON.parse(readFileSync(join(out,"cycles.json"),"utf8"));
        assert.equal(cycles.length,39);
        for(const c of cycles){
          assert.equal(c.calibrationArm,"idle"); assert.equal(c.frames.length,120);
          assert.equal(c.gameWorkload,false); assert.equal(c.audioClosed.liveCursors,0);
          assert.equal(c.afterCloseTree.status,"MEASURED");
          assert(c.maximumStartLatenessMs<=250);
        }
        return {cycles:39,frames:4680,qualification:"NOT_RUN",scope:"Idle control only"};
      },
    },''')
    replace('await runEngineGate(', '''if(process.env.R16_MEMORY_CALIBRATION_PREPARE_ONLY==='1') {
  const syntax=await processRun(process.execPath,['--check',entry],process.env,'probe-syntax',30000);
  assert.equal(syntax.exit,0,syntax.stderr);
  console.log(JSON.stringify({preparedProbe:entry,syntax:"PASS",windowsLaunched:0}));
  process.exit(0);
}
await runEngineGate(''')
    generated.write_text(source, encoding='utf8')
    method['generatedSha256'] = sha(generated)
    method.update(calibrationIdentity=read(CONTRACT)['identity'], calibrationArm=kind,
                  calibrationPatches=changes, qualification='NOT_RUN')
    method['hashes'].update({str(p): sha(p) for p in extra})
    write(manifest, method)
    return generated


def schedule_from(cycles):
    assert len(cycles) == 39
    rows = []
    dpis = (1, 1.5, 2)
    for index, c in enumerate(cycles):
        assert c['cycle'] == index and c['completedFrames'] == len(c['frames']) == 120
        assert (c['dpi'], c['liveTransitionDpi']) == (dpis[index % 3], dpis[(index + 1) % 3])
        opened = c['openedAt']
        row = {'cycle': index, 'dpi': c['dpi'], 'liveTransitionDpi': c['liveTransitionDpi'],
               'beforeCloseOffsetMs': c['beforeCloseAt'] - opened, 'closedOffsetMs': c['closedAt'] - opened,
               'frames': []}
        assert all(isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)
                   for v in [opened, row['beforeCloseOffsetMs'], row['closedOffsetMs']])
        assert 0 < row['beforeCloseOffsetMs'] < row['closedOffsetMs']
        previous = -1
        for i, f in enumerate(c['frames']):
            assert f['frame'] == i and 0 < len(f['captures']) <= 20
            assert f['dpi'] == (c['dpi'] if i < 60 else c['liveTransitionDpi'])
            clip, bounds = f['captureClip'], f['contentBounds']
            assert all(type(clip[k]) is int and clip[k] >= 0 for k in ['x', 'y', 'width', 'height'])
            assert (clip['width'], clip['height']) == (round(200 * f['dpi']), round(24 * f['dpi']))
            assert (bounds['width'], bounds['height']) == (round(2000 * f['dpi']), round(1600 * f['dpi']))
            assert clip['x'] + clip['width'] <= bounds['width'] and clip['y'] + clip['height'] <= bounds['height']
            attempts = [{'attempt': a['attempt'], 'startOffsetMs': a['captureStarted'] - opened}
                        for a in f['captures']]
            assert [a['attempt'] for a in attempts] == list(range(len(attempts)))
            for a in attempts:
                assert math.isfinite(a['startOffsetMs']) and previous < a['startOffsetMs'] < row['beforeCloseOffsetMs']
                previous = a['startOffsetMs']
            row['frames'].append({'frame': i, 'dpi': f['dpi'], 'clip': f['captureClip'],
                                  'contentBounds': f['contentBounds'], 'attempts': attempts})
        rows.append(row)
    return rows


def environment(path):
    command = r"""$ErrorActionPreference='Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$os=Get-CimInstance Win32_OperatingSystem | Select-Object Caption,Version,BuildNumber,OSArchitecture
$cpu=@(Get-CimInstance Win32_Processor | Select-Object Name,NumberOfCores,NumberOfLogicalProcessors)
$gpu=@(Get-CimInstance Win32_VideoController | Select-Object Name,DriverVersion,DriverDate,PNPDeviceID)
$power=(& powercfg /getactivescheme | Out-String).Trim()
if($LASTEXITCODE -ne 0){throw 'POWERCFG_FAILED'}
[ordered]@{os=$os;cpu=$cpu;gpu=$gpu;power=$power} | ConvertTo-Json -Depth 8 -Compress
"""
    process = subprocess.run(['pwsh', '-NoProfile', '-NonInteractive', '-Command', command], cwd=ROOT,
                             capture_output=True, encoding='utf8', creationflags=subprocess.CREATE_NO_WINDOW,
                             timeout=30)
    assert process.returncode == 0, process.stderr
    value = json.loads(process.stdout)
    assert value['cpu'] and value['gpu'] and value['power'] and value['os']['BuildNumber']
    write(path, value)
    return value


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pair', type=int, choices=(1, 2, 3))
    parser.add_argument('--prepare-only', action='store_true')
    args = parser.parse_args()
    contract = read(CONTRACT)
    args.repetition = args.pair
    args.delivery = ROOT / contract['inputs']['delivery']
    args.build = ROOT / contract['inputs']['build']
    base = ROOT / 'artifacts/engine-functional/r16-memory-trend-calibration'
    base.mkdir(parents=True, exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='pair-' + str(args.pair) + '-', dir=base))
    inputs = [Path(__file__).resolve(), CONTRACT, IDLE, *life.inputs()]
    hashes = {str(p): sha(p) for p in inputs}
    for receipt in [args.delivery, args.build]:
        data = read(receipt)
        assert data['status'] == 'PASS' and not data['changedInputs']
        for p, expected in (data['hashes'] | data['artifactHashes']).items():
            assert sha(ROOT / p) == expected, p
        hashes[str(receipt)] = sha(receipt)
    print(json.dumps({'output': str(out), 'pair': args.pair, 'preparedOnly': args.prepare_only}), flush=True)
    arms, failure, artifacts = [], None, []
    try:
        schedule_path = None
        for kind in ['active', 'idle']:
            target = out / kind
            target.mkdir()
            runner = life.controller(target)
            runner.__globals__['prepare'] = lambda arm, mode, kind=kind: prepare(arm, mode, kind, schedule_path)
            if args.prepare_only:
                if kind == 'idle':
                    schedule_path = out / 'schedule.json'
                    write(schedule_path, [])
                arm = target / 'on'; arm.mkdir()
                generated = runner.__globals__['prepare'](arm, 'on')
                result = subprocess.run(['node', '--check', str(generated)], cwd=ROOT, capture_output=True,
                                        encoding='utf8', creationflags=subprocess.CREATE_NO_WINDOW)
                assert result.returncode == 0, result.stderr
                import os
                result = subprocess.run(['node', str(generated), str(args.pair), str(args.delivery), str(args.build)],
                                        cwd=ROOT, capture_output=True, encoding='utf8',
                                        env={**os.environ, 'R16_MEMORY_CALIBRATION_PREPARE_ONLY': '1'},
                                        creationflags=subprocess.CREATE_NO_WINDOW, timeout=60)
                write(target / 'preparation.json', {'exitCode': result.returncode,
                                                   'stdout': result.stdout, 'stderr': result.stderr})
                assert result.returncode == 0, result.stderr
                continue
            before = environment(target / 'environment-before.json')
            arm = runner(target, 'on', args)
            after = environment(target / 'environment-after.json')
            assert before == after, 'Hardware/driver/power identity changed'
            raw = Path(arm['raw'])
            timeline = read(arm['timeline'])
            assert timeline['status'] == 'PASS' and timeline['coverage'] == 'COMPLETE_SAMPLED_WINDOW'
            assert not any(timeline[k] for k in ['unavailableSamples','skippedSlots','lateSamples','overlongSamples','identityFailures','changedInputs'])
            assert timeline['sampledTreeRssPeak']['bytes'] <= 1536 * 1048576
            row = {'arm': kind, **arm, 'environmentBefore': str(target / 'environment-before.json'),
                   'environmentAfter': str(target / 'environment-after.json')}
            # Store the arm before analysing it, so failures never erase a completed acquisition.
            arms.append(row)
            artifacts.extend([target/'environment-before.json',target/'environment-after.json',Path(arm['gate']),
                              Path(arm['timeline']),target/'on/method.json',target/'on/collector.ts',raw/'cycles.json'])
            if kind == 'active':
                assert life.assess(arm)['status'] == 'REVIEW_REQUIRED'
                schedule_path = out / 'schedule.json'
                write(schedule_path, schedule_from(read(raw / 'cycles.json')))
                artifacts.append(schedule_path)
            else:
                assert (arms[0]['rootPid'],arms[0]['rootBirth']) != (arm['rootPid'],arm['rootBirth'])
                assert read(arms[0]['environmentBefore']) == before
            write(out / 'progress.json', {'arms': arms, 'qualification': 'NOT_RUN'})
    except Exception:
        failure = traceback.format_exc()
    changed = [p for p,h in hashes.items() if sha(p) != h]
    result = {'identity': contract['identity'], 'pair': args.pair,
              'status': 'FAIL' if failure or changed else 'PREPARED_NOT_COLLECTED' if args.prepare_only else 'COLLECTED_PENDING_CALIBRATION',
              'failure': failure, 'arms': arms, 'changedInputs': changed, 'hashes': hashes,
              'artifactHashes': {str(p): sha(p) for p in artifacts}, 'qualification': 'NOT_RUN',
              'limits': contract['limits']}
    write(out / 'result.json', result)
    print(json.dumps({'output': str(out), 'status': result['status'], 'failure': failure}), flush=True)
    return int(result['status'] == 'FAIL')


if __name__ == '__main__':
    raise SystemExit(main())
