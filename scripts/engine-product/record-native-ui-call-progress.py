"""Bind the measured owner of previously unmapped callbacks; preserve qualification."""
from pathlib import Path
import shutil
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0], 'record-screenshot-observer-control.py', 'exec'))
aliases={};original_bind=bind
archive=Path(tempfile.mkdtemp(prefix='native-ui-call-plan-before-',dir=base))
for prefix in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
        p=root/prefix/name;s=archive/prefix/name;s.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,s)
        original_bind(s);aliases[(str(p),hashes[str(s)])]=str(s)
def bind(path,expected=None):return original_bind(aliases.get((str(Path(path).resolve()),expected),path),expected)
previous=base/'native-call-decoder-final-verification.json';prior=bound(previous)
assert prior['status']=='CURRENT_NATIVE_CALL_AND_CACHE_TASK_WALL_ATTRIBUTED_PRODUCTION_UNCHANGED'
contractpath=root/'docs/development/contracts/N08-NATIVE-UI-CALL-SCOPES.json';contract=bound(contractpath)
production={p:h for p,h in contract['sourceHashes'].items()if '\\studio\\'in p}
for p,h in production.items():original_bind(p,h)
gp=root/'artifacts/engine-functional/N08/native-ui-call-scopes/run-0Y52ef/result.json';g=gate(gp)
folder=base/'studio-engine-profile-prepared-HQxcUZ/capture-YwE93K'
raw=bound(folder/'result.json');a=bound(folder/'native-ui-call-scopes-analysis.json');seal=bound(folder/'cadence-browser-result.json')
bound(folder.parent/'prepared.json')
assert raw['status']=='PASS'and raw['exit']==dict(code=0,signal=None)and not raw.get('forcedCleanup')
census=raw['runningProcesses']['processes'];assert len({(p['pid'],p['birth'])for p in census})==len(census)==14
assert all(p['status']=='MEASURED'for p in census)and raw['retirement']==dict(checked=14,alive=[])
assert raw['measurement']['drawCallbacks']==4200 and len(raw['negativeControls'])==12
assert raw['measurement']['drawWindow']['samples']==raw['measurement']['commitWindow']['intervals']==3600
assert raw['rendererHardware']['attributes']['preserveDrawingBuffer']and not raw['rendererHardware']['attributes']['desynchronized']
assert raw['pause']['afterHold']==dict(tick=raw['pause']['tick'],status='paused')
assert raw['audioClosed']['liveCursors']==0 and raw['audioClosed']['starts']==raw['audioClosed']['stops']
assert seal['status']=='SEALED'and not seal['dataLossOccurred']and seal['bytes']<=33554432
assert seal['scalar']['frames']==128 and seal['scalar']['overflow']==0
assert(a['uiCalls'],a['nestedCalls'],a['unnamedCallbacks'],a['uniqueUIJoins'])==(128,384,128,128)
assert not a['unjoined']and len(a['negativeControls'])==9
f=a['fenceAssociation'];assert(f['completeFences'],f['associatedFences'],f['nativeTasks'],f['boundaryClamps'])==(125,125,237,4)
assert len(f['excludedFences'])==2 and not f['unassociatedNativeTasks']
for p in folder.iterdir():
    if p.is_file():bind(p)
bound(base/'native-ui-call-build-repair.json')
for p in base.glob('native-ui-call-*.log'):
    if not any(v in p.name for v in ['record','sync','planning','verification']):bind(p)
for pattern in ['native-ui-call-build-adapter-*','native-ui-call-anchor-fix-*','native-ui-call-capture-adapter-*']:
    for directory in base.glob(pattern):
        for p in directory.iterdir():
            if p.is_file():bind(p)
for p in(root/'scripts/engine-product').glob('*native-ui-call*'):
    if p.is_file():bind(p)
assert not(base/'native-ui-call-helper-lint.log').read_text(encoding='utf-8-sig').strip()
# Existing rejected mechanisms are relevant constraints, not a work scheduler.
for name in ['record-react-getter-progress.py','record-react-update-progress.py','record-native-message-tasks-progress.py','record-receiver-native-scopes.py']:
    bind(root/'scripts/engine-product'/name)
summary=(
    '对此前无源码位置的Electron消息回调新增隔离原生UI分段：128RAF/2286.5ms内128个FunctionCall全部与128次真实UI接收唯一关联，'
    '均位于ElectronRenderer Mojo父任务，无未匹配。128次接收平均0.31094ms/P950.6ms，接收校验累计4.9ms，surface应用34.9ms；'
    '其中build18.8ms、glyph准备8.2ms、颜色读取及赋值0.9ms，嵌套值不得相加，100us量化零不代表零工作。'
    'UI接收与缓存许可等待重叠23.308ms，占该次270.792ms等待8.61%；surface约19.986ms、glyph5ms、颜色0.4ms。'
    '因此确认了一个原生UI回调来源，但未证明其为主要延迟瓶颈，不更改原子画面复制或缓存主题颜色。'
    '125完整fence/237原生缓存任务匹配，2边界排除、4量化夹取保留；9新负控与原4200回调/3600测量/12负控、14PID身份回收通过。'
    'CPU回调P956.8ms、间隔P9533.2ms，均非完整帧或输入资格。'
    '首次构建因CRLF与多行LF探针锚点不匹配而失败，保留原脚本/日志/产物；独立v2适配器修复唯一锚点，未改生产。'
    '同步保留缓冲、RAF-only、主帧屏障、0/4ms两准备任务及固定原生UI画布不变；本轮无新生产优化或普通输入测量。')
nextwork=(
    '原生UI无源码回调已全部归属，停止重复此类广泛GC/消息/React普查。'
    '原生UI每帧平均约0.31ms且缓存等待占8.61%，主题颜色读取仅累计0.9ms，不支持缓存颜色、改原子画布或字体路径作为主要输入优化。'
    '复用已测React一致性检查→viewport-content getter→资源目标选择的具体调用归属，检查当前源是否仍做重复完整选择；'
    '候选必须有不同于已失败跨帧递归资源比较、单元素数组、隐藏面板、status ch宽度、布局读移位及GL检查合并的机制。'
    '先用实际已准入相邻发布验证完整调用成本和生命周期/错误等价，再决定是否进入普通输入对照；没有可测收益就不改生产。'
    '继续完成N08普通帧/输入资格，不把新诊断当作稳定性能通过。听音、管理员堆特权、131Rust忽略与无安装发布边界保留。')
report=dict(identity='n08-native-ui-call-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status='UNMAPPED_ELECTRON_CALLBACKS_BOUND_TO_NATIVE_UI_NO_PRODUCTION_CHANGE',productionChanged=False,qualification='NOT_RUN',
    previousVerification=str(previous),historicalSourceBindings=[dict(path=p,expectedSha256=h,snapshot=s)for(p,h),s in aliases.items()],
    contract=str(contractpath),productionSources=production,gate=str(gp),raw=str(folder/'result.json'),analysis=str(folder/'native-ui-call-scopes-analysis.json'),
    metrics=a['metrics'],cacheWait=a['cacheWaitUnion'],fenceAssociation=f,window=raw['measurement'],
    validation=dict(uiCalls=128,nestedCalls=384,uniqueCallbackJoins=128,unmatched=0,newNegativeControls=9,windowNegativeControls=12,
        callbacks=4200,measured=3600,normalProcessRetirements=14),
    findings=summary,next=nextwork,limitations=a['limitations']+['No new human flicker acceptance. Ordinary input last measuredP9589.4176ms/max111.6589ms is prior evidence, not a new measurement or claimed gain.'],
    hashes=hashes)
out=Path(tempfile.mkdtemp(prefix='native-ui-call-progress-',dir=base))/'result.json'
with out.open('x',encoding='utf-8')as f:json.dump(report,f,ensure_ascii=False,indent=2);f.write('\n')
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath)
task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append(summary);task['implementation']['remaining'][0]=nextwork
planpath.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=report['status'])))
