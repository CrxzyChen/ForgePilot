"""Snapshot R9 source without resetting existing work; verify into an isolated directory."""
import datetime
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
import zipfile

workspace = Path(__file__).resolve().parents[2]
artifacts = workspace / 'artifacts'
artifacts.mkdir(exist_ok=True)
output = Path(tempfile.mkdtemp(prefix='r9-rollback-', dir=artifacts))
roots = ['studio', 'crates', 'scripts', 'lib', 'docs', 'schemas', 'templates',
         'examples', 'app', 'components', 'hooks', '.agents']
roots = [name for name in roots if (workspace / name).is_dir()]
listed = subprocess.run(['rg', '--files', '--hidden', *roots], cwd=workspace,
                        capture_output=True, text=True, check=True).stdout.splitlines()
listed += [p.name for p in workspace.iterdir() if p.is_file()]
paths = sorted(set(Path(name).as_posix() for name in listed))
entries = []
archive = output / 'workspace.zip'
with zipfile.ZipFile(archive, 'w', compression=zipfile.ZIP_DEFLATED) as zipped:
    for name in paths:
        source = workspace / name
        if source.is_symlink() or not source.resolve().is_relative_to(workspace):
            raise RuntimeError(f'Outside source boundary: {name}')
        content = source.read_bytes()
        entries.append({'path': name, 'bytes': len(content),
                        'sha256': hashlib.sha256(content).hexdigest()})
        zipped.writestr(name, content)
    zipped.writestr('R9-SNAPSHOT-MANIFEST.json', json.dumps(entries, indent=2))
restored = output / 'restore-verification'
restored.mkdir()
with zipfile.ZipFile(archive) as zipped:
    for entry in entries:
        target = (restored / entry['path']).resolve()
        if not target.is_relative_to(restored.resolve()):
            raise RuntimeError('Unsafe restore path')
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(zipped.read(entry['path']))
        assert hashlib.sha256(target.read_bytes()).hexdigest() == entry['sha256']
status = subprocess.run(['git', 'status', '--porcelain=v1', '--untracked-files=all'],
                        cwd=workspace, capture_output=True, text=True, check=True)
(output / 'git-status.txt').write_text(status.stdout, encoding='utf-8')
report = {
    'acceptanceId': 'P53-05', 'part': 'recoverable-source-snapshot', 'passed': True,
    'time': datetime.datetime.now(datetime.timezone.utc).isoformat(),
    'archive': str(archive), 'archiveSha256': hashlib.sha256(archive.read_bytes()).hexdigest(),
    'files': len(entries), 'bytes': sum(entry['bytes'] for entry in entries),
    'roots': roots, 'rootFilesIncluded': True, 'restoreVerification': str(restored),
    'exclusions': ['git object database', 'ignored files', 'node_modules', 'target', 'dist',
                   'artifacts', 'output', 'external user projects and assets', 'OS credentials'],
    'limitation': 'Source restore hashes verified; not an application/data restore acceptance. Restore selected files only after reviewing intervening user edits. Never overwrite the worktree wholesale.',
}
(output / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
print(json.dumps(report, indent=2))
