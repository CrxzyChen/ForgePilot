"""Include addressed artifact references regardless of report filename."""
from functools import lru_cache
from pathlib import Path
import re
import json

ROOT = Path(__file__).resolve().parents[2]


@lru_cache(maxsize=None)
def resolve_path(value):
    return (ROOT / value).resolve()


@lru_cache(maxsize=None)
def cache_contract(origin):
    return json.loads((Path(origin).parent / 'contract.json').read_text(encoding='utf-8-sig'))


def addressed(value, pointer=''):
    if isinstance(value, dict):
        name, digest = value.get('path'), value.get('sha256')
        if isinstance(name, str) and isinstance(digest, str) and re.fullmatch('[a-f0-9]{64}', digest):
            path = resolve_path(name)
            if path.is_relative_to(ROOT / 'artifacts'):
                yield pointer + '/path', path, digest
        for key, item in value.items():
            if isinstance(item, (dict, list)):
                yield from addressed(item, pointer + '/' + key.replace('~', '~0').replace('/', '~1'))
    elif isinstance(value, list):
        for index, item in enumerate(value):
            if isinstance(item, (dict, list)):
                yield from addressed(item, pointer + '/' + str(index))


def links(grammar, document):
    selected = {pointer: (target, digest) for pointer, target, digest in grammar.links(document)}
    for pointer, target, digest in addressed(document):
        if target.suffix.lower() == '.json':
            if pointer in selected:
                assert selected[pointer] == (target, digest)
            selected[pointer] = (target, digest)
    return [(pointer, target, digest) for pointer, (target, digest) in selected.items()]


def input_targets(document, origin, field, name):
    """Resolve only the two producer-defined relative hash-map formats."""
    relative = Path(name)
    if relative.is_absolute():
        return [(resolve_path(name), None)]
    if '..' in relative.parts:
        raise ValueError('ESCAPED_INPUT_NAME')
    if origin.name == 'cache-inputs.json' and set(document) == {'source', 'hashes'} and field == 'hashes':
        root = Path(document['source'])
        if not root.is_absolute() or not root.is_relative_to(ROOT / 'artifacts'):
            raise ValueError('INVALID_CACHE_ROOT')
        contract = cache_contract(str(origin))
        if contract['identity'] != 'r18-current-private-release-build/1' or contract['cacheSource'] != str(root):
            raise ValueError('CACHE_CONTRACT_ROOT')
        return [(resolve_path(str(root / relative)), {'kind': 'DECLARED_CARGO_CACHE_SOURCE', 'root': str(root)})]
    if (origin.name.endswith('-observations.json') and origin.parent.parent.name == 'r18-host-parity'
            and field == 'sourceHashes'):
        roots = document['roots']
        if set(roots) != {'sdk', 'mcp', 'studio'}:
            raise ValueError('HOST_PARITY_ROOT_COVERAGE')
        targets = []
        for role, value in roots.items():
            root = Path(value)
            expected = origin.parent / document['preset'] / role
            if not root.is_absolute() or root != expected:
                raise ValueError('FOREIGN_HOST_PARITY_ROOT')
            targets.append((resolve_path(str(root / relative)), {'kind': 'DECLARED_HOST_PARITY_PROJECT', 'root': str(root), 'role': role}))
        return targets
    return [(resolve_path(name), None)]
