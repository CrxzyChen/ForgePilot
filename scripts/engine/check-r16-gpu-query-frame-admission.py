"""Recheck exported query integrity and scope without inventing frame identities."""
import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import re
import tempfile

ROOT = Path(__file__).resolve().parents[2]
CONFIG = 'docs/testing/R16-GPU-QUERY-FRAME-ADMISSION.json'


def export_checks(trace, collection, required_stats):
    """These checks are necessary for further analysis, never GPU admission."""
    reasons = []
    if type(collection.get('dataLossOccurred')) is not bool:
        reasons.append('MISSING_OR_INVALID_CDP_LOSS_OBSERVATION')
    elif collection['dataLossOccurred']:
        reasons.append('CDP_DATA_LOSS')
    stats = trace.get('metadata', {}).get('trace_processor_stats')
    if not isinstance(stats, dict):
        return reasons + ['MISSING_TRACE_PROCESSOR_STATS']
    for name in required_stats:
        value = stats.get(name)
        if type(value) is not int or value < 0:
            reasons.append('MISSING_OR_INVALID_STAT:' + name)
        elif value:
            reasons.append('NONZERO_STAT:' + name)
    return reasons


def main():
    def read(path):
        return json.loads((ROOT / path).read_text(encoding='utf8'))

    hashes = {}

    def bind(path, expected=None):
        path = (ROOT / path).resolve()
        if str(path) not in hashes:
            with path.open('rb') as stream:
                hashes[str(path)] = hashlib.file_digest(stream, 'sha256').hexdigest()
        assert expected is None or hashes[str(path)] == expected, str(path)

    policy = read(CONFIG)
    for path, expected in policy['inputs'].items():
        bind(path, expected)
    bind(CONFIG)
    parent = read(policy['parentAudit'])
    assert parent['status'] == 'PASS_SCOPED_DEVICE_QUERY_EVIDENCE'
    assert [c['status'] for c in parent['cases']] == ['PASS'] * 4
    assert parent['qualification'] == 'NOT_RUN' and not parent['formalAdmission']
    assert parent['completeGpuFramesQualified'] == 0
    for field in ('hashes', 'artifactHashes'):
        for path, expected in parent[field].items():
            bind(path, expected)

    source = read(policy['sourceReview'])
    assert source['chrome'] == policy['chrome']
    assert source['perfetto'] == policy['perfetto']
    assert source['upstreamBinaryBuildAttestation'] is False
    for row in source['rows']:
        if row.get('http') == 200:
            bind(row['source'], row['sha256'])
    facts = []
    for fact in policy['sourceFacts']:
        lines = (ROOT / fact['source']).read_text(encoding='utf8').splitlines()
        excerpt = '\n'.join(lines[fact['firstLine'] - 1:fact['lastLine']])
        assert all(token in excerpt for token in fact['requiredTokens']), fact['id']
        facts.append({**fact, 'excerpt': excerpt, 'status': 'MATCHED_PINNED_UPSTREAM_SOURCE'})

    spec = importlib.util.spec_from_file_location('raw_query_audit', ROOT / policy['queryDecoder'])
    audit = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(audit)
    trace = read(policy['trace'])
    collection = read(policy['collectionObservation'])
    assert collection['status'] == 'COLLECTED'
    assert collection['bytes'] == (ROOT / policy['trace']).stat().st_size
    device = audit.decode(trace, policy['deviceEvents'])
    # Count service scopes with the same strict exported pairing rules only.
    # This detached category rewrite does not identify service time as GPU time.
    service_trace = copy.deepcopy(trace)
    service_trace['traceEvents'] = [
        {**e, 'cat': 'disabled-by-default-gpu.device'}
        for e in trace['traceEvents']
        if 'disabled-by-default-gpu.service' in e.get('cat', '').split(',')
    ]
    service = audit.decode(service_trace, policy['serviceEvents'])
    names = sorted({e['name'] for e in trace['traceEvents'] if
                    'disabled-by-default-gpu.device' in e.get('cat', '').split(',')})
    assert all(re.fullmatch(r'(RendererRasterWorker|RendererMainThread|BrowserRasterWorker)-0x[0-9a-f]+', n) for n in names)
    arg_keys = sorted({k for e in trace['traceEvents'] if
                       any(c in e.get('cat', '').split(',') for c in policy['categories'])
                       for k in e.get('args', {})})
    assert arg_keys == ['channel', 'gl_category']
    reasons = export_checks(trace, collection, policy['requiredStats'])
    assert reasons == ['NONZERO_STAT:track_event_parser_errors']
    assert trace['metadata']['trace_processor_stats']['track_event_parser_errors'] == 1

    # A detached all-zero export proves the check can allow further analysis.
    # It is not a measured replacement trace and still establishes no GPU frame.
    clean = copy.deepcopy(trace)
    for name in policy['requiredStats']:
        clean['metadata']['trace_processor_stats'][name] = 0
    assert export_checks(clean, collection, policy['requiredStats']) == []
    controls = []
    mutations = [
        ('missing-metadata', lambda t, c: t.pop('metadata')),
        ('missing-stats', lambda t, c: t['metadata'].pop('trace_processor_stats')),
        ('missing-parser-count', lambda t, c: t['metadata']['trace_processor_stats'].pop('track_event_parser_errors')),
        ('bool-parser-count', lambda t, c: t['metadata']['trace_processor_stats'].update(track_event_parser_errors=False)),
        ('negative-parser-count', lambda t, c: t['metadata']['trace_processor_stats'].update(track_event_parser_errors=-1)),
        ('string-parser-count', lambda t, c: t['metadata']['trace_processor_stats'].update(track_event_parser_errors='0')),
        ('unattributed-parser-error-with-cdp-no-loss', lambda t, c: t['metadata']['trace_processor_stats'].update(track_event_parser_errors=1)),
        ('tokenizer-error', lambda t, c: t['metadata']['trace_processor_stats'].update(track_event_tokenizer_errors=1)),
        ('dropped-track-event-packet', lambda t, c: t['metadata']['trace_processor_stats'].update(track_event_dropped_packets_outside_of_range_of_interest=1)),
        ('cdp-reported-loss', lambda t, c: c.update(dataLossOccurred=True)),
        ('missing-cdp-loss-flag', lambda t, c: c.pop('dataLossOccurred')),
        ('string-cdp-loss-flag', lambda t, c: c.update(dataLossOccurred='false')),
    ]
    for name, mutate in mutations:
        detached_trace, detached_collection = copy.deepcopy(clean), copy.deepcopy(collection)
        mutate(detached_trace, detached_collection)
        rejected = export_checks(detached_trace, detached_collection, policy['requiredStats'])
        assert rejected, name
        controls.append(dict(id=name, status='PASS', reasons=rejected))

    export = dict(
        cdpDataLossOccurred=collection['dataLossOccurred'],
        trackEventParserErrors=1, sourceStatSeverity='kInfo',
        rawObservedDeviceEvents=device['deviceEvents'],
        completeDeviceIntervals=len(device['completeIntervals']),
        exportedDevicePointsWithUnknownDuration=len(device['points']),
        deviceScopeRecords=len(device['completeIntervals']) + len(device['points']),
        rawObservedServiceEvents=service['deviceEvents'],
        serviceScopes=len(service['completeIntervals']) + len(service['points']),
        rawScopeCountDifference=(len(device['completeIntervals']) + len(device['points']) -
                                 len(service['completeIntervals']) - len(service['points'])),
        queryArguments=arg_keys, contextNames=names,
        completeness='UNRESOLVED', completenessReasons=reasons,
        parserErrorAttribution='NOT_IDENTIFIED_FROM_AGGREGATE_STATS',
        serviceDeviceCountDifferenceCause='NOT_IDENTIFIED',
        serviceDeviceOrdinalPairing='FORBIDDEN_NO_SHARED_QUERY_ID',
        mainPassOrFrameAssociation='NOT_ESTABLISHED',
        completeGpuFramesQualified=0, gpuMainPassP95Ms=None,
        sourceReview=policy['sourceReview'], upstreamBinaryBuildAttestation=False)
    out = Path(tempfile.mkdtemp(prefix='admission-', dir=ROOT / policy['output']))
    observations = out / 'export-and-source-review.json'
    observations.write_text(json.dumps(dict(observations=export, sourceFacts=facts),
                                      ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    changed = []
    for path, expected in hashes.items():
        with Path(path).open('rb') as stream:
            if hashlib.file_digest(stream, 'sha256').hexdigest() != expected:
                changed.append(path)
    assert not changed
    cases = [dict(id='original-observed-query-pairs-remain-valid', status='PASS'),
             dict(id='full-export-completeness-established', status='FAIL', reasons=reasons),
             dict(id='complete-main-pass-and-presented-frame-identity', status='FAIL',
                  reasons=['CONTEXT_LIFETIME_DECODER_SEGMENTS_WITHOUT_FRAME_ID',
                           'VIZ_HOST_TIME_IS_NOT_DEVICE_QUERY_DURATION']),
             dict(id='twelve-export-integrity-negative-controls', status='PASS')]
    result = dict(identity=policy['identity'], status='FAIL_MAIN_PASS_ADMISSION',
                  cases=cases, failures=[c['id'] for c in cases if c['status'] == 'FAIL'],
                  skips=[], changedInputs=changed, hashes=hashes,
                  artifactHashes={str(observations): hashlib.sha256(observations.read_bytes()).hexdigest()},
                  parentAudit=policy['parentAudit'], observations=export,
                  controls=controls, detachedAllZeroControl='PASS_CHECK_ONLY_NOT_MEASURED_DATA',
                  scope=policy['scope'], qualification='NOT_RUN', formalAdmission=False,
                  priorCapabilityPassPreserved=True, originalFourClosingFailuresPreserved=True,
                  formalProgress='33/48', R17WorkOrderApproved=False)
    path = out / 'result.json'
    path.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(json.dumps(dict(status=result['status'], path=str(path),
                          caseVector=[c['status'] for c in cases], controls=len(controls),
                          parserErrors=1, deviceScopes=export['deviceScopeRecords'],
                          serviceScopes=export['serviceScopes'], qualifiedFrames=0)), flush=True)


if __name__ == '__main__':
    main()
