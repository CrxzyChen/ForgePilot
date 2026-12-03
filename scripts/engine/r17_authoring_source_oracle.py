"""Independent semantic checks for the fixed neutral R17 authoring fixture."""
import copy
import hashlib
import json

SCENE = 'scenes/main.game.json'
NAV = 'assets/navigation/neutral.nav.json'


def digest(text):
    return hashlib.sha256(text.encode('utf8')).hexdigest()


def verify_transition(transaction, preset, texts, delivered):
    """Check complete review bytes and the sole intended edit; return new texts."""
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
    assert delivered['kind'] == 'text' and delivered['path'] == target
    value = delivered['value']
    for record in [value, value['before'], value['after']]:
        assert record['id'] == proposal['id'] and record['proposalHash'] == proposal['proposalHash'] and record['path'] == target
    for side, hashes in [('before', before), ('after', after)]:
        record = value[side]
        text = record['text']
        assert record['side'] == side and record['offset'] == 0 and record['offsetUnit'] == 'utf16' and record['nextOffset'] is None
        assert record['exists'] == (target in hashes)
        assert record['fileHash'] == hashes.get(target) == proposal['files'][0][side + 'Hash']
        assert record['total'] == (0 if text is None else len(text.encode('utf-16-le')) // 2)
        assert (text is None and target not in hashes) or (isinstance(text, str) and digest(text) == hashes[target])
    assert value['before']['text'] == texts.get(target)
    after_text = value['after']['text']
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
