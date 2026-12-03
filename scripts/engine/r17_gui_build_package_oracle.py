"""Independently check persisted GUI build report, payload and archive bytes."""
import hashlib
import json
import re
import stat
import zipfile
from pathlib import Path, PurePosixPath


def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))


def file_sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def logical_path(value):
    assert isinstance(value, str) and value
    p = PurePosixPath(value)
    assert not p.is_absolute() and p.as_posix() == value
    assert not any(part in ['', '.', '..'] or ':' in part or '\\' in part for part in value.split('/'))
    return p


def verify_archive(archive_path, package_name, expected):
    """Stream every member; never extract an archive or trust its outer hash alone."""
    assert len(logical_path(package_name).parts) == 1
    names = {package_name + '/' + p: item for p, item in expected.items()}
    expanded = 0
    with zipfile.ZipFile(archive_path) as archive:
        members = archive.infolist()
        assert len({m.filename for m in members}) == len(members), 'Duplicate archive member'
        files = [m for m in members if not m.is_dir()]
        assert {m.filename for m in files} == set(names), 'Archive inventory differs'
        for member in members:
            p = logical_path(member.filename.rstrip('/') if member.is_dir() else member.filename)
            assert p.parts[0] == package_name
            assert not stat.S_ISLNK(member.external_attr >> 16), 'Archive symlink'
            assert not member.flag_bits & 1, 'Encrypted archive member'
            if member.is_dir():
                assert any(name.startswith(member.filename) for name in names), 'Unexpected archive directory'
                continue
            item = names[member.filename]
            assert member.file_size == item['bytes'], 'Archive length differs'
            digest, seen = hashlib.sha256(), 0
            with archive.open(member) as stream:
                for chunk in iter(lambda: stream.read(1024 * 1024), b''):
                    seen += len(chunk)
                    assert seen <= item['bytes'], 'Archive exceeds expected bytes'
                    digest.update(chunk)
            assert seen == item['bytes'] and digest.hexdigest() == item['sha256'], member.filename
            expanded += seen
    return {'archiveFiles': len(files), 'expandedBytes': expanded}


def verify_package(report, project_root, profile):
    root = Path(project_root).resolve()
    assert profile in ['development', 'release']
    assert report['ok'] is True and report['kind'] == 'ai-game-kernel/game-build'
    assert report['profile'] == profile and report['target'] == 'windows-x86_64'
    assert report['diagnosticsIncluded'] is (profile == 'development')
    assert re.fullmatch(r'build:[0-9a-f]{24}', report['buildId'])
    assert len(logical_path(report['packageName']).parts) == 1
    output = Path(report['outputDirectory']).resolve()
    assert output == root / 'out' / ('windows-' + profile) / report['packageName'], 'Fresh build output escaped expected directory'
    archive = Path(report['zipPath']).resolve()
    assert archive == Path(str(output) + '.zip')
    assert read(root / '.aigame/local/builds' / (profile + '.json')) == report
    assert re.fullmatch(r'[0-9a-f]{64}', report['zipSha256'])
    assert file_sha(archive) == report['zipSha256']
    payload = report['files']
    assert payload and 'BUILD-MANIFEST.json' not in payload
    assert report['fileCount'] == len(payload) + 1
    core = json.dumps(payload, ensure_ascii=False, separators=(',', ':')).encode('utf8')
    assert hashlib.sha256(core).hexdigest() == report['reproducibleCoreHash']
    assert report['executable'] in payload and len(logical_path(report['executable']).parts) == 1
    for name, digest in payload.items():
        logical_path(name)
        assert re.fullmatch(r'[0-9a-f]{64}', digest)
        assert Path(name).suffix.lower() not in ['.ts', '.js', '.mjs', '.cjs']
        assert not re.search(r'AGENTS|\.aigame|\.ai/|node_modules|electron', name, re.I)
    expected_names = set(payload) | {'BUILD-MANIFEST.json'}
    expected = {}
    for p in output.rglob('*'):
        assert not p.is_symlink() and p.resolve().is_relative_to(output), 'Package link or escaped path'
        if p.is_file():
            expected[p.relative_to(output).as_posix()] = {'sha256': file_sha(p), 'bytes': p.stat().st_size}
    assert set(expected) == expected_names
    assert all(expected[p]['sha256'] == h for p, h in payload.items())
    manifest = read(output / 'BUILD-MANIFEST.json')
    assert manifest == {**report, 'outputDirectory': '.', 'zipPath': report['packageName'] + '.zip', 'zipSha256': None}
    return {'payloadFiles': len(payload), 'packageFiles': expected, 'archiveSha256': report['zipSha256'], **verify_archive(archive, report['packageName'], expected)}
