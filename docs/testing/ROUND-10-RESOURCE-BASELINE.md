# R10 资源边界基线

2026-09-24 · P59-01部分证据，性能资格NOT_RUN。

先运行`npm run check:r10:animation-fixture`，再运行`node scripts/check-r10-resource-baseline.mjs <该轮证据目录>`。执行器核对输入报告类型、成功状态及Player二进制哈希，将4材质夹具复制到新诊断目录，只修改副本。

固定输入为两个实例共享4个材质网格和同一导入描述符，1280×720、Tick30。以下序列执行3次：未变资源渲染；修改网格GLB的generator元数据且保留合法格式与长度；修改导入源GLB的generator元数据；临时移走被引用网格；修改无关文本；恢复原资源。变更通过内容校验发现，不依赖破坏文件语法。失败必须非零退出、有对应诊断且不产出截图；成功必须与原基准图像SHA256完全相等。每项保存stdout/stderr、耗时及资源哈希。

结果：`artifacts/r10-resource-baseline-M9rxpS/result.json`，18项全部PASS。网格变化报Published animation mesh changed，导入源变化报Animation snapshot file changed，缺失文件返回读取失败；恢复与无关修改不改变图像。首版变更了索引字节，提前触发GLB语法校验，未覆盖预期内容哈希路径，已改成合法元数据变化重测。

这是加载边界基线。每次渲染是新进程，**不能证明驻留缓存失效或只重建依赖闭包**。没有验证加载中取消、项目切换、设备代际、100轮回收和内存预算，也没有以本结果将FPG-02或P60-02标为通过。后续持久资源实现必须保留这些拒绝与恢复语义，并增加同一会话内的版本与工作量断言。
