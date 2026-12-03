"""Ordinary Player semantic admission and real output-owner cursor evidence."""


def check_controls(capture, *, lifecycle_v2=False):
    trace = capture['cursorTrace']
    assert trace['kind'] == 'native-audio-cursor-trace/1' and trace['status'] == 'complete'
    assert trace['retired'] and not trace['truncated'] and not trace['clockFailed'] and trace['failure'] is None
    before, after = capture['inventory'], capture['terminalInventory']
    assert before['generation'] == after['generation'] == 1, 'DEVICE_GENERATION_CHANGED'
    assert before['hostSession'] == after['hostSession'] and before['selected'] == after['selected']
    assert before['status'] == after['status'] == 'ready'
    rows = trace['records']
    assert isinstance(lifecycle_v2, bool), 'UNKNOWN_CAPACITY_SELECTION'
    assert 192 <= len(rows) <= trace['limit'] == (4096 if lifecycle_v2 else 2048)
    assert [r['sequence'] for r in rows] == list(range(len(rows))), 'TRACE_SEQUENCE_GAP'
    assert len({(r['session'], r['execution']) for r in rows}) == 1, 'AUTHORITATIVE_SESSION_CHANGED'
    assert all(int(r['unixAfterNs']) >= int(r['unixBeforeNs']) for r in rows)
    stages = {'voice-admitted', 'device-start-accepted', 'device-stop-issued', 'device-batch-committed'}
    assert all(r['stage'] in stages for r in rows)
    active = set()
    for row in rows:
        if row['stage'] == 'device-start-accepted':
            voice = row['voice']['id']
            assert voice not in active, 'DUPLICATE_LIVE_CURSOR'
            active.add(voice)
        elif row['stage'] == 'device-stop-issued':
            voice = row['voice']['id']
            assert voice in active, 'STOP_WITHOUT_LIVE_CURSOR'
            active.remove(voice)
        elif row['stage'] == 'device-batch-committed':
            assert row['liveVoices'] == len(active), 'OWNER_BATCH_MEMBERSHIP'
    assert not active, 'CURSORS_REMAIN_AFTER_RETIREMENT'
    commits = [r for r in rows if r['stage'] == 'device-batch-committed']
    expected = {1: (0, 0, True), 481: (480, 0, False), 511: (510, 0, True),
                541: (540, 720000, True), 661: (660, 0, False)}
    voices = ['voice:neutral-' + str(i).zfill(2) for i in range(32)]
    assert {r['voice']['id'] for r in rows if r['voice']} == set(voices), 'SEMANTIC_VOICE_SET'
    details = []
    for i, voice in enumerate(voices):
        voice_rows = [r for r in rows if r['voice'] and r['voice']['id'] == voice]
        admitted = [r for r in voice_rows if r['stage'] == 'voice-admitted']
        for tick, (anchor, units, playing) in expected.items():
            matches = [r for r in admitted if r['tick'] == tick]
            assert len(matches) == 1, 'CONTROL_ADMISSION_MISSING_OR_DUPLICATED'
            state = matches[0]['voice']
            assert state['active'] and state['clip'] == 'clip:tone-' + str(i % 4)
            assert state['anchorTick'] == anchor and state['positionUnits'] == units, 'CONTROL_CLOCK'
            assert state['playSequence'] == 1 and state['playing'] is playing and state['looping']
        calls = [r for r in voice_rows if r['stage'] != 'voice-admitted']
        assert [r['stage'] for r in calls] == ['device-start-accepted', 'device-stop-issued'] * 3, 'OWNER_CURSOR_CALL_ORDER'
        starts, stops = calls[::2], calls[1::2]
        for start, (earliest, latest, anchor, units) in zip(starts, [(1, 61, 0, 0), (511, 541, 510, 0), (541, 661, 540, 720000)]):
            state = start['voice']
            assert earliest <= start['tick'] < latest, 'OWNER_START_OUTSIDE_PHASE'
            assert state['anchorTick'] == anchor and state['positionUnits'] == units
            assert state['clip'] == 'clip:tone-' + str(i % 4) and state['playSequence'] == 1 and state['playing'] and state['looping']
            frame = ((units + (start['tick'] - anchor) * 48000) % 2880000) // 60
            assert start['sourceFrame'] == frame, 'OWNER_SOURCE_FRAME'
            admitted_before = [r for r in admitted if r['sequence'] < start['sequence'] and r['revision'] <= start['revision']]
            assert admitted_before and admitted_before[-1]['voice'] == state, 'START_WITHOUT_ADMITTED_CLOCK'
            committed = [r for r in commits if r['sequence'] > start['sequence'] and r['revision'] == start['revision'] and r['tick'] == start['tick']]
            assert committed and 1 <= committed[0]['liveVoices'] <= 32, 'START_WITHOUT_COMPLETE_OWNER_BATCH'
        for stop, (earliest, latest, reason) in zip(stops, [(481, 511, 'voice-inactive'), (541, 661, 'timeline-replaced'), (661, capture['lastTick'] + 1, 'voice-inactive')]):
            assert earliest <= stop['tick'] < latest and stop['reason'] == reason, 'OWNER_STOP_OUTSIDE_PHASE'
        assert any(r['sequence'] > stops[-1]['sequence'] and r['liveVoices'] == 0 for r in commits), 'STOP_WITHOUT_EMPTY_OWNER_BATCH'
        details.append({'voice': voice, 'startTicks': [r['tick'] for r in starts], 'sourceFrames': [r['sourceFrame'] for r in starts], 'stopTicks': [r['tick'] for r in stops]})
    return {'voices': details, 'starts': 96, 'stops': 96, 'deviceGeneration': 1, 'records': len(rows),
            'scope': 'Successful actual output-owner calls and committed batches; not callback consumption, acoustic phase or transition deadline.'}
