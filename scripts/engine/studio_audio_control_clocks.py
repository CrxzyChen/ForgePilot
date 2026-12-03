"""R16 public semantic audio clocks and transparent source-call observations."""
import math


def check_controls(capture):
    final = capture['final']
    rows = final['publications']
    assert len({(r['session'], r['generation']) for r in rows}) == 1, 'SESSION_GENERATION_CHANGED'
    assert final['starts'] == final['stops'] == 96 and final['decodes'] == 4
    assert len(final['contexts']) == 1 and final['contexts'][0]['state'] == 'closed'
    assert not final['overflow']
    expected = {1: (0, 0, True), 481: (480, 0, False), 511: (510, 0, True),
                541: (540, 720000, True), 661: (660, 0, False)}
    for tick, (anchor, position, playing) in expected.items():
        selected = [r for r in rows if r['tick'] == tick]
        assert len(selected) == 1, 'PUBLICATION_MISSING_OR_DUPLICATED'
        audio = selected[0]['audio']
        assert audio['snapshot']['tick'] == tick
        assert audio['snapshot']['session'] == selected[0]['session']
        assert audio['kind'] == ('replace' if tick == 1 else 'delta')
        voices = audio['snapshot']['payload']['voices'] if tick == 1 else audio['voices']
        assert len(voices) == 32 and len({v['id'] for v in voices}) == 32, 'SEMANTIC_VOICE_SET'
        by_id = {v['id']: v for v in voices}
        for i in range(32):
            key = 'voice:neutral-' + str(i).zfill(2)
            row = by_id[key]
            assert row['active']
            state = row['state']
            assert state['voiceId'] == key and state['clipId'] == 'clip:tone-' + str(i % 4)
            assert state['busId'] == ('bus:effects' if i % 2 else 'bus:master')
            assert state['anchorTick'] == anchor and state['positionUnits'] == position, 'AUTHORITATIVE_CONTROL_CLOCK'
            assert state['playing'] is playing and state['playSequence'] == 1, 'CONTROL_SEQUENCE'
            assert state['loop'] is True and state['volume'] == .025
    events = final['events']
    calls = [e for e in events if e['op'] in ('start', 'stop')]
    assert len(calls) == 192, 'SOURCE_CALL_COUNT'
    phases = [calls[:32], calls[32:64], calls[64:96], calls[96:160], calls[160:]]
    for phase, count, tick, operations in zip(phases, [32, 32, 32, 64, 32], [None, 481, 511, 541, 661],
                                              [['start'] * 32, ['stop'] * 32, ['start'] * 32, ['stop', 'start'] * 32, ['stop'] * 32]):
        assert len(phase) == count and [e['op'] for e in phase] == operations, 'SOURCE_CALL_ORDER'
        for event in phase:
            observed = event['observedTick']
            assert observed == tick if tick else 1 <= observed < 61, 'SOURCE_CALL_TICK'
            if event['op'] == 'start':
                anchor, position, _ = expected[{None: 1, 511: 511, 541: 541}[tick]]
                offset = ((position + (observed - anchor) * 48000) % 2880000) / 2880000
                args = event['args']
                assert len(args) == 2 and args[0] == 0 and math.isfinite(args[1])
                assert abs(args[1] - offset) <= 1 / 48000, 'SOURCE_OFFSET_CLOCK'
                assert event['frames'] == event['rate'] == 48000
    lifecycle = [e['op'] for e in events if e['op'].startswith('context-')]
    assert lifecycle == ['context-create', 'context-close-begin', 'context-closed']
    assert events[-2]['op'] == 'context-close-begin' and events[-1]['op'] == 'context-closed'
    return {'semanticVoices': 32, 'publications': list(expected), 'sourceStarts': 96, 'sourceStops': 96,
            'seekFrame': 12000, 'sourceSeekOffsetIncludesCommittedTick': True,
            'scope': 'Public semantic control clocks and aggregate source calls; per-voice native cursor identity not exposed.'}
