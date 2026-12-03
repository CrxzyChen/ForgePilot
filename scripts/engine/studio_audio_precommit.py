"""Validate actual native request/receipt bounds against renderer publications."""
import json


def interval(value):
    assert value['kind'] == 'single-Date.now-sample-1ms-quantization'
    low, high = int(value['unixBeforeNs']), int(value['unixAfterNs'])
    assert low > 0 and high - low == 1_000_000, 'CLOCK_QUANTIZATION'
    return low, high


def check_wire(observers, capture):
    assert len(observers) == 1, 'NATIVE_PROCESS_COUNT'
    o = observers[0]
    assert o['version'] == 'native-precommit-observer/1' and o['pid'] > 0
    assert o['closed'] and not o['overflow'] and not o['errors'], 'OBSERVER_INCOMPLETE'
    requests, replies = o['requests'], o['replies']
    assert 701 <= len(requests) == len(replies) <= 2048, 'WIRE_FRAME_COUNT'
    assert sum(len(r['frame'].encode('utf8')) for r in requests + replies) == o['bytes'] <= 32*1024*1024
    pubs = capture['final']['publications']
    assert [p['tick'] for p in pubs] == list(range(1, capture['lastTick']+1))
    source = pubs[0]['audio']['snapshot']['payload']['source']
    session = pubs[0]['session']; revision = pubs[0]['audio']['snapshot']['revision']
    bindings = {r['id']: r['key'] for group in ['voices', 'buses'] for r in source[group]}
    bounds = {}; components = {}; next_tick = 0; sequence = 0; last_request = 0
    for i, (sent, received) in enumerate(zip(requests, replies)):
        assert sent['index'] == received['index'] == i
        lower, upper = interval(sent['clock']); reply_low, reply_high = interval(received['clock'])
        assert last_request <= lower <= reply_low, 'WIRE_CLOCK_ORDER'
        last_request = lower
        request, reply = json.loads(sent['frame']), json.loads(received['frame'])
        assert request['protocol'] == 'native-session/6' and reply['ok'] is True
        cmd = request['command']; result = reply['result']
        if i == 0:
            assert cmd['op'] == 'open' and result['session'] == session and result['revision'] == revision
            assert result['tick'] == 0
            # The accepted open command owns initial component values. The open
            # reply supplies effective active flags; later Tick records are deltas.
            for key, value in cmd['components']:
                components[(key['object'], key['component'])] = [key['object'], key['component'],
                    value['component_type'], result['object_metadata'][key['object']]['effective']['enabled'], value['value']]
            continue
        assert cmd['op'] == 'advance', 'UNEXPECTED_WIRE_OPERATION'
        q = cmd['request']
        assert q['protocol'] == result['protocol'] == 'native-session/6'
        assert q['session'] == result['session'] == session and q['revision'] == result['revision'] == revision
        assert q['sequence'] == result['sequence'] == sequence, 'WIRE_SEQUENCE'
        assert q['expected_tick'] == result['start_tick'] == next_tick, 'WIRE_START_TICK'
        assert q['ticks'] == len(q['inputs']) == len(result['ticks']) == 1, 'JOURNEY_BATCH_CHANGED'
        assert result['next_tick'] == next_tick + 1 and result['failure'] is None, 'UNCOMMITTED_TICK'
        assert result.get('persistence_yield') is None
        committed = result['ticks'][0]
        assert committed['world']['tick'] == next_tick + 1
        components.update({(r[0], r[1]): r for r in committed['world']['components']})
        pub = pubs[next_tick]
        assert pub['session'] == session and pub['generation'] == 1
        _, pub_upper = interval(pub['clockBridge'])
        assert reply_low <= pub_upper, 'PUBLICATION_BEFORE_RECEIPT'
        if pub.get('audio'):
            audio = pub['audio']; snap = audio['snapshot']
            assert audio['kind'] in ['replace', 'delta', 'reuse']
            assert snap['session'] == session and snap['revision'] == revision and snap['tick'] == next_tick + 1
            payload = snap['payload'] if audio['kind'] == 'replace' else audio
            for group in ([] if audio['kind'] == 'reuse' else ['voices', 'buses', 'emitters']):
                for row in payload[group]:
                    key = bindings[row['id']] if group != 'emitters' else row['key']
                    native = components[(key['object'], key['component'])]
                    assert native[3] == row['active'] and native[4] == row['state'], 'WIRE_AUDIO_STATE_MISMATCH'
            if payload.get('listener'):
                row = payload['listener']; key = row['key']; native = components[(key['object'], key['component'])]
                assert native[3] == row['active'] and native[4] == row['state'], 'WIRE_LISTENER_STATE_MISMATCH'
        bounds[next_tick] = {'actionTick': next_tick, 'committedTick': next_tick+1,
                             'sequence': sequence, 'requestClock': sent['clock'],
                             'responseClock': received['clock'], 'wireIndex': i}
        next_tick += 1; sequence += 1
    assert next_tick == capture['lastTick'] >= 700, 'MISSING_COMMITTED_TICKS'
    return bounds
