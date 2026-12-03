"""Measure unchanged Player glyph modules against independent pinned TTF tables."""
import hashlib
import json
import math
from pathlib import Path
import shutil
import subprocess
import tempfile
import tomllib
import traceback
from fontTools.ttLib import TTFont
from fontTools.pens.boundsPen import BoundsPen

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-player-font-metrics'
CONTRACT = ROOT / 'docs/testing/R16-TEXT-PIXEL-METROLOGY.json'
sha = lambda p: hashlib.file_digest(Path(p).open('rb'), 'sha256').hexdigest()


def write(path, value):
    Path(path).write_text(json.dumps(value, indent=2, ensure_ascii=False) + '\n', encoding='utf8')


def main():
    BASE.mkdir(exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='run-', dir=BASE))
    print(json.dumps({'output': str(out)}), flush=True)
    spec = json.loads(CONTRACT.read_text(encoding='utf8'))
    source = ROOT / 'scripts/engine/r16-player-font-metrics-probe.rs'
    cache = ROOT / 'crates/player/src/ui_glyph_cache_v2.rs'
    run = ROOT / 'crates/player/src/ui_text_run_v2.rs'
    font_path = ROOT / spec['font']['file']
    player = ROOT / 'target/release/ai-game-player.exe'
    root_lock = ROOT / 'Cargo.lock'
    entries = tomllib.loads(root_lock.read_text(encoding='utf8'))['package']
    versions = {name: next(p['version'] for p in entries if p['name'] == name)
                for name in ['ab_glyph', 'serde', 'serde_json', 'sha2']}
    before = {str(p): sha(p) for p in [Path(__file__), CONTRACT, source, cache, run, font_path,
              player, root_lock, ROOT / 'Cargo.toml', ROOT / 'crates/ui/Cargo.toml',
              ROOT / 'lib/roadmap.ts', ROOT / 'docs/design/ENGINE-FUNCTIONAL-PLAN.json',
              *sorted((ROOT / 'crates/ui/src').rglob('*.rs'))]}
    assert sha(font_path) == spec['font']['sha256']
    font = TTFont(font_path)
    glyphs = font.getGlyphSet(location={'wght': 400})
    cmap = font.getBestCmap()
    units = font['head'].unitsPerEm
    ascent, descent, gap = font['hhea'].ascent, font['hhea'].descent, font['hhea'].lineGap
    expected = {}
    for text in spec['playerMatrix']['texts']:
        for char in text.replace('\r\n', '\n'):
            if char == '\n' or char in expected:
                continue
            g = glyphs[cmap[ord(char)]]
            pen = BoundsPen(glyphs)
            g.draw(pen)
            expected[char] = dict(advance=g.width, outline=pen.bounds)
    write(out / 'oracle.json', dict(unitsPerEm=units, ascent=ascent, descent=descent,
        lineGap=gap, fontSha256=sha(font_path), weight=400, glyphs=expected))
    source_text = source.read_text(encoding='utf8')
    variant_text = cache.read_text(encoding='utf8')
    scale_before = ('let scale = size * dpi * face.height_unscaled()\n'
                    '        / face.units_per_em().ok_or("NATIVE_UI_FONT_INVALID")?;')
    assert variant_text.count(scale_before) == 1
    scale_after = 'let scale = size * dpi;'
    font_before = 'include_bytes!("../../../third-party/ai-game-sans-sc/AIGameSansSC.ttf")'
    font_after = 'include_bytes!(' + json.dumps(font_path.as_posix()) + ')'
    assert variant_text.count(font_before) == 1
    variant_text = variant_text.replace(scale_before, scale_after).replace(font_before, font_after)
    variant = out / 'height-normalized-cache.rs'
    variant.write_text(variant_text, encoding='utf8')
    write(out / 'method.json', dict(identity='r16-player-font-metrics/1', contract=str(CONTRACT),
        matrix=spec['playerMatrix'], oracle=str(out / 'oracle.json'), hashes=before,
        scope='Actual production modules compiled in an isolated CPU fixture; no ordinary binary/source replacement.',
        corruption=dict(path=str(variant), edits=[dict(before=scale_before, after=scale_after),
                                               dict(before=font_before, after=font_after)]),
        corruptionMeaning='Only legacy height-normalized scale plus literal include path relocation; reject it under unchanged em limits.'))
    observations, failure, cases = {}, None, []
    try:
        for role, cache_path in [('current', cache), ('height-normalized', variant)]:
            project = out / role
            (project / 'src').mkdir(parents=True)
            (project / 'src/main.rs').write_text(source_text.replace('__CACHE_PATH__', cache_path.as_posix())
                .replace('__RUN_PATH__', run.as_posix()), encoding='utf8')
            manifest = ('[workspace]\n[package]\nname = "r16-player-font-metrics-probe"\n'
                        'version = "0.0.0"\nedition = "2024"\n[dependencies]\n')
            for name, version in versions.items():
                manifest += (f'{name} = {{ version = "={version}", features = ["derive"] }}\n'
                             if name == 'serde' else f'{name} = "={version}"\n')
            manifest += 'ai-game-ui = { path = ' + json.dumps((ROOT / 'crates/ui').as_posix()) + ' }\n'
            manifest += '[profile.dev]\nopt-level = 1\n'
            (project / 'Cargo.toml').write_text(manifest, encoding='utf8')
            # Resolve the isolated package from the project's existing dependency
            # versions without compiling or updating the ordinary root lock.
            shutil.copyfile(root_lock, project / 'Cargo.lock')
            commands = [
                ['cargo', 'metadata', '--offline', '--format-version', '1',
                 '--manifest-path', str(project / 'Cargo.toml')],
                ['cargo', 'build', '--locked', '--offline', '--manifest-path', str(project / 'Cargo.toml'),
                 '--target-dir', str(ROOT / 'target/r16-ui-glyph')],
            ]
            for i, command in enumerate(commands):
                done = subprocess.run(command, cwd=ROOT, capture_output=True, encoding='utf8',
                    errors='replace', timeout=180, creationflags=subprocess.CREATE_NO_WINDOW)
                write(project / f'command-{i}.json', dict(command=command, exitCode=done.returncode,
                    stdout=done.stdout, stderr=done.stderr))
                assert done.returncode == 0, done.stderr
                if i == 0:
                    lock = tomllib.loads((project / 'Cargo.lock').read_text(encoding='utf8'))
                    for package in lock['package']:
                        if package['name'] == 'r16-player-font-metrics-probe':
                            continue
                        assert any(all(package.get(k) == p.get(k) for k in ['name', 'version', 'source', 'checksum'])
                                   for p in entries), package
            binary = ROOT / 'target/r16-ui-glyph/debug/r16-player-font-metrics-probe.exe'
            owned = project / 'probe.exe'
            shutil.copyfile(binary, owned)
            raw = project / 'metrics.json'
            done = subprocess.run([str(owned), str(raw)], cwd=ROOT, capture_output=True,
                encoding='utf8', errors='replace', timeout=30, creationflags=subprocess.CREATE_NO_WINDOW)
            write(project / 'execute.json', dict(command=[str(owned), str(raw)], exitCode=done.returncode,
                stdout=done.stdout, stderr=done.stderr))
            assert done.returncode == 0
            result = json.loads(raw.read_text(encoding='utf8'))
            assert result['fontSha256'] == spec['font']['sha256'] and result['closedCaches'] == 3
            assert len(result['rows']) == 108
            errors = []
            for row in result['rows']:
                size, dpi = row['size'], row['dpi']
                scale = size / units
                lines = row['text'].replace('\r\n', '\n').split('\n')
                widths = [sum(expected[c]['advance'] for c in line) * scale for line in lines]
                baseline = ascent * scale
                line_height = (ascent - descent + gap) * scale
                metrics = [abs(row['width'] - max(widths)), abs(row['baseline'] - baseline),
                           abs(row['height'] - len(lines) * line_height)]
                per_glyph, index = [], 0
                for line_index, line in enumerate(lines):
                    advance = 0
                    shift = widths[line_index] / 2 if row['align'] == 'center' else widths[line_index] if row['align'] == 'right' else 0
                    for char in line:
                        glyph = row['glyphs'][index]
                        outline = expected[char]['outline']
                        if outline:
                            x0, y0, x1, y1 = outline
                            left, top = math.floor(x0 * scale * dpi) / dpi, math.floor(-y1 * scale * dpi) / dpi
                            width = math.ceil(x1 * scale * dpi) - math.floor(x0 * scale * dpi)
                            height = math.ceil(-y0 * scale * dpi) - math.floor(-y1 * scale * dpi)
                            per_glyph += [abs(glyph['left'] - (advance - shift + left)),
                                abs(glyph['top'] - (baseline + line_index * line_height + top)),
                                abs(glyph['width'] - width) / dpi, abs(glyph['height'] - height) / dpi]
                        else:
                            assert glyph['width'] == glyph['height'] == glyph['alphaBytes'] == 0
                        per_glyph.append(abs(glyph['advance'] - expected[char]['advance'] * scale))
                        advance += expected[char]['advance'] * scale
                        index += 1
                assert index == len(row['glyphs'])
                passed = all(e <= 1 for e in metrics + per_glyph)
                errors.append(dict(dpi=dpi, size=size, align=row['align'], text=row['text'],
                    passed=passed, metricErrors=metrics, glyphErrorMaximum=max(per_glyph),
                    expectedWidth=max(widths), expectedBaseline=baseline, expectedHeight=len(lines) * line_height))
            observations[role] = dict(raw=str(raw), rows=errors, failedRows=sum(not row['passed'] for row in errors))
            write(project / 'comparison.json', observations[role])
            print(json.dumps(dict(role=role, failedRows=observations[role]['failedRows'], raw=str(raw))), flush=True)
        assert observations['current']['failedRows'] == 0, str(out / 'current/comparison.json')
        assert observations['height-normalized']['failedRows'] == 108
        assert all(sha(p) == h for p, h in before.items())
        cases = [dict(id='current-108-native-em-metrics-against-pinned-TTF', status='PASS'),
                 dict(id='all-108-height-normalized-control-rows-rejected', status='PASS'),
                 dict(id='current-dependency-identities-root-lock-and-ordinary-binary-preserved', status='PASS')]
    except Exception:
        failure = traceback.format_exc()
    hashes = dict(before)
    artifacts = {str(p): sha(p) for p in out.rglob('*') if p.is_file()}
    report = dict(identity='r16-player-font-metrics/1', status='FAIL' if failure else 'PASS',
        qualification='NOT_RUN', cases=cases, failure=failure, observations=observations,
        hashes=hashes, artifactHashes=artifacts, skips=[],
        scope='Unchanged production CPU glyph metrics; independent TTF oracle and corrupted-scale control. Not a window/GPU/performance qualification.')
    write(out / 'result.json', report)
    print(json.dumps(dict(status=report['status'], result=str(out / 'result.json'), failure=failure)), flush=True)
    return int(failure is not None)


if __name__ == '__main__':
    raise SystemExit(main())
