"""Normal Player16 scene replacement, with the owned-window primitives of the
original input journey. Only its definitions are loaded; its test entry is not.
The original input suite and assertions remain unchanged and separately run.
"""
from pathlib import Path
import os
import hashlib
helper = Path(__file__).with_name('check-r16-mixed-player-input-window.py')
definitions, entry = helper.read_text(encoding='utf-8').split('\ntry:\n', 1)
assert entry.startswith("    with (root / 'stdout.txt').open")
exec(compile(definitions, str(helper), 'exec'))
report['scope'] = 'Current Release mixed UI200/audio32 Player16, SDK scene requests, same owned PID+birth, actualDPI1, posted input and composed pixels. Not physical input, other-DPI or30cycle qualification.'
report['transitions'] = []
mode = os.environ.get('R16_SCENE_JOURNEY_MODE', 'normal')
assert mode in ['image-changed', 'image-missing']
restore_image = None


def settle():
    before = sum(r.get('stage') == 'present-submitted' for r in trace())
    wait(lambda: sum(r.get('stage') == 'present-submitted' for r in trace()) >= before + 4)


def image_pixels():
    return [pixel(x, y) for x, y in [(62, 594), (74, 594), (62, 606), (74, 606)]]


main_pixels = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 255]]
next_pixels = [[255, 0, 255]] * 4


def transition(keycode, action, colors, name):
    # SDK is authoritative; image bytes are rendered by the ordinary Player.
    check(name + '-request', lambda: key(keycode, True), [[action, 1]])
    wait(lambda: image_pixels() == colors, 15)
    before=sum(r['stage']=='inputs-committed' for r in trace())
    wait(lambda:sum(r['stage']=='inputs-committed' for r in trace())>=before+120,15)
    report['inventories'].append(inventory(report['inventories'][-1],name))
    settle()
    check(name + '-old-trigger-release', lambda: key(keycode, False), [])
    capture(name)
    report['transitions'].append({'name': name, 'colors': image_pixels(), 'pid': child.pid, 'birthFiletime100ns': report['birthFiletime100ns'], 'sequence': trace()[-1]['sequence']})


try:
    with (root / 'stdout.txt').open('w', encoding='utf-8') as stdout, (root / 'stderr.txt').open('w', encoding='utf-8') as stderr:
        args=[binary,'--package',package,'--native-window-input-trace']
        args+=['--native-audio-cursor-trace']
        child = subprocess.Popen(args, stdin=subprocess.PIPE, stdout=stdout, stderr=stderr, cwd=root)
        report['pid'] = child.pid
        hwnd = wait(window, 15)
        report['hwnd'] = int(hwnd)
        owned()
        assert user.SetWindowPos(hwnd, wintypes.HWND(-1), 0, 0, 0, 0, 0x01 | 0x02 | 0x10)
        wait(lambda: tick() >= 120, 15)
        report['dpi'] = user.GetDpiForWindow(hwnd) / 96
        assert report['dpi'] == 1
        rect = wintypes.RECT()
        assert user.GetClientRect(hwnd, ctypes.byref(rect))
        report['clientPhysical'] = [rect.right, rect.bottom]
        assert report['clientPhysical'] == [1280, 720]
        wait(lambda: image_pixels() == main_pixels)
        capture('initial-main')
        if mode=='normal':
            attached=wait(lambda:next((r for r in device_rows() if r['requestId']=='device:attached'),None))
            report['inventories']=[inventory(attached,'initial')]
        if mode == 'normal':
            check('main-click', lambda: click(100, 116), [['ui:main', 1]])
            check('hold-pointer-in-main', lambda: pointer(100, 116, True), [])
            transition(78, 'scene:next', next_pixels, 'pointer-main-to-next')
            check('old-pointer-release-cannot-activate-next', lambda: pointer(100, 116, False), [])
            check('next-click', lambda: click(100, 116), [['ui:next', 1]])
            check('hold-enter-in-next', lambda: key(13, True), [])
            transition(66, 'scene:main', main_pixels, 'enter-next-to-main')
            check('old-enter-release-cannot-activate-main', lambda: key(13, False), [])
            check('new-main-click', lambda: click(100, 116), [['ui:main', 1]])
            check('hold-space-in-main', lambda: key(32, True), [])
            transition(78, 'scene:next', next_pixels, 'space-main-to-next')
            check('old-space-release-cannot-activate-next', lambda: key(32, False), [])
            check('new-next-tab', lambda: press(9), [])
            check('new-next-enter', lambda: press(13), [['ui:next', 1]])
            transition(66, 'scene:main', main_pixels, 'return-main')
            check('returned-main-tab', lambda: press(9), [])
            check('returned-main-space', lambda: press(32), [['ui:main', 1]])
            capture('final-main')
            report['inventories'].append(inventory(report['inventories'][-1],'final'))
            assert len(report['inventories'])==6
            assert {r['generation'] for r in report['inventories']}=={1}
            assert len({(r['hostSession'],r['selected']) for r in report['inventories']})==1
            post(0x10)
            child.wait(timeout=5)
            assert child.returncode == 0
        else:
            image_path = (Path(package).parent / 'assets/alternate-ui.png').resolve()
            assert image_path.is_relative_to(Path(package).parent.resolve())
            restore_image = (image_path, image_path.read_bytes())
            report['mutation'] = {'mode': mode, 'path': str(image_path), 'beforeSha256': hashlib.sha256(restore_image[1]).hexdigest()}
            if mode == 'image-changed':
                image_path.write_bytes((Path(package).parent / 'assets/neutral-ui.png').read_bytes())
                report['mutation']['afterSha256'] = hashlib.sha256(image_path.read_bytes()).hexdigest()
                assert report['mutation']['beforeSha256'] != report['mutation']['afterSha256']
            else:
                image_path.unlink()
                assert not image_path.exists()
            press(78)
            child.wait(timeout=12)
            report['expectedFailureExit'] = child.returncode
            assert child.returncode == 1
    if mode == 'normal':
        outputs=[json.loads(line) for line in (root/'stdout.txt').read_text(encoding='utf8').splitlines()]
        report['close']=next(r for r in outputs if r.get('kind')=='ai-game-player/native-close-probe')
        audio=next(r for r in outputs if r.get('kind')=='native-audio-cursor-trace/1');report['audio']=audio
        assert audio['status']=='complete' and audio['retired'] and not audio['truncated'] and not audio['clockFailed'] and audio['failure'] is None
        starts=[r for r in audio['records'] if r['stage']=='device-start-accepted'];stops=[r for r in audio['records'] if r['stage']=='device-stop-issued']
        assert len(starts)==len(stops)==160
        sessions=list(dict.fromkeys(r['session'] for r in starts));assert len(sessions)==5
        expected={'voice:neutral-'+str(i).zfill(2) for i in range(32)}
        for session in sessions:
            assert {r['voice']['id'] for r in starts if r['session']==session}==expected
            assert {r['voice']['id'] for r in stops if r['session']==session}==expected
        live=set();retired=set();active=None
        for row in audio['records']:
            if row['stage']=='device-start-accepted':
                if row['session']!=active:
                    assert not live and row['session'] not in retired
                    if active:retired.add(active)
                    active=row['session']
                key=(row['session'],row['voice']['id']);assert key not in live;live.add(key)
            elif row['stage']=='device-stop-issued':
                key=(row['session'],row['voice']['id']);assert key in live;live.remove(key)
        assert not live
        assert report['close']['ok'] and report['close']['close']['status'] == 'completed'
        retired = report['close']['close']['nativeUiRetirement']
        assert retired['status'] == 'completed' and retired['after']['closed']
        assert retired['after']['glyphResidency'] == {'entries': 0, 'leasedEntries': 0, 'payloadBytes': 0}
        nodes = {n['id']: n for n in retired['before']['retained']}
        assert nodes['title']['text'] == '主场景 · 图像与输入'
        assert nodes['row-000']['text'] == '主场触发1', nodes['row-000']
        assert retired['before']['activated'] == 1
        report['cases'].append({'id': 'fresh-returned-main-source-SDK-counter-and-terminal-retirement', 'status': 'PASS', 'text': nodes['row-000']['text']})
    else:
        ended = [r for r in trace() if r.get('stage') == 'window-loop-ended']
        assert len(ended) == 1
        code = 'NATIVE_UI_IMAGE_CHANGED' if mode == 'image-changed' else 'NATIVE_UI_IMAGE_MISSING'
        report['terminal'] = ended[0]['details']
        assert report['terminal']['failure'] == 'native simulation failed: ' + code, report['terminal']['failure']
        retired = report['terminal']['nativeUiRetirement']
        assert retired['status'] == 'completed'
        assert retired['after']['glyphResidency'] == {'entries': 0, 'leasedEntries': 0, 'payloadBytes': 0}
        assert any(n['id'] == 'title' and n['text'] == '主场景 · 图像与输入' for n in retired['before']['retained'])
        outputs=[json.loads(s) for s in (root/'stdout.txt').read_text(encoding='utf8').splitlines()]
        assert len(outputs)==1 and outputs[0]['kind']=='native-audio-cursor-trace/1'
        audio=outputs[0];report['audio']=audio
        assert audio['status']=='incomplete' and audio['retired'] and not audio['truncated'] and not audio['clockFailed']
        assert audio['failure']==report['terminal']['failure']
        starts=[x for x in audio['records'] if x['stage']=='device-start-accepted'];stops=[x for x in audio['records'] if x['stage']=='device-stop-issued']
        expected={'voice:neutral-'+str(i).zfill(2) for i in range(32)}
        assert len(starts)==len(stops)==32
        assert {x['voice']['id'] for x in starts}=={x['voice']['id'] for x in stops}==expected
        assert len({x['session'] for x in starts+stops})==1
        assert max(x['tick'] for x in starts)<=120
        request=next(x for x in trace() if x['stage']=='input-decision' and x['details']['action']=='scene:next')
        assert all(int(x['unixBeforeNs'])>=int(request['clockBridge']['unixBeforeNs']) for x in stops)
        assert max(x['sequence'] for x in starts)<min(x['sequence'] for x in stops)
        report['cases'].append({'id': 'supplemental-image-failure-retires-audio-and-preserves-failed-session', 'status': 'PASS', 'code': code, 'exit': child.returncode})
    report['status'] = 'PASS'
except Exception:
    report['failures'].append(traceback.format_exc())
finally:
    if child and child.poll() is None:
        try:
            owned()
            user.PostMessageW(hwnd, 0x10, 0, 0)
            child.wait(timeout=5)
            report['failureClose'] = json.loads((root / 'stdout.txt').read_text(encoding='utf-8'))
        except Exception:
            if child.poll() is None:
                child.kill()
                child.wait(timeout=3)
    if restore_image:
        restore_image[0].write_bytes(restore_image[1])
        report['mutation']['restoredSha256'] = hashlib.sha256(restore_image[0].read_bytes()).hexdigest()
        assert report['mutation']['restoredSha256'] == report['mutation']['beforeSha256']
    report['trace'] = trace()
    (root / 'result.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
print(json.dumps({key: report[key] for key in ['status', 'scope', 'failures']}))
sys.exit(0 if report['status'] == 'PASS' else 1)
