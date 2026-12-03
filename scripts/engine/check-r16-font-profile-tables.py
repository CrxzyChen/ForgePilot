"""Verify the adopted font's exact derivation and unchanged original text masks."""
from pathlib import Path
import hashlib
import json
import tempfile
from fontTools.ttLib import TTFont
from PIL import ImageFont

root = Path(__file__).resolve().parents[2]
base = root / 'artifacts/engine-functional/r16-font-profile-tables'
base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
original = root / 'third-party/noto-sans-sc/NotoSansSC.ttf'
candidate = root / 'artifacts/engine-functional/r16-font-replacement-candidate/run-p5qcrosr/AIGameSansSC-Candidate.ttf'
adopted = root / 'third-party/ai-game-sans-sc/AIGameSansSC.ttf'
sha = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
paths = [Path(__file__), original, candidate, adopted, root / 'third-party/ai-game-sans-sc/manifest.json', root / 'third-party/ai-game-sans-sc/original-OFL.txt', root / 'third-party/ai-game-sans-sc/donor-OFL.txt']
hashes = {str(p): sha(p) for p in paths}
cases = []
try:
    manifest = json.loads(paths[4].read_text())
    assert sha(original) == 'a3041811a78c361b1de50f953c805e0244951c21c5bd412f7232ef0d899af0da'
    assert sha(candidate) == manifest['candidateSha256']
    assert sha(adopted) == manifest['sha256'] and adopted.stat().st_size == manifest['bytes']
    assert sha(paths[5]) == '1c05c68c34f9708415aada51f17e1b0092d2cea709bf4a94cd38114f9e73d7d9'
    assert sha(paths[6]) == 'cee9892f9f0cc8fe882c9e9537ee6a89621d86ee7ceaf70b02e2b2b1c25c061a'
    with TTFont(original) as old, TTFont(candidate) as prepared, TTFont(adopted) as new:
        assert set(prepared.reader.keys()) == set(new.reader.keys())
        changed = [str(t) for t in prepared.reader.keys() if prepared.reader[t] != new.reader[t]]
        assert set(changed) == {'name', 'head'}
        assert new['name'].getDebugName(1) == 'AI Game Sans SC'
        original_map, new_map = old.getBestCmap(), new.getBestCmap()
        assert len(original_map) == 30890 and len(new_map) == 30891
        assert set(new_map) - set(original_map) == {0xfffd}
        assert all(new_map[c] == g for c, g in original_map.items())
        assert new.getGlyphID(new_map[0xfffd]) == 31036
        assert new['glyf'][new_map[0xfffd]].numberOfContours > 0
    cases.append({'id': 'exact-identity-licenses-and-only-name-head-differ-from-verified-candidate', 'status': 'PASS', 'changedTables': changed, 'supportedScalars': 30891})
    for size in [24, 36, 48]:
        a, b = ImageFont.truetype(str(original), size), ImageFont.truetype(str(adopted), size)
        a.set_variation_by_axes([400]); b.set_variation_by_axes([400])
        for text in ['中文菜单开始恢复', 'Start 123 Ag!?', '中A文 B']:
            assert a.getlength(text) == b.getlength(text)
            assert a.getbbox(text) == b.getbbox(text)
            assert bytes(a.getmask(text)) == bytes(b.getmask(text))
        mask = bytes(b.getmask('\ufffd'))
        assert any(mask)
        cases.append({'id': f'original-chinese-latin-regular400-mask-and-advance-preserved-{size}px', 'status': 'PASS', 'replacementInk': sum(n > 0 for n in mask)})
except Exception as error:
    cases.append({'id': 'verification', 'status': 'FAIL', 'error': repr(error)})
result = {'identity': 'r16-font-profile-tables/2', 'status': 'PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL', 'cases': cases, 'hashes': hashes, 'qualification': 'NOT_RUN', 'scope': 'Exact adopted-font tables and FreeType masks only. Native host/window acceptance remains separate.'}
(out / 'result.json').write_text(json.dumps(result, indent=2), encoding='utf8')
print(json.dumps({'status': result['status'], 'cases': len(cases), 'output': str(out)}))
raise SystemExit(0 if result['status'] == 'PASS' else 1)
