"""Check exact PCM amendments and every original ordinary Studio journey."""
import hashlib
import json
from pathlib import Path
import re
import sys
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
run = Path(sys.argv[1]).resolve()
out = Path(tempfile.mkdtemp(prefix='audit-', dir=run))
cache, bindings, cases = {}, {}, []


def sha(path):
    path = (ROOT / path).resolve()
    if path not in cache:
        with path.open('rb') as stream:
            cache[path] = hashlib.file_digest(stream, 'sha256').hexdigest()
    return cache[path]


def read(path):
    path = (ROOT / path).resolve()
    bindings[str(path)] = sha(path)
    return json.loads(path.read_text(encoding='utf8'))


def closure(path):
    receipt = read(path)
    count = 0
    for field in ['hashes', 'artifactHashes']:
        for p, h in receipt.get(field, {}).items():
            canonical = str((ROOT / p).resolve())
            assert sha(p) == h, p
            assert canonical not in bindings or bindings[canonical] == h, p
            bindings[canonical] = h
            count += 1
    return receipt, count


def check(name, fn):
    try:
        cases.append(dict(id=name, status='PASS', details=fn()))
    except Exception:
        cases.append(dict(id=name, status='FAIL', error=traceback.format_exc()))


report = read(run / 'result.json')


def exact_amendments():
    manifest = read('docs/testing/R16-WARM-PCM-JOURNEYS.json')
    authority = read(manifest['authority'])
    assert authority['authorization']['ownerReply'] == '同意'
    allowed = {
        'assert.equal(audioAfter.decodes,audioBefore.decodes+4);': 'assert.equal(audioBefore.decodes,4);assert.equal(audioAfter.decodes,4);',
        "cases.push({id:'mixed32voice-scene-and-final-audio-native-retirement'": "assert.equal(audio.decodes,4);cases.push({id:'mixed32voice-scene-and-final-audio-native-retirement'",
        "cases.push({id:'mixed-source-reopen-final-audio-and-native-retirement'": "assert.equal(closed.audio.decodes,4);cases.push({id:'mixed-source-reopen-final-audio-and-native-retirement'",
        "assert after['decodes'] == before['decodes']+4": "assert after['decodes'] == before['decodes'] == 4",
        "assert audio['decodes'] == 20": "assert audio['decodes'] == 4",
        "assert row['audio']['decodes']==8": "assert row['audio']['decodes']==4",
        "assert row['audio']['decodes']==12": "assert row['audio']['decodes']==4",
        "'pcmDecodes':12": "'pcmDecodes':4",
    }
    found, transforms = [], 0
    for pair in report['generated'].values():
        for path in pair.values():
            generated = Path(path)
            method = read(generated.with_suffix('.patches.json'))
            assert method['contractSha256'] == sha('docs/testing/R16-WARM-PCM-JOURNEYS.json')
            original = Path(method['original'])
            assert sha(original) == method['originalSha256'] and sha(generated) == method['generatedSha256']
            source = original.read_text(encoding='utf8')
            for patch in method['patches']:
                old, new = patch['original'], patch['replacement']
                assert patch['occurrences'] == 1 and source.count(old) == 1
                if old in allowed:
                    assert allowed[old] == new; found.append(old)
                elif old == 'const inputs = [':
                    assert new.startswith(old + '\n') and 'R16-WARM-PCM-JOURNEYS.json' in new
                else:
                    assert old.startswith('from ') and new.startswith('from "file:///D:/game-creator/scripts/')
                source = source.replace(old, new)
            assert source == generated.read_text(encoding='utf8')
            bindings[str(original)] = sha(original); bindings[str(generated)] = sha(generated)
            transforms += 1
    assert set(found) == set(allowed) and len(found) == len(allowed)
    return dict(exactTransforms=transforms, countOrAdditionalFinalAssertions=len(found),
                unchanged='All other case IDs,assertions,workloads,input/stale/source/pixel/voice and native-retirement checks.')


def journeys():
    driver, checked = closure(run / 'result.json')
    assert driver['status'] == 'CURRENT_87_JOURNEYS_PASS_HISTORICAL_AUDIT_FAILURES_PRESERVED' and driver['failure'] is None
    assert driver['qualification'] == 'NOT_RUN'
    old_status = read('docs/design/R16-IMPLEMENTATION-STATUS.json')['currentWorkbenchJourneyRefresh']
    # The status is a locator only; its changing bytes are not a measurement binding.
    bindings.pop(str((ROOT / 'docs/design/R16-IMPLEMENTATION-STATUS.json').resolve()))
    count, parents, samples, decoded = 0, set(), [], 0
    for family, paths in driver['journeys'].items():
        assert len(paths) == 3
        previous = read(old_status['journeys'][family][0])
        original = read(previous['cases'][0]['details']['receipt'])
        original_ids = [c['id'] for c in original['cases']]
        for path in paths:
            gate, n = closure(path); checked += n
            assert gate['status'] == 'PASS' and gate['failures'] == gate['skips'] == gate['changedInputs'] == []
            details = gate['cases'][0]['details']
            raw = read(details['receipt'])
            assert raw['status'] == 'PASS' and not raw['errors']
            assert [c['id'] for c in raw['cases']] == original_ids
            assert all(c['status'] == 'PASS' for c in raw['cases'])
            count += len(raw['cases'])
        audit = read(driver['audits'][family])
        for sample in audit['samples']:
            assert tuple(sample['parent']) not in parents
            parents.add(tuple(sample['parent'])); samples.append(dict(family=family, **sample))
        assert sorted(s['dpi'] for s in audit['samples']) == [1, 1.5, 2]
    assert count == 87 and len(parents) == 9
    return dict(originalCases=count, independentParents=len(parents), checkedBindings=checked, samples=samples)


def original_auditors_and_failure():
    counts = {}
    historical = {'input': 'preserved-first-150-percent-wheel-unit-failure',
                  'scenes': 'original-owner-boundary-failure-and-source-preserved'}
    for family, path in report['audits'].items():
        audit, _ = closure(path)
        failed = [c for c in audit['cases'] if c['status'] != 'PASS']
        if family in historical:
            assert len(failed) == 1 and failed[0]['id'] == historical[family]
            normalized = re.sub('/+', '/', failed[0]['error'].replace('\\', '/'))
            assert 'studio/compiler/native-ui-backend-v2.ts' in normalized
            assert audit['status'] == 'FAIL'
        else:
            assert not failed and audit['status'] == 'PASS'
        assert len([c for c in audit['cases'] if c['id'] in report['journeys'][family] and c['status'] == 'PASS']) == 3
        counts[family] = dict(passed=sum(c['status'] == 'PASS' for c in audit['cases']),
                              historicalFailures=len(failed))
    failed, _ = closure('artifacts/engine-functional/R16/mixed-workbench-scenes-dpi-1/run-1wQhwu/result.json')
    assert failed['status'] == 'FAIL' and len(failed['failures']) == 1 and '4 !== 8' in failed['cases'][0]['error']
    assert failed['changedInputs'] == failed['skips'] == []
    raw = read('artifacts/engine-functional/r16-mixed-workbench-scenes/run-CvlyV7/failure-audio.json')
    assert raw['decodes'] == 4 and raw['liveCursors'] == 32
    return dict(auditors=counts, unchangedFailure='4 !== 8 retained; no historical PASS promotion')


def warm_identity_and_counts():
    wav_sets, audio_pairs, transitions = [], 0, 0
    for family in ['scenes', 'source']:
        for path in report['journeys'][family]:
            gate = read(path); root = Path(gate['cases'][0]['details']['receipt']).parent
            wavs = sorted((root / 'project').rglob('*.wav'))
            assert len(wavs) == 4
            wav_sets.append(sorted(sha(p) for p in wavs))
            for p in wavs: bindings[str(p)] = sha(p)
            if family == 'scenes':
                changes, audio = read(root / 'transitions.json'), read(root / 'audio-retirement.json')
                assert len(changes) == 4
                for c in changes:
                    assert c['audioBefore']['decodes'] == c['audioAfter']['decodes'] == 4
                assert audio['decodes'] == 4 and audio['starts'] == audio['stops'] == 192
                assert not audio['contexts'] and audio['liveCursors'] == 0
                audio_pairs += audio['starts']; transitions += 4
            else:
                observations = read(root / 'source-observations.json')
                assert len(observations) == 18 and all(o['audio']['decodes'] == 4 for o in observations)
                final = observations[-1]['audio']
                assert final['starts'] == final['stops'] == 224 and final['liveCursors'] == 0 and not final['contexts']
                audio_pairs += final['starts']
    assert all(group == wav_sets[0] for group in wav_sets)
    return dict(sceneTransitions=transitions, sceneAndSourceAudioPairs=audio_pairs,
                inputAudioPairs=96, combinedPairs=audio_pairs+96, nativeDecodesPerParent=4,
                distinctOriginalClips=len(wav_sets[0]),
                limitation='No new audio-file invalidation or endpoint signal measurement inferred.')


check('exact-authorized-decode-count-transform-and-original-assertions', exact_amendments)
check('all-current87-original-journeys-and-nine-parents', journeys)
check('original-auditor-verdicts-and-count-failure-preserved', original_auditors_and_failure)
check('same-four-clip-identity-warm-decodes-and-retirement', warm_identity_and_counts)
bindings[str(Path(__file__).resolve())] = sha(__file__)
result = dict(identity='r16-warm-pcm-journeys-evidence/1',
    status='PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL', cases=cases,
    qualification='NOT_RUN', hashes=bindings,
    scope='Current ordinary Studio functional journey scope. Does not accept Player144DPI,physical input,latency,GPU,memory or complete P85-01.')
(out / 'result.json').write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(output=str(out / 'result.json'), status=result['status'], cases=cases), ensure_ascii=False))
raise SystemExit(int(result['status'] != 'PASS'))
