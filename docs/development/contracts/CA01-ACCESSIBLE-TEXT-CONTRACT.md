# CA01：辅助文本只读合同与系统动作一致性

状态：DONE（只读辅助一致性合同）。2026-11-15。承接唯一计划的CA01，不新增或替换原80项/240条验收条件；N13-09-A1以及其他CA、N13-02/08/11、Web、性能/设备/发行资格独立。开工冻结：`artifacts/engine-product/CA01/before-01/`，原来源2606 native/1604 host、原Rust1831 PASS/225 ignored、TS4、GPU7 PASS/1 FAIL及历史失败保持。

## 有界交付

CA01按已审定的“实现编辑，或明确反映只读限制”选择后者：`accessibility-tree/1`的Host文本入口对系统辅助技术只提供**读取内容与聚焦**。原键盘/IME编辑、UI文档、选择和组合行为保持；不把辅助只读误用成游戏UI禁止编辑。系统不可宣称已支持SetValue、文本选择或光标写入；对直接调用的未支持操作也不得返回假成功。

不增加guest SDK、远程编辑协议、第二文档或新文本Server。完整辅助编辑/选择仍是明确代码缺口，归后续N13-09，不因关闭CA01的一致性问题升级为PASS。

| 所有者 | 独占状态／责任 | 调用边界 |
| --- | --- | --- |
| UI `crates/ui/src/edit.rs` | 已提交UTF-8文本、选择范围、16KiB原文档上限和原子编辑 | 继续由既有输入路径改文档；不持系统节点或辅助技术对象 |
| Interaction `crates/engine-interaction/src/text.rs`及`ui.rs` | 焦点票据、IME preedit、事件水位、已呈现UI身份与动作准入 | 原键盘/IME事件进入UI编辑；系统只能经Host重新请求聚焦，不绕过焦点/生命周期 |
| Presentation／Host | 原文本入口生命周期、不可变辅助Frame及安全点组合 | 拷贝有界内容到Frame；新场景、失败、后台、退出撤销旧桥/队列，不迁移文档权威 |
| Platform API／Drivers | `TextEntry`只读辅助合同；OS节点、端点身份、最多32个请求与退休 | 只把合同转换为系统只读元数据、读取/焦点接口；未支持写值/选择在原生适配层拒绝，应用回调仍作第二道拒绝 |
| Text／Rendering／Runtime | 原排版/CPU字形、GPU图集、玩法权威 | 无新增辅助编辑状态或依赖 |

辅助文本仍最多4096 UTF-8字节；超限保留`ACCESSIBILITY_TEXT_LIMIT`，不截断冒充全文。UI文档16KiB上限不改。`TextRun.character_lengths`沿既有Unicode scalar的UTF-8字节长度，保留中文/emoji/组合字符原断言，不假称grapheme选择或逐字几何。系统读接口自己的UTF-16/Unicode标量单位由已锁定适配库处理；本合同不接受任何来自系统的范围写入，不能用这些单位改UI选择。

## 系统合同

| 系统 | 元数据／读与聚焦 | 未支持写操作 |
| --- | --- | --- |
| Windows UIA | 原TextInput角色/内容、只读值和Text属性；SupportedTextSelection=None；Focus保持 | ValuePattern.SetValue以及TextRange.Select返回失败；不先入应用队列后返回S_OK |
| Linux AT-SPI | 文本可读，Editable状态撤销/ReadOnly状态明确；原Focus保持 | EditableText写值和Text的caret/selection写入返回false；不改变内容/焦点票据/选择 |
| macOS AX | 原文本可读/可聚焦；Value及SelectedTextRange setter不宣称可用 | selector准入和直接setter均拒绝转发。外部AX缺授权仍NOT_RUN，原生代码/普通路径不能冒充外部AX资格 |

应用层保留原`SetValue`拒绝断言、payload拒绝、32项队列、已退休回调和旧UI owner/revision检查。没有新增可写动作或放宽权限。旧系统可编辑元数据及假成功分支由显式只读/动作支持检查替换，不保留旁路。

锁定版本不升级：AccessKit 0.25.2及现有Windows 0.35.2、AT-SPI common 0.21.1、macOS 0.27.2。原生适配库对未支持操作的返回值必须核实；若需修正，在`third-party/accesskit-*`登记原始SHA、许可证和精确附加补丁，实际Cargo patch、源清单、变异检查均覆盖，不能私改全局Cargo缓存或仅改观察脚本。[UIA SetValue官方合同](https://learn.microsoft.com/en-us/windows/win32/api/uiautomationcore/nf-uiautomationcore-ivalueprovider-setvalue)以HRESULT区分成功与失败；应用内容不变不等于系统请求正确失败。

## 验收与清退

1. 原UI/Interaction/Platform断言不删不弱化；新回归验证只读元数据、不宣称写值/选择、无效payload/未知节点/超载/退休拒绝，及原UTF-8文档和IME规则。
2. 真实Windows UIA与Linux AT-SPI分别查询普通Player和Studio NativePreviewService：内容/角色/聚焦保持；Windows系统树证明值不可写，Sky按该元数据拒写，直接SetValue/Select的HRESULT由同一补丁的原生COM提供者测试另验；Linux验证写值不可用，直接执行光标/选择并检查false。普通Host前后原文和选择保持，原键盘/IME编辑仍有效。Mac原生构建/普通路径完成；外部AX授权缺口单列，不关闭CA10。
3. 当前源码各桌面普通Player／Studio、原无障碍/字体/窗口/生命周期路径及退出退休通过；其他目标原不支持合同不放宽。原包的source/hash/目标绑定，不能以旧二进制代替新实现。
4. ADR0029/分层门禁和针对本改动的原生返回值/元数据变异检查；实际Cargo解析到登记补丁。被替换分支不再可达，495登记旧路径仍不存在。
5. 文档/计划说明CA01关闭的是一致性，完整辅助编辑、Mac外部AX、TTS/高级字体/其他CA和性能/设备资格保持独立。

## 当前来源验收

机器证据：`artifacts/engine-product/CA01/acceptance-01.json`。原生来源2669项、Host1604项；三桌面同源构建及普通双Host完成，Windows系统树/Sky动作与原生COM HRESULT测试分项记录，Linux AT-SPI真实查询/拒绝返回通过。Mac外部AX仍NOT_RUN。完整辅助写值/选择未实现，归CA08；关闭CA01不改变N13-09-A1。

分层保留原679项并增加16项拒绝变异（共695）；原断言和495登记退休路径检查通过。原TS4诊断、GPU7 PASS/1 FAIL、历史SDK/静态矩阵失败及225 ignored保留。新脚手架编译/旧指纹/并发进程尝试失败及其后续分类均在证据中，不覆盖为成功。性能、实体辅助设备和系统矩阵独立。
