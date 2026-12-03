"""Bind ordinary-frame causal evidence without promoting diagnostic performance."""
import datetime
import importlib.util
import json
import shutil
import sys
import tempfile
from pathlib import Path

root = Path.cwd()
base = root/'artifacts/engine-product/N08'


def module(name, filename):
    spec = importlib.util.spec_from_file_location(name, root/'scripts/engine-product'/filename)
    value = importlib.util.module_from_spec(spec); spec.loader.exec_module(value)
    return value


chain = module('chain_record', 'analyze-ordinary-frame-chain.py')
read, sha = chain.read, chain.sha
if len(sys.argv) == 3 and sys.argv[1] == 'verify':
    path = Path(sys.argv[2]).resolve(); record = read(path)
    for p, digest in record['hashes'].items():
        assert sha(p) == digest, p
    text = (base/'ordinary-frame-chain-planning.log').read_text(encoding='utf-8-sig')
    planning = json.JSONDecoder().raw_decode(text[text.index('{'):])[0]
    assert planning['status'] == 'PASS_PLAN_AND_ISOLATION'
    assert (planning['tasks'], planning['acceptance'], planning['accepted']) == (27, 81, 20)
    final = base/'ordinary-frame-chain-final-verification.json'
    assert not final.exists()
    final.write_text(json.dumps(dict(identity='n08-ordinary-frame-chain-final/1', status=record['status'],
        progress=str(path), progressSha256=sha(path), verifiedBindings=len(record['hashes']),
        summary=record['summary'], next=record['next'], planning=planning,
        qualification='NOT_RUN', ordinaryAdopted=False), ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(dict(result=str(final), bindings=len(record['hashes'])))); sys.exit(0)

out = Path(tempfile.mkdtemp(prefix='ordinary-frame-chain-progress-', dir=base))
aliases, snapshots, hashes = {}, [], {}
for prefix in ['docs/development', 'public/engine-product/docs/development']:
    for name in ['ENGINE-PLAN.json', 'ENGINE-CHECKLIST.md', 'ENGINE-DEVELOPMENT.md',
                 'ENGINE-BASELINE.md', 'ENGINE-BASELINE.json', 'RESET-RECORD.md']:
        source = root/prefix/name
        if source.exists():
            target = out/'before'/prefix/name; target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source, target); aliases[str(source.resolve())] = target
            snapshots.append(dict(source=str(source), snapshot=str(target), sha256=sha(target)))


def bind(path, expected=None):
    path = Path(path).resolve(); path = aliases.get(str(path), path)
    digest = hashes.setdefault(str(path), sha(path))
    assert expected is None or expected == digest, str(path)
    return path


def verify(entries):
    for p, digest in entries.items():
        bind(p, digest)


bind(__file__)
prior = read(bind(base/'certificate-transfer-final-verification.json'))
bind(prior['progress'], prior['progressSha256'])
assert prior['ordinaryAdopted'] is False
for name in ['N08-ORDINARY-FRAME-CHAIN.json', 'N08-ORDINARY-FRAME-PREPARATION.json']:
    contract = read(bind(root/'docs/development/contracts'/name))
    for row in contract['sources']:
        bind(row['path'], row['sha256'])
    if 'basisSha256' in contract:
        bind(contract['basis'], contract['basisSha256'])
gates = []
for folder in ['run-wtirYn', 'run-Rh6YBu', 'run-syAv3s']:
    path = bind(root/'artifacts/engine-functional/N08/ordinary-frame-chain'/folder/'result.json')
    gate = read(path)
    assert gate['status'] == 'PASS' and len(gate['cases']) == 1
    assert gate['cases'][0]['status'] == 'PASS'
    assert not gate['failures'] and not gate['skips'] and not gate['changedInputs']
    verify(gate['hashes']); verify(gate['artifactHashes']); gates.append(str(path))
analysis = read(bind(base/'ordinary-frame-chain-analysis.json')); verify(analysis['bindings'])
assert analysis['arms'] == json.loads(json.dumps([chain.analyze(read(p)) for p in chain.PATHS]))
assert len(analysis['negativeControls']) == 12
fine = module('fine_record', 'analyze-ordinary-frame-preparation.py')
fine_result = read(bind(base/'ordinary-frame-preparation-analysis.json')); verify(fine_result['bindings'])
for key, value in json.loads(json.dumps(fine.analyze(read(fine.RAW)))).items():
    assert fine_result[key] == value, key
assert len(fine_result['negativeControls']) == 4
lint = read(bind(base/'ordinary-frame-observers-lint.json'))
assert not lint['diagnostics'] and lint['number_of_files'] == 5 and lint['number_of_rules'] == 208
for pattern in ['*ordinary-frame-chain*', '*ordinary-frame-preparation*', 'ordinary-frame-observers-lint.json']:
    for directory in [root/'scripts/engine-product', base]:
        for path in directory.glob(pattern):
            if path.is_file() and path.name != 'ordinary-frame-chain-record.log':
                bind(path)
assert sha(root/'studio/electron/renderer/EngineViewport.tsx') == '924cab24935117c5b5ca08a948f13231fcd0e8207dc5b592636672d8e7447c99'
assert sha(root/'studio/electron/renderer/webgl3d-renderer.ts') == '7bba0126570b53158cba861e4b60d152c46ba458f1835fd53d06b48df0de9528'
summary = (
    '新增仅隔离产物的普通帧因果观测，原实现与整数栅格搬运候选各完整4200绘制，固定第600至1202次新画面记录；'
    '每组602次发布均按Tick与时间匹配真实Game绘制，601相邻周期按同一候选/完成信号分成八个无重叠区间且总和精确闭合，零溢出，无额外轮询/任务/GPU查询。'
    '原实现601周期中151次动画更新平均32.7318ms，450次无动画更新17.2373ms；全体平均21.1303ms。'
    '更新帧的上一主帧观察等待6.9086ms、就绪后检查1.0040ms、准入0.0060ms、准备执行9.5682ms、准备挂起8.6808ms、就绪等RAF2.8430ms、绘制提交3.6901ms、发布记账0.0311ms。'
    '搬运候选更新帧平均32.9040ms、无更新16.9173ms；动画完成信号的首次观察就绪8.7113→9.2358ms，局部节省没有缩短普通必等链路，保留先前不采用决定。'
    '随后冻结更细只读观测并单独运行当前原实现完整4200绘制，仍匹配602发布/601周期；不能将此加重标记窗口的性能和前两组直接比较。'
    '去除yield后的CPU独占区域显示控制器需求/包围盒平均1.9810ms、阴影准备1.1805ms、相机/角色设置0.8889ms，资源预算仅0.0817ms；这些是区域成本，不把整个区域冒充单个函数。'
    '实际getError主帧602次平均0.7434ms/动画160次0.8319ms，deleteSync仅0.0028/0.0044ms；保持检查，没有把观察到完成的墙钟当纯GPU或驱动执行。'
    '三窗各12原负控、暂停/停止/关闭及各11进程退休通过，新增12因果分析负控与4区域分析负控通过，5文件208规则lint通过。'
    '分析器最初漏验窗口边缘未建模信号的非法状态，失败日志和旧脚本保留，补全全行状态检查后重算原数据；准备标记两次歧义锚点及缺少冻结合同导致的采样前失败保留，不重采求通过。'
    '默认生产源码未修改，无新输入测量或完整帧资格；N08-02仍IMPLEMENTING、验收NOT_RUN。'
)
remaining = (
    '已用同候选八段闭合时间线证明每四帧左右的动画更新串行等待导致约33ms周期；局部GPU搬运优化未解决，继续拒绝采用。'
    '当前精细CPU区域成本优先级为控制器需求/包围盒1.98ms、阴影计划1.18ms、相机/角色设置0.89ms；完成后的同步getError主帧0.74ms/动画0.83ms也已定位，deleteSync不是热点。'
    '下一步沿这些已测边界检查可复用的静态/姿态派生工作和同步GL校验归属，先区分控制器palette准备/全请求验证/包围盒/可见性回调，以及阴影重复矩阵/材质计划，再以实际复用工作量和普通帧/input收益验证新机制。'
    '不要重复已拒绝的CPU请求/palette/bounds提前准备、角点端点算术/批内scratch、额外轮询或双GPU候选；不删除必要GL错误检查，不降低动画刷新质量或靠旧画面回调凑60Hz。'
    '保留单一有序原生Tick、完整候选校验、资源预算/失效/失败退休与默认呈现配置。无需人工闪烁确认。Player、多DPI/档位、长期及整体资格仍未完成；听音与管理员堆采样仍按原边界暂缓。'
)
record = dict(identity='n08-ordinary-frame-chain-progress/1', status='ORDINARY_CRITICAL_CHAIN_AND_CPU_REGIONS_MEASURED',
              createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(), summary=summary, next=remaining,
              ordinaryAdopted=False, qualification='NOT_RUN', gates=gates,
              preSamplingFailures=[dict(kind='nonunique-anchor', anchors=['if(selectedActive && input.animationBatch?.enabled!==false){',
                  'const allowance=256*1024*1024-otherResourceBytes'], expected=1, actual=2, action='use unique prepared-controller anchor'),
                  dict(kind='missing-contract', log=str(base/'ordinary-frame-preparation-missing-contract.log'))],
              analysis=str(base/'ordinary-frame-chain-analysis.json'), detailedAnalysis=str(base/'ordinary-frame-preparation-analysis.json'),
              hashes=hashes, sourceAndPlanSnapshots=snapshots)
path = out/'result.json'; path.write_text(json.dumps(record, ensure_ascii=False, indent=2), encoding='utf-8')
plan_path = root/'docs/development/ENGINE-PLAN.json'; plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'].append(path.relative_to(root).as_posix())
task['implementation']['completed'].append(summary)
task['implementation']['remaining'][0] = remaining
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
print(json.dumps(dict(result=str(path), bindings=len(hashes))))
