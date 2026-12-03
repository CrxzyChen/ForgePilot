"""Keep current counters measurable when an optional lifetime peak is inconsistent."""
import hashlib
import importlib.util
import inspect
from pathlib import Path
import textwrap

SOURCE = Path(__file__).with_name('owned-process-native-snapshot.py')
SOURCE_SHA256 = '9a14cce82903f74e9b67a9a93d2c0c905ea044287d4d6e4a1dc98d2102b9dd0e'
assert hashlib.sha256(SOURCE.read_bytes()).hexdigest() == SOURCE_SHA256
spec = importlib.util.spec_from_file_location('native_snapshot_original', SOURCE)
original = importlib.util.module_from_spec(spec)
spec.loader.exec_module(original)


def validate_current_rows(selected):
    for row in selected:
        assert int(row['birthFileTime100ns']) > 0, 'INVALID_CREATION_IDENTITY'
        assert all(type(row[key]) is int and row[key] >= 0 for key in
                   ['rssBytes', 'privateBytes', 'peakRssBytes']), 'INVALID_NATIVE_COUNTER'
        row['lifetimeRssPeakStatus'] = ('AVAILABLE' if row['peakRssBytes'] >= row['rssBytes']
                                        else 'INCONSISTENT_WITH_CURRENT_RSS')


# Preserve the already validated query/layout/ancestry implementation byte-for-byte
# apart from the named validation and version. No extra query or favorable retry.
source = textwrap.dedent(inspect.getsource(original.NativeSnapshotReader.read))
patches = [
    ("assert all(int(p['birthFileTime100ns']) > 0 and p['peakRssBytes'] >= p['rssBytes'] for p in selected)",
     'validate_current_rows(selected)'),
    ("'version': 'owned-process-native-snapshot/1'", "'version': 'owned-process-native-snapshot/2'"),
]
for old, new in patches:
    assert source.count(old) == 1
    source = source.replace(old, new)
namespace = dict(vars(original), validate_current_rows=validate_current_rows)
exec(compile(source, str(Path(__file__).resolve()), 'exec'), namespace)


class NativeSnapshotReader(original.NativeSnapshotReader):
    read = namespace['read']
