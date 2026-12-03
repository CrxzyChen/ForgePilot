"""Derive and parse a GPU history profile; never start or change a trace session."""
import copy
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[2]
CONTRACT = ROOT / 'docs/testing/R16-GPU-HISTORY-PROFILE-v1.json'
SOURCE = ROOT / 'artifacts/engine-functional/r16-gpu-timestamp-provider/source-review-20261015'
BASE = ROOT / 'artifacts/engine-functional/r16-gpu-timestamp-provider'
PROFILE_NAME = 'R16GpuHistory'


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def save(path, value):
    path.write_text(json.dumps(value, indent=2, ensure_ascii=False) + '\n', encoding='utf8')


def provider(tree, guid):
    rows = tree.findall(f"./Profiles/EventProvider[@Name='{guid}']")
    assert len(rows) == 1, 'EXACT_DXGK_PROVIDER_REQUIRED'
    return rows[0]


def keyword_nodes(tree, guid):
    p = provider(tree, guid)
    result = []
    for selector in ['Keywords/Keyword', 'CaptureStateOnStart/Keyword']:
        rows = p.findall(selector)
        assert len(rows) == 1, 'EXACT_KEYWORD_LAYOUT_REQUIRED'
        result += rows
    return result


def semantic(tree):
    return (tree.tag, sorted(tree.attrib.items()), (tree.text or '').strip(),
            tuple(semantic(child) for child in tree))


def validate_delta(original, candidate, contract):
    restored = copy.deepcopy(candidate)
    nodes = keyword_nodes(restored, contract['provider'])
    old = keyword_nodes(original, contract['provider'])
    for node, baseline in zip(nodes, old, strict=True):
        assert int(node.attrib['Value'], 16) == int(contract['targetKeywords'], 16), 'HISTORY_MASK_REQUIRED'
        node.attrib['Value'] = baseline.attrib['Value']
    rows = restored.findall('./Profiles/Profile')
    assert len(rows) == 1
    assert rows[0].attrib == {
        'Id': PROFILE_NAME + '.Verbose.Memory', 'Name': PROFILE_NAME,
        'Description': 'R16 original GPU profile with DXGK history-buffer emission requested',
        'LoggingMode': 'Memory', 'DetailLevel': 'Verbose'}, 'PROFILE_IDENTITY_CHANGED'
    rows[0].attrib = dict(original.find('./Profiles/Profile').attrib)
    assert semantic(restored) == semantic(original), 'UNRELATED_PROFILE_CHANGE'


def main():
    out = Path(tempfile.mkdtemp(prefix='profile-', dir=BASE))
    result = {'identity': 'r16-gpu-history-profile/1', 'status': 'FAIL', 'cases': [],
              'qualification': 'NOT_RUN', 'formalAdmission': False, 'commands': [], 'hashes': {}}
    try:
        contract = json.loads(CONTRACT.read_text(encoding='utf8'))
        baseline = contract['baseline']
        paths = {k: ROOT / baseline[k] for k in ['profile', 'manifest', 'summary', 'fullReplay']}
        for key in ['profile', 'manifest', 'summary']:
            assert sha(paths[key]) == baseline[key + 'Sha256'], 'FROZEN_INPUT_CHANGED:' + key
        for path in [CONTRACT, Path(__file__), *paths.values(), SOURCE / 'web-source-extract.txt', SOURCE / 'provenance.json']:
            result['hashes'][str(path)] = sha(path)
        full = json.loads(paths['fullReplay'].read_text(encoding='utf8'))
        assert full['status'] == 'PASS'
        assert full['artifactHashes'][str(paths['summary'])] == baseline['summarySha256']
        manifest = ET.parse(paths['manifest']).getroot()
        namespace = {'e': 'http://schemas.microsoft.com/win/2004/08/events'}
        keywords = {x.attrib['name']: int(x.attrib['mask'], 16) for x in manifest.findall('.//e:keyword', namespace)}
        assert {k: keywords[k] for k in ['Base', 'Profiler', 'References', 'LongHaul', 'HistoryBuffer']} == {
            'Base': 1, 'Profiler': 2, 'References': 4, 'LongHaul': 0x800, 'HistoryBuffer': 0x4000}
        text = (SOURCE / 'web-source-extract.txt').read_text(encoding='utf8')
        for token in ['if (captureGpuTiming)', 'dxgKernelKeywords |= DXGK_KEYWORD_LOG_FLAGS_HISTORY_BUFFER;',
                      'DXGK_KEYWORD_LOG_FLAGS_LONG_HAUL', 'DXGK_KEYWORD_LOG_FLAGS_BASE',
                      'DXGK_KEYWORD_LOG_FLAGS_PROFILER', 'DXGK_KEYWORD_LOG_FLAGS_ALLOCATIONS_REFERENCES']:
            assert token in text, 'UPSTREAM_CONFIGURATION_CHANGED:' + token
        summary = paths['summary'].read_text(encoding='utf-8-sig')
        rows = re.findall(r'\|\s*(\d+)\s+Microsoft-Windows-DxgKrnl\s+(\d+)\s+(\w+)\s+(\d+)\s+\{[\da-f-]+\}\|', summary, re.I)
        assert len(rows) == 174 and 'Total Events  Processed 13471627' in summary
        counts = {str(task): sum(int(row[0]) for row in rows if int(row[1]) == task) for task in [108, 147, 148, 259]}
        assert all(v == 0 for v in counts.values())
        result['cases'].append({'id': contract['cases'][0], 'status': 'PASS', 'historicalTaskCounts': counts,
                                'scope': 'All 174 historical DXGK summary groups; not the limited native task selector.'})
        original = ET.parse(paths['profile']).getroot()
        assert all(int(x.attrib['Value'], 16) == int(contract['sourceKeywords'], 16)
                   for x in keyword_nodes(original, contract['provider']))
        assert int(contract['sourceKeywords'], 16) | int(contract['addedKeywords'], 16) == int(contract['targetKeywords'], 16)
        candidate = copy.deepcopy(original)
        for node in keyword_nodes(candidate, contract['provider']):
            node.attrib['Value'] = f"0x{int(contract['targetKeywords'], 16):016x}"
        profile = candidate.find('./Profiles/Profile')
        profile.attrib.update(Id=PROFILE_NAME + '.Verbose.Memory', Name=PROFILE_NAME,
                              Description='R16 original GPU profile with DXGK history-buffer emission requested')
        validate_delta(original, candidate, contract)
        output_profile = out / 'r16-gpu-history.wprp'
        ET.indent(candidate, space='  ')
        ET.ElementTree(candidate).write(output_profile, encoding='utf-8', xml_declaration=True)
        validate_delta(original, ET.parse(output_profile).getroot(), contract)
        result['cases'].append({'id': contract['cases'][1], 'status': 'PASS',
                                'before': contract['sourceKeywords'], 'after': contract['targetKeywords']})
        controls = []
        for name in ['missing-history', 'missing-longhaul', 'old-rundown', 'extra-keyword', 'buffer', 'stack', 'provider']:
            corrupt = copy.deepcopy(candidate)
            nodes = keyword_nodes(corrupt, contract['provider'])
            if name in ['missing-history', 'missing-longhaul', 'extra-keyword']:
                mask = int(contract['targetKeywords'], 16)
                mask = mask & ~(0x4000 if name == 'missing-history' else 0x800) if name != 'extra-keyword' else mask | 0x10000
                nodes[0].attrib['Value'] = hex(mask)
            elif name == 'old-rundown':
                nodes[1].attrib['Value'] = contract['sourceKeywords']
            elif name == 'buffer':
                corrupt.find('./Profiles/EventCollector/BufferSize').attrib['Value'] = '1'
            elif name == 'stack':
                provider(corrupt, contract['provider']).attrib['Stack'] = 'false'
            else:
                providers = corrupt.find('./Profiles')
                providers.remove(providers.find('./EventProvider'))
            try:
                validate_delta(original, corrupt, contract)
            except AssertionError:
                controls.append({'id': name, 'status': 'PASS'})
            else:
                raise AssertionError('CORRUPTION_ACCEPTED:' + name)
        result['cases'].append({'id': contract['cases'][3], 'status': 'PASS', 'controls': controls})
        wpr = Path(os.environ['SystemRoot']) / 'System32/wpr.exe'
        result['hashes'][str(wpr)] = sha(wpr)
        for label, tail in [('profiles', ['-profiles', str(output_profile)]),
                            ('details', ['-profiledetails', str(output_profile) + '!' + PROFILE_NAME])]:
            command = [str(wpr), *tail]
            completed = subprocess.run(command, capture_output=True, timeout=30, creationflags=subprocess.CREATE_NO_WINDOW)
            (out / (label + '.stdout')).write_bytes(completed.stdout)
            (out / (label + '.stderr')).write_bytes(completed.stderr)
            result['commands'].append({'command': command, 'exitCode': completed.returncode})
            assert completed.returncode == 0, 'WPR_PROFILE_PARSE_FAILED:' + label
            encoding = 'utf-16' if completed.stdout.startswith((b'\xff\xfe', b'\xfe\xff')) else 'utf8'
            assert PROFILE_NAME in completed.stdout.decode(encoding), 'PROFILE_NOT_ENUMERATED:' + label
        result['cases'].append({'id': contract['cases'][2], 'status': 'PASS'})
        assert all(sha(Path(p)) == h for p, h in result['hashes'].items()), 'INPUT_CHANGED_DURING_PREPARATION'
        result.update(status='PROFILE_VALIDATED_NOT_RECORDED', profile=str(output_profile),
                      limitations=contract['scope'], nextCaptureRequirements=contract['nextCaptureRequirements'])
    except Exception as error:
        result['failure'] = repr(error)
    result['artifactHashes'] = {str(p): sha(p) for p in out.iterdir() if p.is_file()}
    save(out / 'result.json', result)
    print(json.dumps({'status': result['status'], 'result': str(out / 'result.json'), 'failure': result.get('failure')}))
    return result['status'] != 'PROFILE_VALIDATED_NOT_RECORDED'


if __name__ == '__main__':
    raise SystemExit(main())
