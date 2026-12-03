"""V2 cadence/current-counter accounting with explicit lifetime-peak availability."""
import hashlib
from pathlib import Path

ORIGINAL = Path(__file__).with_name('observe-r16-owned-memory-timeline.py')
assert hashlib.sha256(ORIGINAL.read_bytes()).hexdigest() == '93806445af86da3236ea93fd6bac4f377250f00b7ebfe2e966d2cc2f22b13150'
source = ORIGINAL.read_text(encoding='utf8')
patches = [
    ("IDENTITY = 'r16-owned-memory-timeline/2'", "IDENTITY = 'r16-owned-memory-timeline/3'"),
    ("with_name('owned-process-native-snapshot.py')", "with_name('owned-process-native-snapshot-v2.py')"),
    ("R16-OWNED-MEMORY-TIMELINE-V2.json", "R16-OWNED-MEMORY-TIMELINE-V3.json"),
    ("[Path(__file__).resolve(), READER, CONTRACT]",
     "[Path(__file__).resolve(), READER, CONTRACT, ORIGINAL, READER.with_name('owned-process-native-snapshot.py')]"),
    ("            item['osLifetimeRssPeakBytes'] = max(item['osLifetimeRssPeakBytes'], process['peakRssBytes'])",
     """            if process['lifetimeRssPeakStatus'] != 'AVAILABLE':
                item['osLifetimeRssPeakBytes'] = None
                item['inconsistentLifetimePeakSamples'] = item.get('inconsistentLifetimePeakSamples', 0) + 1
            elif item['osLifetimeRssPeakBytes'] is not None:
                item['osLifetimeRssPeakBytes'] = max(item['osLifetimeRssPeakBytes'], process['peakRssBytes'])"""),
    ("'samples may be missed. Individual lifetime peaks are not summed. Observer equivalence unqualified.'",
     "'samples may be missed. Inconsistent optional lifetime peaks remain unavailable; raw current counters are unchanged. Individual lifetime peaks are not summed. Observer equivalence unqualified.'"),
]
for old, new in patches:
    assert source.count(old) == 1, old
    source = source.replace(old, new)
exec(compile(source, str(ORIGINAL), 'exec'), globals())
