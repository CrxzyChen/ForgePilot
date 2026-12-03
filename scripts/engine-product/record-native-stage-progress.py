"""Close bounded diagnostics without replacing the failed ordinary acceptance."""
import datetime
import hashlib
import json
import shutil
import sys
import tempfile
from pathlib import Path

root = Path.cwd()
base = root / 'artifacts/engine-product/N08'
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8-sig'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()

if len(sys.argv) > 1 and sys.argv[1] == '--verify':
    path = Path(sys.argv[2]).resolve()
    record = read(path)
    for p, digest in record['hashes'].items():
        assert sha(p) == digest, p
    log = (base/'native-stage-planning.log').read_text(encoding='utf-8-sig')
    planning = json.JSONDecoder().raw_decode(log[log.index('{'):])[0]
    assert planning['status'] == 'PASS_PLAN_AND_ISOLATION'
    assert (planning['tasks'], planning['acceptance'], planning['accepted']) == (27, 81, 20)
    result = dict(identity='n08-native-stage-final/1', status=record['status'],
                  progress=str(path), progressSha256=sha(path), verifiedBindings=len(record['hashes']),
                  summary=record['summary'], next=record['next'], planning=planning,
                  qualification='NOT_RUN', ordinaryAdopted=False)
    out = base/'native-stage-final-verification.json'
    assert not out.exists()
    out.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(dict(result=str(out), verifiedBindings=len(record['hashes']))))
    sys.exit(0)

out = Path(tempfile.mkdtemp(prefix='native-stage-progress-', dir=base))
hashes, aliases = {}, {}
for prefix in ['docs/development', 'public/engine-product/docs/development']:
    for name in ['ENGINE-PLAN.json', 'ENGINE-CHECKLIST.md', 'ENGINE-DEVELOPMENT.md', 'ENGINE-BASELINE.md', 'ENGINE-BASELINE.json', 'RESET-RECORD.md']:
        p = root/prefix/name
        if p.exists():
            target = out/'before'/prefix/name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(p, target)
            aliases[str(p.resolve())] = target

def bind(path, expected=None):
    p = Path(path).resolve()
    p = aliases.get(str(p), p)
    digest = sha(p)
    assert expected is None or digest == expected, str(p)
    hashes[str(p)] = digest
    return p

def bindings(entries):
    for p, digest in entries.items():
        bind(p, digest)

prior = read(bind(base/'pose-dependency-final-verification.json'))
bind(prior['progress'], prior['progressSha256'])
for name in ['run-loop-stages-analysis.json', 'pose-dependency-sustained-analysis.json', 'pose-dependency-diagnostic-ownership.json']:
    r = read(bind(base/name))
    bindings(r['hashes'])
    assert r['qualification'] == 'NOT_RUN' and not r['ordinaryAdopted']
for raw in ['capture-D3KXIp', 'capture-ik2L90']:
    r = read(bind(base/f'studio-engine-profile-prepared-rpIpJA/{raw}/native-controller-phases-analysis.json'))
    assert r['rawStatus'] == 'PASS' and r['status'] == 'MEASURED_DIAGNOSTIC'
    bindings(r['hashes'])
for name in ['N08-POSE-DEPENDENCY-STAGES-PAUSE-FLUSH-RUN.json', 'N08-NATIVE-CONTROLLER-PHASES.json', 'N08-NATIVE-CONTROLLER-PHASES-RUN.json', 'N08-POSE-DEPENDENCY-SUSTAINED-DIAGNOSTIC.json']:
    r = read(bind(root/'docs/development/contracts'/name))
    bindings(r.get('hashes', {}))
    bindings(r.get('sources', {}))
for name in ['native-run-loop-stages-flush-build-aup5i0wg', 'native-controller-phases-build-uj8sksb0']:
    r = read(bind(base/name/'result.json'))
    assert r['status'] == 'PASS' and len(r['runs']) == 2
    assert len(r['runs'][0]['cases']) == 2 and all(c[1] == 'ok' for c in r['runs'][0]['cases'])
    bindings(r['hashes'])
    bindings(r['binaries'])
    for run in r['runs']:
        assert run['status'] == 'PASS' and run['exit'] == 0
        bind(run['log'], run['logHash'])
for task, run in [('run-loop-stages-preflight', 'run-C3eXJb'), ('run-loop-stages-preflight', 'run-F6Ohxy'),
                  ('pose-dependency-stages-diagnostic', 'run-XUbsgG'), ('pose-dependency-stages-diagnostic', 'run-zdCiGu'),
                  ('pose-dependency-sustained-diagnostic', 'run-rRREZ5')]:
    r = read(bind(root/f'artifacts/engine-functional/N08/{task}/{run}/result.json'))
    assert r['status'] == 'PASS' and len(r['cases']) == 1 and r['cases'][0]['status'] == 'PASS'
    assert not r['failures'] and not r['skips'] and not r['changedInputs']
    bindings(r['hashes'])
    bindings(r['artifactHashes'])
lint = read(bind(base/'pose-dependency-sustained-lint.json'))
assert not lint['diagnostics'] and lint['number_of_files'] == 1 and lint['number_of_rules'] == 208
manifest = read(bind(base/'pose-dependency-candidate-P8svMU/manifest.json'))
for row in manifest['sources']:
    bind(row['path'], row['originalSha256'])
    bind(row['candidate'], row['sha256'])
bind(__file__)

summary = ('完成暂停边界写出修正，4个真实原生Tick预检确认记录在进程退休前存在。'
 '固定4200绘制诊断完整通过且匹配实际原生PID；尾段666Tick执行均值6.2705ms，模拟外2.3607ms，封装编码0.1822ms，发送0.0084ms，等待10.1751ms中请求等待9.8362ms、额外超时0.3388ms。'
 '再以独立隔离版细分控制器内部五段，4Tick20记录预检通过；完整4200绘制尾段666Tick预检/推进/提交后选择/姿态采样/二进制转换均值0.0600/3.5636/0.0415/1.7428/0.1876ms，未覆盖执行余量0.0612ms。日常非模拟热点为姿态采样，不能把这组健康样本用于解释原失败的68.923ms余量。'
 '按事前单次方法追加4200绘制后固定300秒持续诊断，总22440Tick，587次进度观察确认画面和Tick持续推进，最多观察到3Tick画面滞后；11进程均正常回收。初始绘制窗口58.2245回调/s、新画面54.7149/s，启动间隔P95为21.7ms，仍非稳定60Hz。三个诊断窗各19264角色检查、最大采样帧龄3，实际预提交消费5664/4960/5568角色，原失效和回收检查保持。'
 '两隔离原生构建各2探针测试通过，无新增注册表依赖；记录与分析均绑定源/二进制/实际PID，持续采集脚本1文件208规则lint通过。三次诊断未重现原122.267635ms过载，不清除普通窗口FAIL，不宣称根因已修复。生产源码未采用候选，N08-02继续IMPLEMENTING、性能资格NOT_RUN。')
remaining = ('日常原生等待边界已测清；优先针对实际姿态采样约1.4–1.7ms的重复工作设计有明确失效与预算的新优化，避免重复此前已拒绝方案。'
 '原普通候选在Tick3796的122ms过载仍未归因，健康短窗和新增5分钟持续诊断均不能覆盖原失败；需保留实际失败并补足故障归因或有实质改动后的普通验收，不能对未变候选反复重采求通过。'
 '合入仍要求普通帧率、输入预算、姿态正确性和生命周期共同通过，再验证真实生产入口；当前输入ABBA与功能生命周期证据保持原范围，不新增稳定60Hz/物理输入结论。'
 '不安装发布、不恢复旧计划、不再追问闪烁；听音和管理员采样暂缓保持。')
record = dict(identity='n08-native-stage-progress/1', status='BOUNDED_NATIVE_DIAGNOSTICS_COMPLETE_OVERLOAD_UNRESOLVED',
              createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(), summary=summary, next=remaining,
              qualification='NOT_RUN', ordinaryAdopted=False, hashes=hashes)
path = out/'result.json'
path.write_text(json.dumps(record, ensure_ascii=False, indent=2), encoding='utf-8')
plan_path = root/'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'].append(path.relative_to(root).as_posix())
task['implementation']['completed'].append(summary)
task['implementation']['remaining'][0] = remaining
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
print(json.dumps(dict(result=str(path), verifiedBindings=len(hashes))))
