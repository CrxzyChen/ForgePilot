"""Audit frozen window ink with calibrated pixel-cell and explicit host metrics."""
from fractions import Fraction
import hashlib
import json
import math
from pathlib import Path
import sys
import tempfile
import traceback

from fontTools.ttLib import TTFont
from fontTools.pens.boundsPen import BoundsPen
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-text-pixel-metrology'
CONTRACT = ROOT / 'docs/testing/R16-TEXT-PIXEL-METROLOGY.json'
STUDIO = ROOT / 'artifacts/engine-functional/R16/text-em-metrics-current/run-NZGCJd/result.json'
CLOSURE = ROOT / 'artifacts/engine-functional/r16-text-em-metrics/closure-wb5mgoor/result.json'
PLAYER_BUILD = ROOT / 'artifacts/engine-functional/R16/release-player-build/run-tLtCKl/result.json'


def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))


def write(path, value):
    Path(path).write_text(json.dumps(value, indent=2, ensure_ascii=False) + '\n', encoding='utf8')


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def cell_box(continuous, dpi):
    return [math.floor(continuous[0] * dpi) / dpi,
            math.floor(continuous[1] * dpi) / dpi,
            math.ceil(continuous[2] * dpi) / dpi,
            math.ceil(continuous[3] * dpi) / dpi]


def main(native_path):
    BASE.mkdir(exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='run-', dir=BASE))
    bindings, cases, failure, prior_host_drift = {}, [], None, []

    def bind(path, expected=None):
        path = Path(path)
        if not path.is_absolute():
            path = ROOT / path
        resolved = str(path.resolve())
        actual = sha(path)
        assert expected is None or actual == expected, resolved
        assert resolved not in bindings or bindings[resolved] == actual, resolved
        bindings[resolved] = actual
        return read(path) if path.suffix == '.json' else path

    def current(path):
        data = bind(path)
        for field in ['hashes', 'artifactHashes']:
            for source, digest in data.get(field, {}).items():
                bind(source, digest)
        return data

    def window_gate(path, host):
        if host == 'Studio':
            return current(path)
        data = bind(path)
        # The original PNG is reused only for the unchanged native executable,
        # packed fixture and bundled font. These TS build/Studio-host files are
        # outside native raster placement and must remain explicitly historical.
        external_host_paths = {'studio/compiler/native-ui-font-v2.ts',
            'studio/runtime-host/adapters/native-runtime-client.ts',
            'studio/runtime-host/native-session-host.ts'}
        for field in ['hashes', 'artifactHashes']:
            for source, digest in data.get(field, {}).items():
                full = Path(source)
                if not full.is_absolute():
                    full = ROOT / full
                relative = full.resolve().relative_to(ROOT).as_posix()
                if sha(full) != digest and field == 'hashes' and relative in external_host_paths:
                    bind(full)
                    prior_host_drift.append(dict(gate=str(path), file=relative,
                        originalHash=digest, currentHash=sha(full),
                        scope='Historical TS build/Studio-host binding; unchanged native binary/font/packed fixture and current glyph modules are verified separately. No full parent-current claim.'))
                else:
                    bind(full, digest)
        assert data['hashes']['target/release/ai-game-player.exe'] == sha(ROOT / 'target/release/ai-game-player.exe')
        return data

    try:
        bind(Path(__file__))
        spec = bind(CONTRACT)
        old_path = ROOT / spec['priorDiagnostic']
        old = current(old_path)
        assert old['status'] == 'FAIL' and len(old['failures']) == 2
        old_method = bind(old_path.parent / 'method.json')
        current(CLOSURE)
        studio = current(STUDIO)
        assert studio['status'] == 'PASS' and len(studio['cases']) == 12
        studio_raw_path = next(p for p in studio['artifactHashes'] if p.endswith('result.json'))
        studio_raw = bind(studio_raw_path)
        assert len(studio_raw['em']['rows']) == 81 and studio_raw['em']['failures'] == 0
        native = current(native_path)
        assert native['status'] == 'PASS' and len(native['cases']) == 3 and not native['skips']
        observations = native['observations']
        assert observations['current']['failedRows'] == 0
        assert observations['height-normalized']['failedRows'] == 108
        native_raw = bind(observations['current']['raw'])
        assert len(native_raw['rows']) == 108
        player_build = current(PLAYER_BUILD)
        assert player_build['status'] == 'PASS' and not player_build['changedInputs'] and not player_build['skips']
        expected_keys = {(dpi, size, align, text)
            for dpi in spec['playerMatrix']['dpi'] for size in spec['playerMatrix']['size']
            for align in spec['playerMatrix']['align'] for text in spec['playerMatrix']['texts']}
        assert {(r['dpi'], r['size'], r['align'], r['text']) for r in native_raw['rows']} == expected_keys
        font_path = bind(ROOT / spec['font']['file'], spec['font']['sha256'])
        font = TTFont(font_path)
        glyphs = font.getGlyphSet(location={'wght': spec['font']['weight']})
        cmap = font.getBestCmap()
        title = old_method['title']
        cursor, outlines = 0, []
        for char in title['text']:
            glyph = glyphs[cmap[ord(char)]]
            pen = BoundsPen(glyphs)
            glyph.draw(pen)
            if pen.bounds:
                x0, y0, x1, y1 = pen.bounds
                outlines.append([cursor + x0, y0, cursor + x1, y1])
            cursor += glyph.width
        outline = [min(v[0] for v in outlines), min(v[1] for v in outlines),
                   max(v[2] for v in outlines), max(v[3] for v in outlines)]
        assert outline == old_method['tableOutline'] and cursor == old_method['advanceFontUnits']
        units, ascent = font['head'].unitsPerEm, font['hhea'].ascent
        write(out / 'method.json', dict(identity=spec['identity'], contract=str(CONTRACT),
            originalDiagnostic=str(old_path), playerMetrics=str(native_path), studioMetrics=str(STUDIO),
            title=title, fontOutline=outline, fontAdvanceUnits=cursor,
            mask=old_method['mask'], alphaMinimum=spec['limits']['alphaMinimum'],
            reference='Same pixel-cell edges for observed and independently predicted extents; no translation fitting.',
            baseline='Direct independent host metric comparisons; screenshot ink does not identify an invisible baseline.',
            limits=spec['limits'], preservation='Original 4PASS/2FAIL remains byte-identical.'))

        # Independent positive-area cell intersection enumeration, including
        # negative coordinates, fractional edges and exact integer boundaries.
        rectangles = [('0', '0', '1', '1'), ('1/8', '3/8', '39/8', '29/8'),
                      ('-5/4', '-3/4', '17/8', '13/8'), ('2', '3', '5', '7'),
                      ('0', '0', '2/3', '4/3'), ('-2', '-1', '0', '0')]
        calibration = []
        for dpi in spec['playerMatrix']['dpi']:
            ratio = Fraction(str(dpi))
            for rect in rectangles:
                logical = [Fraction(v) for v in rect]
                left, top, right, bottom = [v * ratio for v in logical]
                xs = [x for x in range(-20, 21) if x + 1 > left and x < right]
                ys = [y for y in range(-20, 21) if y + 1 > top and y < bottom]
                enumerated = [min(xs) / dpi, min(ys) / dpi,
                              (max(xs) + 1) / dpi, (max(ys) + 1) / dpi]
                converted = cell_box([float(v) for v in logical], dpi)
                assert enumerated == converted, (dpi, rect)
                calibration.append(dict(dpi=dpi, rectangle=rect, cells=enumerated, status='PASS'))
        write(out / 'calibration.json', calibration)
        cases.append(dict(id='18-independent-pixel-cell-calibrations', status='PASS', count=len(calibration)))

        window_rows, controls = [], []
        for old_case, selected in zip(old['cases'], old_method['inputs']):
            host, gate_path, crop, foreground = selected
            assert host == old_case['host'] and gate_path == old_case['gate']
            dpi = old_case['dpi']
            gate = window_gate(gate_path, host)
            assert gate['status'] == 'PASS' and not gate['changedInputs'] and not gate['skips']
            receipt = bind(old_case['receipt'])
            assert receipt['status'] == 'PASS' and receipt['dpi'] == dpi
            png = bind(old_case['png'])
            image = Image.open(png).convert('RGB')
            x, y, width, height = title['boundsLogical']
            region = [round((x - crop[0]) * dpi), round((y - crop[1]) * dpi),
                      round((x - crop[0] + width) * dpi), round((y - crop[1] + height) * dpi)]
            background = image.getpixel((region[2] - 4, (region[1] + region[3]) // 2))
            assert list(background) == old_case['background']
            points = []
            for py in range(region[1], region[3]):
                for px in range(region[0], region[2]):
                    color = image.getpixel((px, py))
                    alpha = min((v - b) / (f - b) for v, b, f in zip(color, background, foreground))
                    if alpha >= spec['limits']['alphaMinimum'] / 255:
                        points.append((px, py))
            measured = [min(p[0] for p in points) / dpi + crop[0],
                        min(p[1] for p in points) / dpi + crop[1],
                        (max(p[0] for p in points) + 1) / dpi + crop[0],
                        (max(p[1] for p in points) + 1) / dpi + crop[1]]
            assert measured == old_case['measured'], old_case['id']
            if host == 'Studio':
                metric = next(r for r in studio_raw['em']['rows'] if r['dpi'] == dpi
                    and r['size'] == title['size'] and r['align'] == 'left' and r['text'] == '中文菜单')
                actual_baseline, expected_baseline = metric['actual']['baseline'], metric['expected']['baseline']
                baseline_oracle = 'Independent Canvas fontBoundingBoxAscent at authored em size'
            else:
                metric = next(r for r in native_raw['rows'] if r['dpi'] == dpi
                    and r['size'] == title['size'] and r['align'] == 'left' and r['text'] == title['text'])
                actual_baseline = metric['baseline']
                expected_baseline = ascent * title['size'] / units
                baseline_oracle = 'Independent pinned variable-400 TTF hhea ascent / unitsPerEm'
            scale = title['size'] / units
            continuous = [x + outline[0] * scale, y + expected_baseline - outline[3] * scale,
                          x + outline[2] * scale, y + expected_baseline - outline[1] * scale]
            predicted = cell_box(continuous, dpi)
            errors = [abs(a - b) for a, b in zip(measured, predicted)]
            baseline_error = abs(actual_baseline - expected_baseline)
            unclipped = x <= measured[0] < measured[2] <= x + width and y < measured[1] < measured[3] < y + height
            passed = all(e <= spec['limits']['extentErrorLogicalPixels'] for e in errors)
            passed = passed and baseline_error <= spec['limits']['baselineErrorLogicalPixels'] and unclipped
            row = dict(id=old_case['id'] + '-cell-metrics-v2', status='PASS' if passed else 'FAIL',
                host=host, dpi=dpi, png=str(png), measured=measured, continuousReference=continuous,
                expectedCellEdges=predicted, errorsLogicalPixels=errors, actualBaseline=actual_baseline,
                expectedBaseline=expected_baseline, baselineError=baseline_error, baselineOracle=baseline_oracle,
                unclipped=unclipped, originalDiagnosticStatus=old_case['status'])
            window_rows.append(row)
            cases.append(row)
            for shift in [-3, 3]:
                for axis in [0, 1]:
                    corrupt = list(measured)
                    corrupt[axis] += shift
                    corrupt[axis + 2] += shift
                    corrupted_errors = [abs(a - b) for a, b in zip(corrupt, predicted)]
                    rejected = any(e > spec['limits']['extentErrorLogicalPixels'] for e in corrupted_errors)
                    assert rejected, (row['id'], shift, axis)
                    controls.append(dict(case=row['id'], shift=shift, axis=axis,
                        corruptedEdges=corrupt, errors=corrupted_errors, rejected=True))
        assert len(window_rows) == 6
        write(out / 'window-cells.json', window_rows)
        write(out / 'corruption-controls.json', controls)
        write(out / 'prior-host-source-drift.json', prior_host_drift)
        cases.extend([dict(id='24-positive-and-negative-displacement-controls-rejected', status='PASS', count=len(controls)),
                      dict(id='108-native-em-rows-and-108-corrupt-scale-rows-verified', status='PASS'),
                      dict(id='original-diagnostic-images-mask-sources-and-binaries-preserved', status='PASS')])
        assert all(sha(path) == digest for path, digest in bindings.items())
    except Exception:
        failure = traceback.format_exc()
    status = 'PASS' if not failure and cases and all(c['status'] == 'PASS' for c in cases) else 'FAIL'
    artifacts = {str(p): sha(p) for p in out.rglob('*') if p.is_file()}
    report = dict(identity='r16-text-pixel-metrology/2', status=status, qualification='NOT_RUN',
        cases=cases, failure=failure, skips=[], hashes=bindings, artifactHashes=artifacts,
        priorHostSourceDrift=prior_host_drift,
        scope='Six unchanged composed title PNGs plus explicit host CPU/Canvas metrics; no full case, memory, GPU, device or whole-round qualification.')
    write(out / 'result.json', report)
    print(json.dumps(dict(status=status, receipt=str(out / 'result.json'), cases=len(cases),
        failedCases=[c['id'] for c in cases if c['status'] != 'PASS'], failure=failure)), flush=True)
    return int(status != 'PASS')


if __name__ == '__main__':
    raise SystemExit(main(Path(sys.argv[1]).resolve()))
