"""Register a terminal full audit without promoting original case acceptance."""
import copy
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
DOCS = [Path('docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'),
        Path('docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json'),
        Path('docs/ENGINE-FRAMEWORK-WORKFLOW.md')]
KEYS = ['repetition', 'entry', 'preset', 'buildProfile', 'mode']


def read(path): return json.loads((ROOT / path).read_text(encoding='utf-8'))
def sha(path):
    with (ROOT / path).open('rb') as source:
        return hashlib.file_digest(source, 'sha256').hexdigest()
def write(path, value):
    (ROOT / path).write_bytes((json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode())
def relative(path): return Path(path).resolve().relative_to(ROOT).as_posix()


def inspect(audit_path):
    audit_path = Path(audit_path).resolve()
    job = read(audit_path.parent / 'job.json')
    assert job['status'] == 'COMPLETE', 'Full audit is not terminal'
    assert not (audit_path.parent / 'failure.json').exists(), 'Preserve and reconcile audit failure first'
    assert job['recordSha256'] == sha(audit_path)
    audit = read(audit_path)
    assert audit['identity'] == 'r17-cold-build-matrix-audit/1'
    assert audit['status'] == 'PASS_SELECTED_COLD_BUILD_MATRIX'
    assert (audit['cells'], audit['builds'], audit['warmBuilds'], audit['measuredBuilds']) == (72, 7776, 576, 7200)
    assert audit['qualification'] == 'NOT_RUN' and audit['formalAdmission'] is False
    assert audit['deadlineExceededAllSamples'] == 0 and audit['exceedances'] == []
    assert audit['cellAudits'] == job['audits'] and len(job['audits']) == 72
    assert len({item['path'] for item in job['audits']}) == 72
    controls = ['partial', 'duplicate-cell', 'nonzero-exit', 'missing-cell', 'changed-input',
                'status-hides-deadline', 'payload-hash-mismatch', 'missing-payload-file', 'core-hash-mismatch']
    assert audit['negativeControls'] == [{'id': item, 'status': 'REJECTED'} for item in controls]
    for path, expected in job['epoch'].items(): assert sha(path) == expected, path
    for path, expected in audit['protected'].items(): assert sha(path) == expected, path
    matrix = read(audit['matrix'])
    assert audit['hashes'][audit['matrix']] == sha(audit['matrix'])
    assert matrix['status'] == 'PASS_72_SELECTED_COLD_BUILD_CELLS'
    assert matrix['notRun'] == matrix['changedInputs'] == []
    assert matrix['deadlineExceededAllSamples'] == 0 and matrix['exceedingGroups'] == []
    profile = read('docs/testing/R17-COLD-BUILD-TAIL-v1.json')
    schedule = [(r, e, p, b, m) for r in profile['repetitions'] for e in profile['entries']
                for p in profile['presets'] for b in profile['profiles']
                for m in (['on', 'off'] if r == 2 else ['off', 'on'])]
    assert len(matrix['cells']) == 72
    assert [tuple(c[k] for k in KEYS) for c in matrix['cells']] == schedule
    groups = []
    for cell, item in zip(matrix['cells'], job['audits'], strict=True):
        assert cell['status'] == 'PASS' and cell['exitCode'] == 0
        assert sha(item['path']) == item['sha256'] == audit['hashes'][item['path']]
        receipt = read(item['path'])
        assert receipt['status'] == 'PASS_ONE_FIXED_COLD_BUILD_CELL'
        assert receipt['gate'] == cell['gate'] and item['cell'] == receipt['cell'] == {k: cell[k] for k in KEYS}
        assert all(receipt[k] == 108 for k in ['processInstances', 'completeReplies', 'preservedArchives',
                                            'expandedArchiveContentsVerified', 'ownedClonesRemoved'])
        assert len(receipt['controls']) == 5 and all(c['status'] == 'REJECTED' for c in receipt['controls'])
        assert receipt['qualification'] == 'NOT_RUN' and receipt['formalAdmission'] is False
        assert receipt['protected'] == audit['protected']
        groups.extend([{**item['cell'], **g} for g in receipt['groups']])
    assert audit['groups'] == groups and len(groups) == 288
    measured = [g for g in groups if g['phase'] == 'measured']
    assert measured == matrix['timingGroups'] and len(measured) == 144
    assert all(g['n'] == (100 if g['phase'] == 'measured' else 8)
               and g['exceedances'] == 0 and g['targetMs'] == 60000 for g in groups)
    assert all(0 <= g['p50'] <= g['p95'] <= g['max'] <= 60000 for g in groups)
    pairs = []
    lookup = {tuple(g[k] for k in KEYS) + (g['phase'], g['metric']): g for g in groups}
    for g in groups:
        if g['mode'] != 'off': continue
        on = lookup[(g['repetition'], g['entry'], g['preset'], g['buildProfile'], 'on', g['phase'], g['metric'])]
        pairs.append({**{k: g[k] for k in KEYS if k != 'mode'}, 'phase': g['phase'], 'metric': g['metric'],
                      'offP95Ms': g['p95'], 'onP95Ms': on['p95'], 'p95DeltaMs': on['p95'] - g['p95'],
                      'p95Ratio': on['p95'] / g['p95'] if g['p95'] else None})
    assert audit['descriptivePairs'] == pairs and len(pairs) == 144
    payloads = audit['payloadEquivalenceGroups']
    assert len(payloads) == 12 and all(p['builds'] == 648 for p in payloads)
    assert len({(p['entry'], p['preset'], p['buildProfile']) for p in payloads}) == 12
    assert audit['phaseGroups'] and all(g['mode'] == 'on' and g['n'] == (8 if g['samplePhase'] == 'warm' else 100)
                                       for g in audit['phaseGroups'])
    # Source applicability is checked again; receipt review does not decompress archives a second time.
    for path, expected in matrix['bindings'].items(): assert sha(path) == expected, path
    summary = {
        'cells': 72, 'freshBuilds': 7776, 'warmBuilds': 576, 'measuredBuilds': 7200,
        'completeReplies': 7776, 'normalProcessExits': 7776, 'archivesWithContentsVerified': 7776,
        'retiredOwnedClones': 7776, 'timingGroupsIncludingWarm': 288, 'measuredTimingGroups': 144,
        'descriptiveOnOffPairsIncludingWarm': 144, 'phaseOccurrenceGroups': len(audit['phaseGroups']),
        'payloadEquivalenceGroups': 12, 'buildsPerPayloadGroup': 648,
        'cellNegativeControlsRejected': 360, 'matrixNegativeControlsRejected': 9,
        'deadlineMs': 60000, 'deadlineExceededAllSamples': 0,
        'measuredTiming': {metric: {'minimumCellP95Ms': min(g['p95'] for g in measured if g['metric'] == metric),
                                  'maximumCellP95Ms': max(g['p95'] for g in measured if g['metric'] == metric),
                                  'maximumSampleMs': max(g['max'] for g in measured if g['metric'] == metric)}
                           for metric in ['launchMs', 'requestMs']},
        'scope': 'Receipt coverage and hashes independently reconciled here. Full auditor verified archive bytes, wire, exit and retirement evidence; this registration does not claim a second archive decompression.'
    }
    return audit, summary


def main():
    assert len(sys.argv) in [2, 3], 'audit-record.json [--check-only]'
    if len(sys.argv) == 3: assert sys.argv[2] == '--check-only'
    audit_path = Path(sys.argv[1]).resolve()
    audit, summary = inspect(audit_path)
    if len(sys.argv) == 3:
        print(json.dumps(summary)); return
    status, assembly = map(read, DOCS[:2])
    old_status, old_assembly = copy.deepcopy(status), copy.deepcopy(assembly)
    port = copy.deepcopy(status['currentColdBuildTail'])
    assert port == assembly['references']['coldBuildTail'] == assembly['latestColdBuildTail']
    assert port['status'] == 'IN_PROGRESS_FIRST_CELL_INDEPENDENTLY_AUDITED'
    assert 'fullMatrixAudit' not in port and port['matrix']['mutable'] is True
    assert (ROOT / port['matrix']['path']).resolve() == Path(audit['matrix'])
    assert sha(port['firstCellAudit']['path']) == port['firstCellAudit']['sha256']
    assert sha(port['registrationSnapshot']['path']) == port['registrationSnapshot']['sha256']
    assert sha(port['matrixAuditor']['script']) == port['matrixAuditor']['sha256']
    out = Path(tempfile.mkdtemp(prefix='completion-registration-', dir=ROOT / 'artifacts/engine-functional/r17-cold-build-tail'))
    before = {str(p): sha(p) for p in DOCS}
    for p in DOCS: (out / ('before-' + p.name)).write_bytes((ROOT / p).read_bytes())
    port['status'] = 'SELECTED_COLD_BUILD_MATRIX_INDEPENDENTLY_AUDITED'
    port['matrix'] = {'path': relative(audit['matrix']), 'sha256': sha(audit['matrix']), 'mutable': False}
    port['fullMatrixAudit'] = {'path': relative(audit_path), 'sha256': sha(audit_path)}
    port['fullMatrixSummary'] = summary
    port['groupsScope'] = 'Historical first-cell groups retained; complete 288 groups and 144 descriptive pairs are in fullMatrixAudit.'
    port['limits'] = audit['limits']
    port['matrixAuditor']['status'] = 'FULL_SELECTED_MATRIX_AUDIT_COMPLETE'
    note = ('冷构建完整矩阵及独立审计已完成：72单元、7776独立进程构建（576环境预热、7200测量），'
            '完整回复、正常退出、源不变、每份ZIP内容及所属克隆退休均已核验；144测量分组满足原60秒期限，所有样本超期0。'
            '12类固定入口/预设/配置各648次构建有效载荷及可复现核心一致；保留288含预热时长组、144开关分位对照、'
            '实际阶段分布，360单元反例及9矩阵反例均拒绝。首组登记快照、旧基线和全部原始证据保留。'
            '冷定义是新进程与源码克隆，不是OS缓存冷；开关差值包含环境和证据保存影响，不能宣称纯观察成本或统计等价；'
            '阶段包含嵌套，不能相加。模块/队列归因、GUI、内存、R16依赖和整轮资格仍未关闭，正式33/48不变。')
    status['currentColdBuildTail'] = port
    status['next'] = ('冷构建矩阵采集和独立审计已完成，保留fullMatrixAudit，不重复无变化长测。'
                      '下一步按冻结合同与失败基线接通来源索引的编译/包/预览交付及Player生命周期，'
                      '实现上传成本到文件/字段/实际上传Tick的定位；随后覆盖剩余阶段、GUI/人工和内存资格。'
                      'R16正式依赖、完整GPU帧、R18及第二物理音频暂缓仍保留。')
    assembly['references']['coldBuildTail'] = copy.deepcopy(port)
    assembly['latestColdBuildTail'] = copy.deepcopy(port)
    assembly['remainingWork']['cold-build-replay-timing'] = ('所选热查询/回放MCP与source人工采样已完成，历史12次冷构建基线保留。' + note)
    selected = ['P88-02-C4', 'P89-02-C2']
    for case in assembly['cases']:
        if case['id'] in selected:
            assert 'coldBuildTail' in case['evidence']
            case['reconciliation'] += ' ' + note
    write(DOCS[1], assembly)
    status['currentOriginalCaseAssembly']['sha256'] = sha(DOCS[1])
    write(DOCS[0], status)
    workflow = (ROOT / DOCS[2]).read_text(encoding='utf-8')
    heading, newline, rest = workflow.partition('\n')
    entry = '2026-10-13 R17冷构建完整矩阵核验：' + note + ' 见[完整独立审计](../' + relative(audit_path) + ')。'
    (ROOT / DOCS[2]).write_bytes((heading + newline + '\n' + entry + '\n' + rest).encode())
    current, mapped = map(read, DOCS[:2])
    assert current['currentColdBuildTail'] == port
    assert current['currentOriginalCaseAssembly']['sha256'] == sha(DOCS[1])
    for field in ['currentColdBuildTail', 'currentOriginalCaseAssembly', 'next']: current[field] = old_status[field]
    assert current == old_status
    assert mapped['references']['coldBuildTail'] == mapped['latestColdBuildTail'] == port
    mapped['references']['coldBuildTail'] = old_assembly['references']['coldBuildTail']
    mapped['latestColdBuildTail'] = old_assembly['latestColdBuildTail']
    mapped['remainingWork']['cold-build-replay-timing'] = old_assembly['remainingWork']['cold-build-replay-timing']
    for case, old in zip(mapped['cases'], old_assembly['cases'], strict=True):
        if case['id'] in selected:
            assert case['reconciliation'] == old['reconciliation'] + ' ' + note
            case['reconciliation'] = old['reconciliation']
    assert mapped == old_assembly
    assert (ROOT / DOCS[2]).read_text(encoding='utf-8').replace('\n' + entry + '\n', '', 1) == workflow
    for path, expected in audit['protected'].items(): assert sha(path) == expected, path
    write(out / 'record.json', {'identity': 'r17-cold-build-tail-completion-registration/1', 'port': port,
          'before': before, 'after': {str(p): sha(p) for p in DOCS}, 'protected': audit['protected'],
          'scriptSha256': sha(Path(__file__).resolve()), 'qualification': 'NOT_RUN', 'formalAdmission': False})
    print(json.dumps({'path': str(out / 'record.json'), 'sha256': sha(out / 'record.json'), 'status': port['status']}))


if __name__ == '__main__': main()
