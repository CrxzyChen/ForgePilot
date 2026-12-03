"""Record accepted audio scope while leaving projection/load/performance gates open."""
import hashlib
import json
from pathlib import Path

root=Path(__file__).resolve().parents[2]
evidence='artifacts/engine-product/N08/host-services-verification-au51y6dh/direct-audio-owner-acceptance.json'
report=json.loads((root/evidence).read_text(encoding='utf8'))
assert report['status']=='PASS_ORDINARY_DIRECT_AUDIO_NOT_FULL_QUALIFICATION'
assert report['totalInputSamples']==1440
path=root/'docs/development/ENGINE-PLAN.json'
plan=json.loads(path.read_text(encoding='utf8'))
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
service=task['implementation']['serviceAutonomy']
stage=next(s for s in service['stages'] if s['id']=='audio-direct')
stage.update(status='VERIFIED_ORDINARY',evidence=evidence)
service['audioAcceptance']={'path':evidence,'sha256':hashlib.sha256((root/evidence).read_bytes()).hexdigest(),'status':report['status']}
service['verification'].update(audio='PASS_ORDINARY_DIRECT_OWNER',ordinaryPlayerStudio='AUDIO_STAGE_VERIFIED_ORDINARY',inputAndLifecycle='AUDIO_STAGE_1440_INPUT_AND_32_LIFECYCLE_CASES_PASS')
plan['goalService']['immediateDeliverable']='N08-02 service autonomy: audio direct verified; detached display projection then background load preparation and ordinary validation'
path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
section='''
## 2026-10-23 音频直达服务（普通入口已验证）

证据：`artifacts/engine-product/N08/host-services-verification-au51y6dh/direct-audio-owner-acceptance.json`。
普通 Player/Studio 的模拟提交直接进入现有 AudioService 有界可靠队列，窗口不再转发逐 Tick 音频或推进其时钟。
两端各4201条发布/消费，窗口转发0，退休后队列/在途/保留字节0；排队加准入最大1.6904/1.2639ms。
暂停/恢复保持有序，替换世界必须同时满足生命周期释放和音频消费代次；失败唤醒模拟并终结会话。
实际复现的旧世界声音在恢复时重启已修复：暖缓存回归原FAIL保留，冷缓存未复现不作为缺陷证明。

98项不同Rust用例（103次执行）、25项普通流程、1440输入、32项生命周期、12项设备音频/回录、
10项损坏控制和4项架构依赖检查通过。人工听音仍OWNER_DEFERRED。
两端各4200帧完整关联，CPU P95 10.729/10.2106ms，GPU主通道P95 1.662976/3.674112ms；
姿态输入P95 49.0379–61.4223ms，材质47.2941–51.3416ms，均通过现有100ms软件输入预算。
新状态呈现59.983668/59.981979每秒，各重复1Tick；呈现间隔P95 18.311/18.277ms，最大20.960/22.278ms。
独立提交端点窗口另有30.0665ms最大间隔，不能与呈现窗口合并归因。未证明整体输入或帧时改善。
窗口mixed/UI回调P95 0.053/0.062ms，消息派发P95 0.272/0.396ms；20次UI动作通过。

音频阶段VERIFIED_ORDINARY；展示转换与加载准备仍未完成，N08-02继续IMPLEMENTING。
稳定60Hz NOT_QUALIFIED，完整矩阵、60分钟和物理输入到光子NOT_RUN；原焦点中断及其他失败保留。
下一步迁移拥有独立版本输入的展示转换、相机绘制参数和视觉LOD，随后分离加载准备。
'''
for name in ['ENGINE-DEVELOPMENT.md','ENGINE-BASELINE.md']:
    path=root/'docs/development'/name
    text=path.read_text(encoding='utf8')
    if name=='ENGINE-DEVELOPMENT.md':
        text=text.replace('前三项目前均未完成；此前音频独立分流只代表不等待视觉准备，不代表绕过窗口。','音频直达普通入口已验证（见下方当前证据）；展示转换与加载准备尚未完成。此前音频独立分流的历史证据不代表绕过窗口。')
        text=text.replace('新阶段验收均 NOT_RUN；稳定60Hz','展示转换与加载准备验收仍 NOT_RUN；稳定60Hz')
    assert '## 2026-10-23 音频直达服务（普通入口已验证）' not in text
    path.write_text(text+section,encoding='utf8')
path=root/'docs/architecture/0032-asynchronous-game-host-services.md'
with path.open('a',encoding='utf8') as f:
    f.write('''
## 2026-10-23 音频直达所有者（普通入口已验证）

模拟提交直接发布到现有音频所有者：8个可靠槽（包含在途），单条8MiB，独立于展示队列的32MiB总额，5秒年龄上限。
音频所有者推进自己的已消费Tick；窗口只发生命周期控制。队列满时保留背压，失败唤醒暂停中的模拟并终结会话。
替换必须等窗口生命周期释放且消费者进入新代次后才恢复播放；不能因新世界获准而重启队列中的旧世界声音。
显式关闭设备后允许有记账的终结丢弃，不能复活输出；实际设备和线程退休仍需完成。
验收见`host-services-verification-au51y6dh/direct-audio-owner-acceptance.json`，性能资格仍未完成。
''')
print(json.dumps({'status':'AUDIO_ORDINARY_RECORDED_PROJECTION_LOAD_PENDING','evidence':evidence}))
