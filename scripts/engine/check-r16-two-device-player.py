"""Inspect paired physical recordings without accepting missing-device preparation."""
from array import array
import hashlib
import json
import math
from pathlib import Path
import statistics
import sys
import tempfile
import traceback

from audio2_signal_measurement import check_gain, check_quiet_baseline, check_reference, fit_tones


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def check_sources(capture):
    trace = capture['cursorTrace']
    assert trace['kind'] == 'native-audio-cursor-trace/1' and trace['status'] == 'complete'
    assert trace['retired'] and not trace['truncated'] and not trace['clockFailed'] and trace['failure'] is None
    rows = trace['records']
    assert 480 <= len(rows) <= trace['limit'] == 4096
    assert [r['sequence'] for r in rows] == list(range(len(rows))), 'TRACE_SEQUENCE_GAP'
    assert len({(r['session'],r['execution']) for r in rows}) == 1, 'AUTHORITATIVE_SESSION_CHANGED'
    assert all(int(r['unixAfterNs']) >= int(r['unixBeforeNs']) for r in rows)
    assert all(r['stage'] in {'voice-admitted','device-start-accepted','device-stop-issued','device-batch-committed'} for r in rows)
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
    voices = ['voice:neutral-' + str(i).zfill(2) for i in range(32)]
    assert {r['voice']['id'] for r in rows if r['voice']} == set(voices), 'SEMANTIC_VOICE_SET'
    expected = {1:(0,0,True),481:(480,0,False),511:(510,0,True),541:(540,720000,True),661:(660,0,False)}
    switches = [r for r in capture['requests'] if r['request']['operation']['op'] == 'select']
    assert len(switches) == 2
    details = []
    for i, voice in enumerate(voices):
        voice_rows = [r for r in rows if r['voice'] and r['voice']['id'] == voice]
        admitted = [r for r in voice_rows if r['stage'] == 'voice-admitted']
        for tick,(anchor,units,playing) in expected.items():
            matches = [r for r in admitted if r['tick'] == tick]
            assert len(matches) == 1, 'CONTROL_ADMISSION_MISSING_OR_DUPLICATED'
            state = matches[0]['voice']
            assert state['active'] and state['clip'] == 'clip:tone-' + str(i%4)
            assert state['anchorTick'] == anchor and state['positionUnits'] == units, 'CONTROL_CLOCK'
            assert state['playSequence'] == 1 and state['playing'] is playing and state['looping']
        calls = [r for r in voice_rows if r['stage'] != 'voice-admitted']
        assert [r['stage'] for r in calls] == ['device-start-accepted','device-stop-issued'] * 5, 'OWNER_CURSOR_CALL_ORDER'
        starts,stops = calls[::2],calls[1::2]
        ranges = [(1,61,0,0),(switches[0]['beforeTick'],121,0,0),(switches[1]['beforeTick'],241,0,0),
                  (511,541,510,0),(541,661,540,720000)]
        for start,(earliest,latest,anchor,units) in zip(starts,ranges):
            state = start['voice']
            assert earliest <= start['tick'] < latest, 'OWNER_START_OUTSIDE_PHASE'
            assert state['anchorTick'] == anchor and state['positionUnits'] == units
            assert state['clip'] == 'clip:tone-' + str(i%4) and state['playSequence'] == 1 and state['playing'] and state['looping']
            frame = ((units + (start['tick']-anchor)*48000) % 2880000)//60
            assert start['sourceFrame'] == frame, 'OWNER_SOURCE_FRAME'
            before = [r for r in admitted if r['sequence'] < start['sequence'] and r['revision'] <= start['revision']]
            assert before and before[-1]['voice'] == state, 'START_WITHOUT_ADMITTED_CLOCK'
            committed = [r for r in commits if r['sequence'] > start['sequence'] and r['revision'] == start['revision'] and r['tick'] == start['tick']]
            assert committed and 1 <= committed[0]['liveVoices'] <= 32, 'START_WITHOUT_COMPLETE_OWNER_BATCH'
        stop_ranges = [(switches[0]['beforeTick'],121,'output-stop'),(switches[1]['beforeTick'],241,'output-stop'),
                       (481,511,'voice-inactive'),(541,661,'timeline-replaced'),(661,capture['lastTick']+1,'voice-inactive')]
        for stop,(earliest,latest,reason) in zip(stops,stop_ranges):
            assert earliest <= stop['tick'] < latest and stop['reason'] == reason, 'OWNER_STOP_OUTSIDE_PHASE'
        assert any(r['sequence'] > stops[-1]['sequence'] and r['liveVoices'] == 0 for r in commits), 'STOP_WITHOUT_EMPTY_OWNER_BATCH'
        details.append(dict(voice=voice,startTicks=[r['tick'] for r in starts],sourceFrames=[r['sourceFrame'] for r in starts],stopTicks=[r['tick'] for r in stops]))
    return dict(voices=details,starts=160,stops=160,originalSdkActionStarts=96,deviceSwitchStarts=64,records=len(rows),
                scope='Actual output-owner calls and source clocks; not final callback samples or exact acoustic phase.')


def check_packets(raw, samples):
    rate,channels = raw['sampleRate'],raw['channels']
    assert channels == 2 and raw['errors'] == [] and not raw['overrun']
    assert 0 < len(samples) == raw['samples'] <= rate*channels*30
    assert len(samples)%channels == 0 and all(math.isfinite(x) for x in samples)
    assert raw['packets'] and raw['prelude'] and len(raw['packets']) <= 8192
    index,previous = 0,raw['prelude'][-1]
    for packet in raw['packets']:
        assert packet['firstSample'] == index and packet['samples'] == packet['frames']*channels > 0
        assert packet['qpc100ns'] > previous['qpc100ns'] > 0 and packet['callbackQpc100ns'] > 0
        assert packet['deviceFrame'] == previous['deviceFrame'] + previous['frames'], 'PACKET_DEVICE_GAP'
        assert packet['flags'] & ~2 == 0, 'PACKET_DISCONTINUITY_OR_FLAGS'
        if packet['flags'] & 2:
            assert all(x == 0 for x in samples[index:index+packet['samples']]), 'SILENT_PACKET_NONZERO'
        index += packet['samples']
        previous = packet
    assert index == len(samples) and all(abs(x) < 1 for x in samples), 'CLIPPED_PCM_OR_SAMPLE_SEQUENCE'
    return dict(packets=len(raw['packets']),samples=index,sampleRate=rate,channels=channels)


def window(raw, samples, target_ns, seconds):
    rate,channels = raw['sampleRate'],raw['channels']
    for packet in raw['packets']:
        start_ns = packet['qpc100ns']*100
        delta = target_ns-start_ns
        frame = max(0,(delta*rate+999_999_999)//1_000_000_000)
        if frame < packet['frames']:
            actual_ns = start_ns+frame*1_000_000_000//rate
            assert 0 <= actual_ns-target_ns <= 1_000_000, 'WINDOW_ALIGNMENT'
            first = packet['firstSample']//channels + frame
            count = round(rate*seconds)
            assert (first+count)*channels <= len(samples), 'MISSING_SIGNAL_WINDOW'
            return first,count,actual_ns
    raise AssertionError('MISSING_SIGNAL_WINDOW')


def main():
    path = Path(sys.argv[1]).resolve()
    capture = json.loads(path.read_text(encoding='utf8'))
    out = Path(tempfile.mkdtemp(prefix='analysis-', dir=path.parent))
    report = dict(identity='r16-two-device-player-journey/1',status='FAIL',scope='PAIRED_ENDPOINT_SWITCH_AND_ORIGINAL_SDK_SIGNALS',
                  cases=[],failures=[],skips=[],changedInputs=[],qualification='NOT_RUN',physicalJourney='NOT_ACCEPTED',hashes={str(path):sha(path)})

    def case(name, function):
        try:
            details = function()
            report['cases'].append(dict(id=name,status='PASS',details=details))
            return details
        except Exception:
            report['cases'].append(dict(id=name,status='FAIL',error=traceback.format_exc()))
            report['failures'].append(name)
            return None

    try:
        for field in ('hashes','artifactHashes'):
            for item,expected in capture[field].items():
                assert sha(item) == expected, 'CHANGED_INPUT: ' + item
                report['hashes'][item] = expected
        report['hashes'][str(Path(__file__).resolve())] = sha(__file__)
        assert capture['status'] == 'CAPTURED_NOT_QUALIFIED', 'REAL_TWO_ENDPOINT_CAPTURE_REQUIRED'
        assert not capture['changedInputs'] and not capture['skips'] and not capture['failures'] and not capture['readerErrors']
        assert capture['playerLaunched'] and capture['observerStreamsStarted'] == 4
        assert capture['playerExit'] == 0 and capture['observerExits'] == dict(default=0,other=0)
        assert capture['lastTick'] >= 700
        before,after = capture['inventory'],capture['terminalInventory']
        requests = [r for r in capture['requests'] if r['request']['operation']['op'] == 'select']

        def controls():
            ids = capture['nativeRoleIds']
            assert len(set(ids.values())) == 2 and len(requests) == 2
            assert [before['generation'],*[r['reply']['generation'] for r in requests],after['generation']] == [1,2,3,3]
            assert before['selected'] == after['selected'] == ids['default']
            for request,role,earliest,latest in zip(requests,['other','default'],[90,210],[121,241]):
                reply = request['reply']
                assert request['request']['operation'] == dict(op='select',device=ids[role])
                assert reply['error'] is None and reply['status'] == 'ready' and reply['selected'] == ids[role]
                assert earliest <= request['beforeTick'] <= request['afterTick'] < latest
                assert request['beforeQpc100ns'] <= request['afterQpc100ns']
            snapshots = [before,*[r['reply'] for r in requests],after]
            assert all(s['hostSession'] == before['hostSession'] and s['devices'] == before['devices'] and
                       s['inventoryRevision'] == before['inventoryRevision'] and s['status'] == 'ready' for s in snapshots)
            devices = [d for d in before['devices'] if d['available']]
            assert len(devices) == 2 and {d['id'] for d in devices} == set(ids.values())
            assert [d['id'] for d in devices if d['isDefault']] == [ids['default']]
            ready = capture['observerReady']
            assert len({r['endpointIdentity'] for r in ready.values()}) == 2
            for role,r in ready.items():
                assert r['role'] == role and r['endpointCount'] == 2 and r['inventory'] == capture['actualInventory']['inventory']
                assert r['discontinuityFlags'] == 'RAW_WASAPI_GETBUFFER' and r['format'] == 'f32le'
                member = [d for d in r['inventory'] if d['id'] == r['endpointIdentity']]
                assert len(member) == 1 and member[0]['isDefault'] == (role == 'default')
            return dict(deviceGenerations=[1,2,3],selectedJourney=['default','other','default'],noLabelSelection=True)

        case('real-A-to-B-to-A-device-replies',controls)
        case('mapped-original-semantic-source-clocks-and-ownership',lambda:check_sources(capture))
        traces = []
        for line in (path.parent/'player-stderr.jsonl').read_text(encoding='utf8').splitlines():
            try:
                row = json.loads(line)
            except ValueError:
                continue
            if row.get('stage') == 'inputs-committed':
                traces.append(row)

        def clocks():
            assert [t['tick'] for t in traces] == list(range(1,capture['lastTick']+1)), 'COMMIT_TRACE_GAP'
            bridges = capture['clockBridges']
            assert len(bridges) >= 3
            offsets = [(int(b['unixBeforeNs'])+int(b['unixAfterNs']))//2-b['qpc100ns']*100 for b in bridges]
            widths = [int(b['unixAfterNs'])-int(b['unixBeforeNs']) for b in bridges]
            widths += [int(t['clockBridge']['unixAfterNs'])-int(t['clockBridge']['unixBeforeNs']) for t in traces]
            assert min(widths) >= 0 and max(widths) <= 1_000_000 and max(offsets)-min(offsets) <= 1_000_000, 'CLOCK_ALIGNMENT_AMBIGUOUS'
            return dict(medianOffsetNs=int(statistics.median_low(offsets)),offsetSpreadNs=max(offsets)-min(offsets),maxBracketWidthNs=max(widths))

        alignment = case('original-independent-clock-alignment',clocks)
        assert alignment, 'ORIGINAL_SIGNAL_CLOCK_FAILURE'
        offset = alignment['medianOffsetNs']
        def commit_ns(tick):
            b = traces[tick-1]['clockBridge']
            return (int(b['unixBeforeNs'])+int(b['unixAfterNs']))//2-offset

        endpoints = {}
        for role in ('default','other'):
            raw = json.loads((path.parent/role/'capture.json').read_text(encoding='utf8'))
            samples = array('f')
            samples.frombytes((path.parent/role/'capture.f32le').read_bytes())
            if sys.byteorder != 'little':
                samples.byteswap()
            valid = case(role+'-original-raw-packet-integrity',lambda:check_packets(raw,samples))
            assert valid
            assert raw['sampleRate'] == capture['observerReady'][role]['sampleRate'] and raw['channels'] == 2
            endpoints[role] = raw,samples

        def quiet(role,postclose=False):
            raw,samples = endpoints[role]
            target = capture['closeCompletedQpc100ns']*100+25_000_000 if postclose else raw['packets'][0]['qpc100ns']*100
            first,count,actual = window(raw,samples,target,.5)
            if not postclose:
                assert actual+500_000_000 < capture['launchQpc100ns']*100, 'BASELINE_OVERLAPS_PLAYER'
            selected = samples[first*2:(first+count)*2]
            return dict(rms=check_quiet_baseline(selected,raw['sampleRate'],2),windowQpcNs=actual,frames=count)

        for role in endpoints:
            case(role+'-prelaunch-half-second-quiet',lambda:quiet(role))
            case(role+'-postclose-half-second-quiet',lambda:quiet(role,True))
        switch_markers = [m for m in capture['markers'] if m['kind'] == 'switch']
        assert [m['name'] for m in switch_markers] == ['switch-other','switch-default']
        references = {}
        def measure(role,target):
            raw,samples = endpoints[role]
            first,count,actual = window(raw,samples,target,.25)
            return fit_tones(samples,raw['sampleRate'],2,first,count),actual

        reference_targets = dict(default=commit_ns(61)+200_000_000,other=switch_markers[0]['qpc100ns']*100+200_000_000)
        for role,target in reference_targets.items():
            def reference():
                measured,actual = measure(role,target)
                boundary = requests[0]['beforeQpc100ns']*100 if role == 'default' else commit_ns(121)
                assert actual+250_000_000 < boundary, 'REFERENCE_CROSSES_NEXT_ACTION'
                check_reference(measured)
                references[role] = measured
                return dict(signal=measured,windowQpcNs=actual)
            case(role+'-four-tone-stereo-reference',reference)
        assert len(references) == 2, 'TWO_ACTUAL_REFERENCES_REQUIRED'
        stages = [(60,'initial-reference',[1,1,1,1]),(120,'effects-half',[1,.5,1,.5]),(180,'effects-muted',[1,0,1,0]),
                  (240,'effects-restored',[1,1,1,1]),(300,'distance-half',[1,.5,1,.5]),(360,'distance-zero',[1,0,1,0]),
                  (420,'distance-near',[1,1,1,1]),(480,'paused',[0,0,0,0]),(510,'resumed',[1,1,1,1]),
                  (540,'post-seek-gain-only',[1,1,1,1]),(600,'master-half-once',[.5,.5,.5,.5]),(660,'stopped',[0,0,0,0])]
        boundaries = [commit_ns(t+1) for t,_,_ in stages] + [r['beforeQpc100ns']*100 for r in requests]
        boundaries += [capture['closeQpc100ns']*100]
        for tick,name,expected in stages:
            target = commit_ns(tick+1)+200_000_000
            selected_role = 'other' if tick in (120,180) else 'default'
            def stage():
                details = {}
                for role in endpoints:
                    measured,actual = measure(role,target)
                    assert actual+250_000_000 < min(b for b in boundaries if b > target), 'WINDOW_CROSSES_NEXT_ACTION'
                    gains = check_gain(references[role],measured,expected if role == selected_role else [0,0,0,0])
                    details[role] = dict(signal=measured,gainRatios=gains,windowQpcNs=actual,selected=role==selected_role)
                return details
            case(name,stage)
        for marker,role,expected,next_tick in zip(switch_markers,['other','default'],[[1,1,1,1],[1,0,1,0]],[121,241]):
            def switched():
                target = marker['qpc100ns']*100+200_000_000
                details = {}
                for endpoint in endpoints:
                    measured,actual = measure(endpoint,target)
                    assert actual+250_000_000 < commit_ns(next_tick), 'SWITCH_WINDOW_CROSSES_NEXT_ACTION'
                    ratios = check_gain(references[endpoint],measured,expected if endpoint == role else [0,0,0,0])
                    details[endpoint] = dict(gainRatios=ratios,signal=measured,windowQpcNs=actual)
                return details
            case(marker['name']+'-selected-tones-and-old-endpoint-silence',switched)
        report['status'] = 'PASS' if not report['failures'] else 'FAIL'
        if report['status'] == 'PASS':
            report['physicalJourney'] = 'PASS_ORDINARY_PLAYER_TWO_ENDPOINT_SWITCH_SCOPE_ONLY'
    except Exception:
        report['error'] = traceback.format_exc()
        report['failures'].append('admission-or-required-observation')
        if capture['status'] != 'CAPTURED_NOT_QUALIFIED':
            report['physicalJourney'] = 'NOT_RUN' if not capture.get('playerLaunched') else 'ATTEMPTED_INCOMPLETE'
    (out/'result.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print(json.dumps(dict(status=report['status'],path=str(out/'result.json'),cases=len(report['cases']),physicalJourney=report['physicalJourney'])))
    return 0 if report['status'] == 'PASS' else 1


if __name__ == '__main__':
    raise SystemExit(main())
