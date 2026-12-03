"""Preserve V3 sampling and decisions; isolate bounded JSONL disk publication."""
import importlib.util
import hashlib
from pathlib import Path
from r16_bounded_sample_writer import BoundedSampleWriter, SampleLogError

V3 = Path(__file__).with_name('observe-r16-owned-memory-timeline-v3.py').resolve()
assert hashlib.sha256(V3.read_bytes()).hexdigest() == 'e588da3e3335bf75d4064939ecf2cecdad949a79b4791958955c9e2475e2ba69'
WRITER = Path(__file__).with_name('r16_bounded_sample_writer.py').resolve()
spec = importlib.util.spec_from_file_location('r16_original_timeline_v3', V3)
base = importlib.util.module_from_spec(spec)
spec.loader.exec_module(base)
ORIGINAL = base.ORIGINAL
source = base.source
patches = [
    ("IDENTITY = 'r16-owned-memory-timeline/3'", "IDENTITY = 'r16-owned-memory-timeline/4'"),
    ('R16-OWNED-MEMORY-TIMELINE-V3.json', 'R16-OWNED-MEMORY-TIMELINE-V4.json'),
    ("[Path(__file__).resolve(), READER, CONTRACT, ORIGINAL, READER.with_name('owned-process-native-snapshot.py')]",
     "[Path(__file__).resolve(), READER, CONTRACT, ORIGINAL, READER.with_name('owned-process-native-snapshot.py'), V3, WRITER]"),
    ("result['artifactHashes'] = {str(p): sha(p) for p in args.output.iterdir() if p.is_file()}",
     "result['writer'] = stream.report()\n    result['artifactHashes'] = {str(p): sha(p) for p in args.output.iterdir() if p.is_file() and (p.name != 'samples.jsonl' or result['writer']['sealed'])}"),
]
for before, after in patches:
    assert source.count(before) == 1, before
    source = source.replace(before, after)
start = source.index("    with (args.output / 'samples.jsonl').open('w', encoding='utf8') as stream:\n")
body = start + len("    with (args.output / 'samples.jsonl').open('w', encoding='utf8') as stream:\n")
end = source.index('    result = summary.result(completion)', body)
# Keep every original sampling, raw publication and Summary.add statement.
source = (source[:start] + "    stream = BoundedSampleWriter(args.output / 'samples.jsonl')\n"
          "    try:\n        with stream:\n" + ''.join('    ' + line if line.strip() else line
            for line in source[body:end].splitlines(keepends=True)) +
          "    except SampleLogError:\n        completion = 'LOGGING_FAILED'\n" + source[end:])
exec(compile(source, str(ORIGINAL), 'exec'), globals())
