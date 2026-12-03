"""R18 duration adapter over the sealed R16 native sampler; no cadence changes."""
import hashlib
from pathlib import Path

V4 = Path(__file__).with_name('observe-r16-owned-memory-timeline-v4.py').resolve()
assert hashlib.sha256(V4.read_bytes()).hexdigest() == 'cc930a2ea87a76d6bab5cf8bc6f513b26995d14030af4344c631c0e446dd2f2f'
# Evaluate the existing construction up to (but not including) its CLI entry.
text = V4.read_text(encoding='utf8')
tail = "exec(compile(source, str(ORIGINAL), 'exec'), globals())"
assert text.count(tail) == 1
exec(compile(text.replace(tail, ''), str(V4), 'exec'), globals())
for before, after in [
    ("IDENTITY = 'r16-owned-memory-timeline/4'", "IDENTITY = 'r18-owned-memory-timeline/1'"),
    ('R16-OWNED-MEMORY-TIMELINE-V4.json', 'R18-MEMORY-v3-CONTINUOUS-v2.json'),
    ('default=1200', 'default=7200'),
    ('<= 1200', '<= 7200'),
    ('V3, WRITER]', 'V3, WRITER, V4]'),
]:
    assert source.count(before) == 1, before
    source = source.replace(before, after)
exec(compile(source, str(ORIGINAL), 'exec'), globals())
