"""Regression checks for conservative readiness inspection, not engine acceptance."""
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('readiness', Path(__file__).with_name('reconcile-r16-acceptance-readiness.py'))
readiness = importlib.util.module_from_spec(spec)
spec.loader.exec_module(readiness)


class ReadinessSchemaTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.source = self.root / 'source.txt'
        self.source.write_text('original', encoding='utf8')
        self.digest = hashlib.sha256(self.source.read_bytes()).hexdigest()
        self.receipt = {'status': 'FAIL', 'cases': [
            {'id': 'functional', 'status': 'PASS'}, {'id': 'rss', 'status': 'FAIL'},
            {'id': 'fixture', 'status': 'SKIP'}], 'skips': ['fixture'],
            'hashes': {'source.txt': self.digest}, 'changedInputs': ['historical-input']}
        self.write_receipt()
        self.status = {'receipts': ['result.json'], 'inline': {'growthMiB': 132.21875},
                       'analysis': 'analysis.json'}
        (self.root / 'analysis.json').write_text('{"status":"PASS"}', encoding='utf8')

    def write_receipt(self):
        (self.root / 'result.json').write_text(json.dumps(self.receipt), encoding='utf8')

    def inspector(self):
        return readiness.EvidenceInspector(self.root, self.status)

    def test_indexed_pointer_and_escaped_key_reject_malformed_indices(self):
        self.assertEqual(readiness.resolve_pointer({'a/b': {'~key': [42]}}, '/a~1b/~0key/0'), 42)
        for pointer in ['receipts/0', '/receipts/-1', '/receipts/01', '/bad~2']:
            with self.subTest(pointer=pointer), self.assertRaises((ValueError, KeyError)):
                readiness.resolve_pointer(self.status, pointer)
        with self.assertRaises(IndexError):
            readiness.resolve_pointer(self.status, '/receipts/1')

    def test_current_binding_never_promotes_failure_or_skip(self):
        inspector = self.inspector()
        inspector.inspect('/receipts/0')
        row = inspector.receipts['result.json']
        self.assertEqual(row['currentCompleteBinding'], 'MATCH')
        self.assertEqual(row['recordedStatus'], 'FAIL')
        self.assertEqual(row['recordedCases'], self.receipt['cases'])
        self.assertEqual(row['declaredSkips'], ['fixture'])
        self.assertEqual(row['recordedChangedInputs'], ['historical-input'])

    def test_changed_missing_and_conflicting_bindings_remain_visible(self):
        self.source.write_text('modified', encoding='utf8')
        inspector = self.inspector()
        inspector.inspect('/receipts/0')
        self.assertEqual(inspector.receipts['result.json']['currentCompleteBinding'], 'HISTORICAL_OR_CHANGED')
        self.source.unlink()
        inspector = self.inspector()
        inspector.inspect('/receipts/0')
        self.assertIsNone(inspector.receipts['result.json']['currentlyChangedBindings'][0]['current'])
        self.source.write_text('original', encoding='utf8')
        self.receipt['artifactHashes'] = {'source.txt': '0' * 64}
        self.write_receipt()
        inspector = self.inspector()
        inspector.inspect('/receipts/0')
        row = inspector.receipts['result.json']
        self.assertEqual(row['checkedBindings'], 2)
        self.assertEqual(row['currentlyChangedBindings'][0]['map'], 'artifactHashes')

    def test_no_bindings_is_not_a_binding_match(self):
        del self.receipt['hashes']
        self.write_receipt()
        inspector = self.inspector()
        inspector.inspect('/receipts/0')
        self.assertEqual(inspector.receipts['result.json']['currentCompleteBinding'], 'NO_STANDARD_BINDING_MAP')

    def test_diagnostics_never_enter_receipts(self):
        inspector = self.inspector()
        row = inspector.diagnostic({'pointer': '/analysis', 'kind': 'json-file'})
        self.assertEqual(row['sha256'], hashlib.sha256((self.root / 'analysis.json').read_bytes()).hexdigest())
        row = inspector.diagnostic({'pointer': '/inline', 'kind': 'inline'})
        self.assertEqual(row['value'], self.status['inline'])
        self.assertEqual(inspector.receipts, {})
        for pointer in ['/inline', '/analysis', '/receipts']:
            with self.subTest(pointer=pointer), self.assertRaises(ValueError):
                inspector.inspect(pointer)

    def test_missing_corrupt_and_mistyped_evidence_is_rejected(self):
        inspector = self.inspector()
        with self.assertRaises(ValueError):
            inspector.diagnostic({'pointer': '/receipts/0', 'kind': 'json-file'})
        with self.assertRaises(ValueError):
            inspector.diagnostic({'pointer': '/inline', 'kind': 'automatic'})
        (self.root / 'analysis.json').write_text('bad-json', encoding='utf8')
        with self.assertRaises(json.JSONDecodeError):
            inspector.diagnostic({'pointer': '/analysis', 'kind': 'json-file'})
        (self.root / 'analysis.json').unlink()
        with self.assertRaises(FileNotFoundError):
            inspector.diagnostic({'pointer': '/analysis', 'kind': 'json-file'})
        self.receipt['hashes']['source.txt'] = None
        self.write_receipt()
        with self.assertRaises(ValueError):
            inspector.inspect('/receipts/0')


if __name__ == '__main__':
    unittest.main(verbosity=2)
