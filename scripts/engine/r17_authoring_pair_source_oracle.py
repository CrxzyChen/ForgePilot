"""Independent fixed-fixture checks of durable source records, not IPC replies."""
import base64
import copy
import hashlib
import json

SCENE = 'scenes/main.game.json'
NAV = 'assets/navigation/neutral.nav.json'


def digest(text):
    return hashlib.sha256(text.encode('utf8')).hexdigest()


def approval_hash(stored):
    # Fixed fixture keys use the same ordering under ordinal/locale comparison.
    payload = {'reviewProtocol': stored['reviewProtocol'], 'changeId': stored['id'], 'baseFingerprint': stored['baseFingerprint'], 'operations': stored['operations'], 'files': [{k: f[k] for k in ['path', 'beforeHash', 'afterHash']} for f in stored['files']]}
    return digest(json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(',', ':')))


def verify_stored_transition(transaction, preset, texts, stored, receipt):
    """Check persisted bytes, approval and intended edit; return new source texts."""
    cycle, slot = transaction['cycle'], transaction['slot']
    assert preset in ['2d', '3d', 'mixed'] and cycle in range(3) and slot in range(8)
    dim = 2 if preset == '2d' else 3

    def vector(value):
        return dict(zip(['x', 'y', 'z'][:dim], [value] * dim))

    def update(object_id, component_id, data):
        return {'command': 'scene.component.update', 'input': {'scene': SCENE, 'objectId': object_id, 'componentId': component_id, 'data': data}}

    if slot == 0:
        expected = {'command': 'prefab.create', 'input': {'scene': SCENE, 'objectId': 'fixture:root', 'name': 'Neutral', 'path': f'prefabs/neutral-cycle-{cycle + 1}.prefab.json'}}
    elif slot == 1:
        expected = update('fixture:root', 'fixture:transform', {'position': vector(cycle + 1)})
    elif slot == 2:
        expected = update('fixture:body', 'fixture:rigidbody', {'velocity': vector([.25, .5, .75][cycle])})
    elif slot == 3 and dim == 2:
        expected = update('fixture:paint', 'fixture:shape', {'size': vector([10, 12, 14][cycle])})
    elif slot == 3:
        nav = json.loads(texts[NAV])
        nav['agents'][0]['speed'] = cycle + 1
        content = transaction['op']['input']['content']
        assert json.loads(content) == nav
        expected = {'command': 'project.file.write', 'input': {'path': NAV, 'baseHash': digest(texts[NAV]), 'content': content}}
    elif slot == 4:
        expected = update('fixture:paint', 'fixture:shape' if dim == 2 else 'fixture:material', {'color': ['#336699', '#4d80b3', '#6699cc'][cycle]})
    elif slot == 5:
        expected = update('fixture:animation', 'fixture:clock', {'speedNumerator': cycle + 3, 'speedDenominator': 4})
    elif slot == 6:
        expected = update('fixture:ui', 'fixture:ui-state', {'text': f'Neutral {cycle + 1}'})
    else:
        expected = update('fixture:audio', 'fixture:audio-bus', {'volume': [.75, .5, .25][cycle]})
    assert transaction['op'] == expected
    target = SCENE if expected['command'] == 'scene.component.update' else expected['input']['path']
    before, after = transaction['before'], transaction['after']
    assert {p for p in set(before) | set(after) if before.get(p) != after.get(p)} == {target}
    proposal = transaction['proposal']
    assert len(proposal['files']) == 1 and proposal['files'][0]['path'] == target
    assert stored['id'] == proposal['id'] and stored['status'] == 'applied'
    assert stored['reviewProtocol'] == proposal['reviewProtocol'] == 'changeset-review/2'
    assert stored['proposalHash'] == proposal['proposalHash'] and stored['baseFingerprint'] == proposal['baseFingerprint']
    assert stored['operations'] == proposal['operations'] and stored['files'] == proposal['files']
    assert stored['selectedOperationIds'] == [op['id'] for op in stored['operations']]
    assert not stored['approval'].get('authority')
    assert stored['approval']['contentHash'] == approval_hash(stored)
    diff = stored['files'][0]
    for side, key, state in [('before', 'originalFiles', before), ('after', 'approvedFiles', after)]:
        expected_files = [f for f in stored['files'] if f[side + 'Hash'] is not None]
        assert sorted(f['path'] for f in stored[key]) == sorted(f['path'] for f in expected_files)
        assert diff[side + 'Hash'] == state.get(target)
        for file in stored[key]:
            raw = base64.b64decode(file['content'], validate=True)
            assert base64.b64encode(raw).decode('ascii') == file['content']
            assert hashlib.sha256(raw).hexdigest() == diff[side + 'Hash']
            assert raw.decode('utf8') == diff[side + 'Text']
        if target not in state:
            assert diff[side + 'Text'] is None
    assert receipt['identity']['id'] == stored['transactionId']
    assert receipt['identity']['ownerId'] == proposal['id'] and receipt['identity']['purpose'] == 'apply'
    assert receipt['files'] == [{k: f[k] for k in ['path', 'beforeHash', 'afterHash']} for f in stored['files']]
    assert diff['beforeText'] == texts.get(target)
    after_text = diff['afterText']
    scene = json.loads(texts[SCENE])
    if expected['command'] == 'scene.component.update':
        args = expected['input']
        objects = [o for o in scene['objects'] if o['id'] == args['objectId']]
        assert len(objects) == 1
        components = [c for c in objects[0]['components'] if c['id'] == args['componentId']]
        assert len(components) == 1
        components[0]['data'].update(args['data'])
        assert json.loads(after_text) == scene
    elif expected['command'] == 'project.file.write':
        assert after_text == expected['input']['content']
    else:
        roots = [o for o in scene['objects'] if o['id'] == 'fixture:root']
        assert len(roots) == 1
        assert json.loads(after_text) == {'schemaVersion': '2.0.0-alpha.1', 'id': scene['id'].split(':')[0] + ':prefab/neutral', 'name': 'Neutral', 'objects': roots, 'rootObjectIds': ['fixture:root']}
    result = copy.copy(texts)
    result[target] = after_text
    return result
