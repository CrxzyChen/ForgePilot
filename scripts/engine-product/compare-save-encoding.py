"""Compare frozen ordinary save runs, retaining unqualified timing variability."""
import hashlib
import json
from pathlib import Path
import statistics
import sys

read = lambda p: json.loads(Path(p).read_text(encoding='utf-8'))
before_path, after_path = map(Path, sys.argv[1:3])
before, after = read(before_path), read(after_path)
for report in [before, after]:
    assert report['status'] == 'SAVE_PHASES_MEASURED_NOT_PERFORMANCE_QUALIFICATION'
    assert report['equalSavedBytes']
    binding = read(report['binaryBinding'])
    assert hashlib.sha256(Path(binding['executable']).read_bytes()).hexdigest() == binding['executableSha256']
assert {row['saveSha256'] for row in before['rows']} == {row['saveSha256'] for row in after['rows']}
assert {row['captureTick'] for row in before['rows'][:3]+after['rows'][:3]} == {121}
stages = {name: dict(beforeMedianMs=before['stages'][name]['medianMs'], afterMedianMs=after['stages'][name]['medianMs'],
                    differenceMs=after['stages'][name]['medianMs']-before['stages'][name]['medianMs']) for name in before['stages']}
report = dict(status='BORROWED_SAVE_ENCODING_COMPARISON_NOT_60HZ_ACCEPTANCE', before=str(before_path), after=str(after_path),
              stages=stages, savedBytesIdentical=True, captureTick=121,
              profiledDispatchMedianMs=[statistics.median(row['dispatchMs'] for row in r['rows'][:3]) for r in [before,after]],
              disabledDispatchMs=[r['rows'][3]['dispatchMs'] for r in [before,after]],
              limitations=['Three profiled samples and one disabled control per version; descriptive comparison, not statistical confidence.',
                          'Synchronous capture, encoding and IO still delay the next Tick. No asynchronous-save or sustained60Hz acceptance.'])
target = after_path.parent/'save-encoding-comparison.json'
target.write_text(json.dumps(report, indent=2)+'\n', encoding='utf-8')
print(json.dumps(dict(path=str(target), **report)))
