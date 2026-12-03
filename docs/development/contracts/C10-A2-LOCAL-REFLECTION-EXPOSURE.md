# C10-A2 · 局部反射、曝光与室内外过渡

2026-11-06，实施前冻结。唯一计划的 C10-A2；C10-A1 的来源绑定验收、C04 保存长尾及全部性能/设备欠账保留。合同本身不构成能力交付。

## 责任与数据源

Game IR、显式静态贡献者、灯光、材质、捕获设置及相机曝光设置为源。离线捕获复用唯一 Player 的普通 HDR 场景管线，六个方向依序渲染；生成可重建的线性 HDR 派生资源。编译准入负责版本、声明和完整依赖闭包；普通资源服务负责有界读取、内容哈希、解析、取消及源校验。设备 owner 持有镜面 atlas、上传进度、GPU 统计和曝光历史，世界与 SDK 不持 GPU 句柄。无新运行时、模拟线程或窗口同步读回。

静态局部反射按接收表面世界位置选择、盒投影及混合；不能按相机位置为所有物体替换天空。曝光是相机成像策略，区域只调整目标范围/补偿，不改物理光强或 HUD。耗时捕获只属显式离线构建，普通帧不能进入捕获等待。

## 反射版本与边界

- 保持 game-sdk/2、game-project/10 和 native-player/15。`rendering.localReflections` 必须显式为 `native-reflection-probes/1`；无选择或错误版本拒绝新声明。资源 catalog/5 新增 kind `reflection-probes`，路径以 `.reflection-probes.json` 结尾；旧目录范围不扩展。
- `render:reflection-probes` 为唯一 directional-light 对象的可选 companion，精确字段 `version`, `resource`, `intensity`；版本如上，resource 为语义 ID，intensity 有限 0–4。方向光 DTO `reflectionProbes` 引用完整目录身份。禁用声明仍校验，缺失、重复、非法 owner 和版本冲突不能绕过。
- 资源精确字段：`version: native-reflection-probes-resource/1`, `bakerVersion: reflection-capture-gpu/1`, `source`, `resolution:64`, `mipCount:7`, `layout:mip-face-row-rgba16`, `probes`。`source` 与 A1 同形，含 contributors（最多1024项 id/signature）、lightingHash、dependencies（最多128项完整引用）。每个 probe 精确为 `id`, `capturePosition`, `boxMin`, `boxMax`, `blendDistance`, `intensity`, `rgba16`。
- probe 数量1–4，唯一语义 ID。三个世界坐标数组长度3、各值有限且绝对值≤100000；各轴 boxMin < boxMax，capturePosition 必须严格在盒内。blendDistance 有限正数、不大于最短盒宽一半；intensity 有限0–4。盒是显式世界轴对齐捕获体积，不隐含父对象变换；改变捕获设置须重新生成。动态接收对象变换不改变捕获源。
- 每 probe `rgba16` 是线性 Rgba16Float 的 u16 位模式，顺序 mip→面→行→像素→RGBA；面顺序 +X,-X,+Y,-Y,+Z,-Z。每张完整 mip 链131064个u16，262128B，必须有限、RGB非负、alpha在0–1。禁止把色调映射后的8位截图冒充HDR。文件≤8MiB；4个局部1,048,512B，加全局 cube 的 atlas1,310,640B；CPU解析、旧新数据和GPU旧新atlas同时驻留均按实际容量计账。
- 签名复用规范化数字规则，但仅剔除反射自身绑定，保留光照探针绑定及其内容依赖。实际贡献依赖＝资源声明闭包＝当前目录身份。静态贡献者不驻留、发生变化或缺失时明确失败；不消费陈旧捕获。动态物体、蒙皮、粒子、水面不进入静态贡献者；首版固定捕获拒绝动态昼夜/天气场景并用，无选择的现有动态天空路径保持。

## 镜面执行与资源生命周期

现 mesh 管线已使用16个 sampled textures/4 bind groups。binding11 改为统一 CubeArray：第0个cube保留全局，1–4局部；不新增 sampled texture 或 bind group。binding22 为局部参数有界缓冲。显式核查 CUBE_ARRAY_TEXTURES 支持，不静默降级。提取唯一 specular owner，清退环境原单镜面 cube 专属存储；环境仍拥有 diffuse/BRDF。全局无局部图像应保持原采样结果。

沿反射方向求世界盒出口，以出口减捕获中心修正采样方向。盒内按离边缘距离形成连续权重；最多4个源归一化混合，剩余权重使用全局。盒外显式使用全局。局部强度不得受全局 tint 重复缩放。SH探针替换环境漫反射，镜面单独计算，不通过相减重算 diffuse 的旧方式叠加。

GGX 粗糙度预滤波在离线捕获阶段完成，复用现有面方向/Hammersley/GGX算法。运行读取/上传复用现有配额，不提高全局预算；有界提交全部层/mip后才发布新代。版本切换、设备丢失、取消、晚到完成和退出按 owner 退休；未就绪的声明不能继续画旧 key，稳定帧不读取、不捕获、不重复上传。

离线入口 `--capture-reflection-probes-stdin` 消费 `reflection-probes-capture-request/1`，精确字段为 `version`、完整 `scene-preview-source/1` 的 `source` 和 `settings`。source 经既有普通编译项目与零 Tick 准入，不接受未准入的快照替代。settings 使用 `reflection-probes-capture/1`，声明 contributors、probes（id/capturePosition/boxMin/boxMax/blendDistance/intensity）、near/far；near≥0.001 且 near<far≤100000。分辨率64、7级粗糙度、每样本128个GGX方向固定。选中的静态贡献者含动画、水面或粒子时拒绝，未选中的动态对象不进入离线捕获；普通游戏仍保留它们。创建新派生文件与含设置、快照哈希的来源 sidecar，不覆盖旧版本。

捕获背景忠实使用普通源所选相机的有效线性清屏色（复用 `snapshot_3d_clear` 的选择与缺省规则），该 RGBA 同时纳入反射灯光签名；改变背景使旧捕获失效，相机曝光参数不改变线性捕获签名。当前静态环境 IBL 没有对应的 latlong 天空背景 producer，不把 IBL 当作已实现的天空背景，也不人为合成 HDR 天空。动态昼夜/天气首版不参与静态捕获；材质图编译器在验证 DAG 时标记 `uses_time`，静态捕获拒绝实际解码材质中依赖 time 的程序，普通静态材质图继续支持，不能只按对象未挂动画而判断静态。A1 漫反射签名排除反射绑定，反射签名则保留 A1 绑定与资源依赖，避免循环来源。库存中显式标记 `resourceBudget`，已计入资源预算的 active/pending atlas 仅在观测总量中计一次；设备专属曝光缓冲另行计入，不扩大资源预算。

## 自动曝光与空间区域

`rendering.cameraExposure` 精确选择 `native-camera-exposure/1`。新增 `render:camera-exposure` 相机3D companion，与同相机旧 `render:camera-imaging` 禁止共存；原 camera-imaging/1 数据、手动EV、图像和执行路径保持。

新相机组件精确包含 `version`, `toneMapping`, `minEV`, `maxEV`, `compensationEV`, `keyValue`, `brightenHalfLifeSeconds`, `darkenHalfLifeSeconds`, `lowPercentile`, `highPercentile`。version 如上；toneMapping linear或reinhard。EV均有限[-8,8]且min≤max，keyValue [.001,1]，半衰期 [.01,10]秒，0≤low<high≤1。

`render:exposure-zone` 精确包含 `version:native-exposure-zone/1`, `halfExtents:{x,y,z}`, `blendDistance`, `priority`, `minEV`, `maxEV`, `compensationEV`。创作端 halfExtents 复用既有 vec3 字段，投影后为三元素数组，不新增 World 数组字段。各半径为正常有限 f32，范围 [2^-126,100000]；blendDistance 同样≥2^-126且≤最短半径，priority整数[-128,127]，EV如上；世界变换有限可逆，完整支持旋转/缩放。最多64区域（包含禁用声明），禁用声明也准入，投影区域 ID 使用稳定对象 ID。按优先级从低到高分组，同组权重归一、组权重min(1,sum)，连续覆盖目标范围/补偿；不直接跳变最终曝光。

投影相机 `imaging={version:native-camera-imaging/2,toneMapping,autoExposure:{version,minEV,maxEV,compensationEV,keyValue,brightenHalfLifeSeconds,darkenHalfLifeSeconds,lowPercentile,highPercentile},zones:[{id,worldToLocal:[16],halfExtents,blendDistance,priority,minEV,maxEV,compensationEV}]}`。相机必须显式选择新模式；区域附给自动相机，所有身份与矩阵由权威提交派生，不将渲染历史写回世界。

HDR resolved→固定128×72（最多9216样本）统计→256桶log2亮度[-12,16]→分位截尾平均log亮度→目标EV→按明暗半衰期适应→display。HUD在display叠加，不参与统计或曝光；禁止普通帧CPU读回。计算节点按资源依赖入既有图，不固定插入中央特效分支。手动模式不做统计/适应。

呈现时钟私有于渲染，不向模拟引入墙钟。暂停/隐藏/恢复重锚delta，暂停期间冻结历史；源会话/相机身份或设备代变更重置历史。使用已有视觉邮箱交付暂停策略，避免逐帧反向锁控制器。仅成功提交消费时间步，acquire失败/丢帧不推进GPU历史。离线同镜头与捕获使用显式固定曝光/确定步长，不让离线耗时改变图像。大delta有界，不能积攒后台暂停时间导致恢复瞬跳。

## 验收与清退

先保存源/二进制/原失败基线。定向检查精确版本、关闭但非法声明、目录/依赖/源变化、捕获位置/容量/half非法值、区域变换、取消/过期、暖缓存及旧新预算。实际GPU验证真实HDR六面及粗糙度预滤波、盒投影、动态金属物跨盒/门洞、重叠平滑与全局回退；自动曝光亮暗切换、分位过滤、pause/resume/source重置、HUD不变和手动旧图一致。

研究站内外完成普通Studio/Player动态接收物、曝光过渡、输入、存读档及资源回收；荒野商路保持原大图跨区/昼夜/天气兼容。编辑端有明确选择/参数/资源ID与失效反馈；离线生成使用普通编译源并保留可再生输入。导出资源闭包和离库运行使用已有发布/导入能力。每步按实际范围记PARTIAL，只有普通纵切和实际画面完成才可限定通过。动态反射捕获、SSR、完整GI、HDR显示器、设备矩阵和稳定60Hz不因本项完成自动获得资格。
