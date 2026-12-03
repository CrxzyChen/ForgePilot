# R15 窗口内存测量说明

2026-10-03；属于P83-02施工，未授予性能资格。执行时保持冻结父合同与窗口测量合同，缺证据仍为NOT_RUN。

参考机实际提供GPU Process Memory的Dedicated Usage、Shared Usage、Local Usage、Non Local Usage、Total Committed。探测读取240个实际计数样本，状态均0且数值有限/非负；这只证明计数器可访问，没有测量本轮游戏窗口。

Microsoft说明按进程的GPU内存包括跨进程共享资源，因此各进程相加可能重复计数。测试自有进程组总和应标为保守上界，不能称为去重物理驻留；适配器/进程地址须保留。参见[GPU内存计数语义](https://devblogs.microsoft.com/directx/gpus-in-the-task-manager/)。

Microsoft也记录部分Windows系统的GPU Process Memory计数可能在资源重建后错误增长，并建议受影响时使用WPR/WPA或任务管理器Performance数据核对。计数器存在或状态0不证明其正确；异常须保留并独立验证，不能估计扣除。参见[GPU进程计数已知问题](https://learn.microsoft.com/en-us/troubleshoot/windows-client/performance/gpu-process-memory-counters-report-wrong-value)。

查询D3DKMT_QUERYSTATISTICS_PROCESS_SEGMENT_INFORMATION的官方文档明确标为保留给系统、不得使用；不通过复制非公开结构绕过。参见[官方结构说明](https://learn.microsoft.com/en-us/windows-hardware/drivers/ddi/d3dkmthk/ns-d3dkmthk-d3dkmt_querystatistics_process_segment_information)。

引擎缓冲字节、驱动进程内存、适配器消耗及物理驻留分别报告。自有进程身份必须包含PID和启动身份；用户活动Studio、浏览器以及其他应用不纳入测试进程组、不重启、不改变其显示或电源策略。读到缺失、错误或已退出进程不能伪装为零字节成功。

真实CPU/RSS、冷启动/关闭、输入到合成像素、重复开合后增长和最终交付资格仍需独立实际窗口证据。本说明不变更父预算，不完成P83-02，也不把计数器探测计为引擎能力。

线程归因使用只读 `OpenThread(THREAD_QUERY_LIMITED_INFORMATION)`，再核对 `GetProcessIdOfThread` 与自有PID。`GetThreadTimes` 的创建时间及内核/用户CPU以实际100ns计数读取；线程ID必须与创建时间一起匹配，线程描述仅是可变、非唯一标签。`GetThreadDescription` 返回内存以 `LocalFree` 释放，线程句柄以 `CloseHandle` 释放。参见 [线程CPU与创建时间](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-getthreadtimes)、[线程所属进程](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-getprocessidofthread)、[线程描述及释放](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-getthreaddescription)。

观察前后核对进程启动身份；线程消失、ID复用、权限/API错误保持NOT_RUN。不同线程读取发生在不同瞬间，进程CPU和线程之和不强行修平；新建/退出线程、未匹配部分及实际读取前后呈现/Tick范围保留。不得由空线程名推断其为驱动。Htfmg1/vchC6j中native-simulation约63%、main约37%的归因只适用于所测Release父级夹具和暖态区间，不能作为固定预算通过或替代完整窗口资格。
