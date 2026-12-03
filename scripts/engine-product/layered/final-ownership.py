"""Audit the 21 real owners, transitive file moves and unchanged final test inputs."""
from pathlib import Path
import argparse,json,re,tomllib
from sources import ROOT,native_sources,host_sources,sha,write_new
p=argparse.ArgumentParser();p.add_argument('attempt');a=p.parse_args();b='artifacts/engine-product/N11/';out=ROOT/b/('final-ownership-'+a.attempt);out.mkdir(exist_ok=False);pins={}
def read(path):
 pins[path]=sha(ROOT/path);return json.loads((ROOT/path).read_bytes())
plan=read('docs/development/ENGINE-PLAN.json');n=native_sources();h=host_sources();assert n==read(b+'final-before-01/native.json') and h==read(b+'final-before-01/host.json')
tasks={t['id']:t for m in plan['milestones'] for t in m['tasks']};moves={};move_evidence={}
names=['simulation-moves-01','resources-moves-01','rendering-moves-01','rendering-owner-moves-01','rendering-owner-backend-moves-01','rendering-owner-diagnostics-moves-01','text-moves-01','audio-moves-01','audio-moves-02','audio-moves-03','storage-moves-01','upper-moves-01','views-moves-slice1-01','views-moves-slice2-01','application-moves-slice1-01','application-moves-slice2-01']
for name in names:
 path=b+name+'.json';j=read(path);j=j.get('moves',j) if isinstance(j,dict) else j
 if isinstance(j,list):pairs=[(r.get('from',r.get('source')),r.get('to',r.get('target'))) for r in j]
 else:pairs=list(j.items())
 for old,new in pairs:
  assert isinstance(old,str) and old.startswith('crates/'),(name,old)
  targets=new if isinstance(new,list) else [new];assert all(isinstance(t,str) and t.startswith('crates/') for t in targets),(old,targets)
  moves[old]=targets;move_evidence[old]=path
def resolve(path,trail=()):
 if (ROOT/path).exists():return [path]
 assert path not in trail,('move cycle',path,trail)
 candidates=[old for old in moves if path==old or path.startswith(old.rstrip('/')+'/')]
 assert candidates,('No recorded migration for missing current path',path)
 old=max(candidates,key=len);suffix=path[len(old):]
 return list(dict.fromkeys(t for target in moves[old] for t in resolve(target+suffix,(*trail,path))))
# Read actual Cargo declarations; no cargo/build workload during paired runs.
packages={}
for member in tomllib.loads((ROOT/'Cargo.toml').read_text(encoding='utf8'))['workspace']['members']:
 path=ROOT/member/'Cargo.toml'
 if 'target' in path.parts:continue
 d=tomllib.loads(path.read_text(encoding='utf8'));name=d.get('package',{}).get('name')
 if not name:continue
 rel=path.relative_to(ROOT).as_posix();pins[rel]=sha(path)
 dep=dict(d.get('dependencies',{}))
 for target in d.get('target',{}).values():dep.update(target.get('dependencies',{}))
 packages[name]=dict(manifest=rel,dependencies={k:v for k,v in dep.items()},devDependencies=d.get('dev-dependencies',{}))
assert len(packages)==29,len(packages)
roles={
'M01':('生命周期/替换阶段/终态/控制回执；ExecutionOwner 组合单 Runtime 与投影','ai-game-application','session.rs / replacement.rs / execution/','GameHost.application → GameSession；SimulationRunner → ExecutionOwner','不持 RenderScene/mixer；GameSession 不逐 Tick 搬运'),
'M02':('唯一权威时钟/输入/事务/提交/失败与恢复','ai-game-runtime','execution::WorldRuntime','Application execution → WorldRuntime → NativeExecution','不持 OS/GPU；只有一个 World/VM'),
'M03':('World 的 SceneInstance 成员/组件/关系；Runtime 安全点实例化','ai-game-world','scene::SceneInstance / SceneDefinition；runtime scene','SDK → Runtime scene/admission → World scene','源定义不可变；没有第二 SceneTree；物理模板/分区组合仍拒绝'),
'M04':('Behavior 绑定、回调/阶段权限；Guest VM 隔离','ai-game-runtime','behavior/{binding,calls}; script-quickjs','WorldRuntime 阶段 → Behavior → Guest 受控绑定','持久玩法状态进组件；不新增 VM 调度'),
'M05':('语义对象到服务句柄绑定、输入转换、阶段写回','ai-game-runtime','systems/{physics,navigation,animation,audio}','NativeExecution → Systems → 模拟 Servers','System 知道 World；Server 不知道 ECS/玩法对象'),
'M06':('已提交读模型/增量投影/快照；View 的视口/UI/显示版本','ai-game-presentation','ReadModel / Projection / View / frame / delivery','Application Commit → Presentation → Rendering/Audio','只读已提交数据；Publisher 在 Application；不持 GPU owner'),
'M07':('已显示命中、焦点、捕获、动作路由；UI 纯布局','ai-game-interaction','ui::Model；ui crate；player ui_host','Host 显示回执 → Interaction → Runtime 再准入','准备就绪不授权命中；不直接改 World'),
'M08':('2D/3D 物理世界、查询、角色与检查点','ai-game-physics','d2/d3::World','runtime systems::physics → ai_game_physics','仅领域 DTO；服务句柄内部使用'),
'M09':('导航网格/区域/障碍/路径跟随','ai-game-navigation','World / Follow','runtime systems::navigation → ai_game_navigation','导航请求/结果由 Systems 写回'),
'M10':('控制器/播放/采样/骨架状态；CPU 版本缓存外置 Resources','ai-game-animation','animation_instance / animation_controller','Runtime 权威采样；Presentation 独立显示采样','显示采样不推进权威动画时间'),
'M11':('RenderScene、pass、裁剪、材质、GPU 资源代际与退休','ai-game-rendering','Renderer / render_pipeline / gpu_wgpu','Presentation + player render_output → Renderer 服务操作','GPU 后端私有；CPU 内容不随 device generation 清空'),
'M12':('字体选择、排版、CPU 字形缓存/租约','ai-game-text','TextServer / font / flow / run','UI 度量注入；Presentation 文本 → Rendering atlas','不含 UI 布局状态或 GPU 上传'),
'M13':('PCM/播放/声部/混音/音频设备代际策略','ai-game-audio','AudioServer / backend::mixer','Presentation audio → Host port → AudioServer','原生流归 Driver；设备回调不读 World/文件或解码'),
'M14':('通用 CPU 读取、内容版本、任务/缓存/租约与预算','ai-game-resources','Pool / Task / source_cache / model_cache','领域 Context → Resources → Files 能力','领域解析留消费者；不持 GPU/device generation'),
'M15':('存档容器/作业/同槽顺序/结果；捕获和候选归应用/Runtime','ai-game-storage','StorageServer<W> / container / file_port','Application persistence → Storage → 注入 Files','不拥有活动 World 或候选安装；I/O 不等于权威恢复'),
'M16':('窗口和标准设备事件适配','ai-game-platform-drivers','window::{create,event,device_event}','Host OS event → neutral Platform DTO → Interaction','不做 UI/玩法路由'),
'M17':('设备/surface/提交/完成/健康与设备代','ai-game-platform-drivers','graphics::Graphics','Host device assembly / Rendering → Graphics','不拥有 RenderScene/资源策略'),
'M18':('默认端点/原生音频流/回调与实际停止','ai-game-platform-drivers','audio::DefaultStream / wasapi','AudioServer Device 端口 → Host assembly → native stream','不持播放策略/声部/混音 owner'),
'M19':('文件读写/锁/sync/rename/remove 原语','ai-game-platform-drivers','files；platform-api::Files','Storage/领域内容通过 Context 调用 NativeFiles','不解释存档槽位/游戏来源/快照'),
'M20':('单调时钟、事件等待、计时器、唤醒','ai-game-platform-wait','bounded / deadline / windows','Host owners → bounded wait/wake','不依赖 Runtime/World/领域包'),
'M21':('产品入口、设备/线程装配与可选诊断','ai-game-player','entry / bootstrap / host / diagnostics','Studio NativePreviewService / Player → 同一 Application','无第二运行库；环境/进程采样归 Host'),
}
records=[];corrections=[]
for row in plan['architectureRevision']['layeredTarget']['moduleMigrations']:
 ident=row['id'];role,package,api,consumer,limit=roles[ident];paths=list(dict.fromkeys(p for old in row['currentPaths'] for p in resolve(old)))
 for old in row['currentPaths']:
  if not (ROOT/old).exists():corrections.append(dict(module=ident,before=old,after=resolve(old)))
 sources={}
 for path in paths:
  q=ROOT/path;values=[q] if q.is_file() else list(q.rglob('*.rs'))
  for f in values:
   rel=f.relative_to(ROOT).as_posix();sources[rel]=sha(f)
 assert sources and package in packages
 declarations=[]
 for path in sources:
  if not path.endswith('.rs'):continue
  for line,text in enumerate((ROOT/path).read_text(encoding='utf8').splitlines(),1):
   if re.search(r'\b(?:pub(?:\([^)]*\))?\s+)?(?:struct|enum|trait)\s+\w+|\bpub\s+fn\s+\w+',text):declarations.append(dict(path=path,line=line,text=text.strip()))
 assert declarations,ident
 token={'M21':'NativeGameHostClient','M04':'behavior::','M05':'systems::','M16':'ai_game_platform_drivers::window','M17':'ai_game_platform_drivers::graphics','M18':'ai_game_platform_drivers::audio','M19':'ai_game_platform_drivers::files'}.get(ident,package.replace('-','_'))
 consumer_rows=[];own_prefix=packages[package]['manifest'].removesuffix('Cargo.toml')
 for path,digest in {**n,**h}.items():
  if not path.endswith(('.rs','.ts')) or not path.startswith(('crates/','studio/runtime-host/','studio/workspace/native-preview-service.ts')) or 'test' in path or (path.startswith(own_prefix) and ident not in ['M04','M05']):continue
  content=(ROOT/path).read_text(encoding='utf8').split('#[cfg(test)]')[0]
  for line,text in enumerate(content.splitlines(),1):
   if token in text:consumer_rows.append(dict(path=path,line=line,text=text.strip(),sha256=digest))
 assert consumer_rows,('Missing production consumer',ident,token)
 t=tasks[row['task']];assert t['status']=='DONE'
 evidence=[v for v in t['evidence'] if v.endswith('/acceptance.json')];assert evidence
 for e in evidence:read(e)
 records.append(dict(id=ident,module=row['module'],task=row['task'],ownerState=role,package=package,actualPaths=paths,api=api,consumer=consumer,boundary=limit,sourceHashes=sources,declarations=declarations,productionConsumerReferences=consumer_rows,manifest=packages[package],migrationEvidence=evidence))
assert len(records)==21 and {r['id'] for r in records}==set(roles)
retired={}
for task in tasks.values():
 if not task['id'].startswith('N11-') or task['id']=='N11-12':continue
 for e in task['evidence']:
  if not e.endswith('/acceptance.json'):continue
  j=read(e)
  for path in j.get('retiredPaths',[]):retired.setdefault(path,[]).append(e)
# Resources retired directory moves were recorded in their own source audit.
for path in moves:
 if not (ROOT/path).exists():retired.setdefault(path,[]).append(move_evidence[path])
remaining=[]
for path,evidence in retired.items():
 q=ROOT/path
 if q.exists():remaining.append(path)
assert not remaining,remaining
gates=read(b+'application-gate-paths-01.json')
gate_reuse=[]
for key,path in gates.items():
 j=read(path);changed=[s for s,v in j.get('hashes',{}).items() if not (ROOT/s).is_file() or sha(ROOT/s)!=v];assert not changed,(key,changed)
 if key=='layers':
  for s,v in j['cases'][0]['details']['serverAndSystemSources'].items():assert sha(ROOT/s)==v,s
 gate_reuse.append(dict(gate=key,path=path,status=j['status'],actualCaseStatuses=[dict(id=c.get('id'),status=c['status']) for c in j.get('cases',[])],allInputsUnchanged=True))
assert n==native_sources() and h==host_sources()
pins[Path(__file__).resolve().relative_to(ROOT).as_posix()]=sha(__file__)
write_new(out/'modules.json',records);write_new(out/'plan-path-corrections.json',corrections);write_new(out/'retired.json',retired);write_new(out/'packages.json',packages);write_new(out/'gate-reuse.json',gate_reuse);write_new(out/'inputs.json',pins)
write_new(out/'result.json',dict(status='PASS_SOURCE_BOUND_OWNERSHIP_AUDIT',modules=21,registeredPackages=len(packages),retiredPaths=len(retired),stalePlanPaths=len(corrections),implementationUnchanged=True,allPriorGateInputsStillCurrent=True,scope='Declarations and manifests supplement actual migration/test/ordinary evidence; no claim of standalone text analysis proving semantics. Corrections must be applied to current documentation.'))
print('OWNERS',len(records),'PACKAGES',len(packages),'RETIRED',len(retired),'STALE PLAN PATHS',len(corrections))
