# P59-04 能力描述 Schema 与发现入口

状态：定向实现及验证通过，P59-04整体仍IN_PROGRESS。

四个历史内置Schema ID此前没有对应文件。现补齐core、2d、3d、ui Schema，
以共享capability-descriptor/1约束描述结构，并校验能力ID、Schema ID与组件
所属能力一致。字段默认值按number/string/boolean/vec2/vec3等类型校验；
未知元数据、无稳定ID拾取、缺少命令/测试/版本等拒绝。

Schema允许不完整描述如实携带空buildMetadata；现有UI的该字段仍为空，
admission继续报告缺失。声明complete时空构建元数据拒绝。没有用占位内容
填平缺口，也没有把Schema可解析视为运行时实现或资格通过。

普通capabilitiesFor入口使用一次懒编译的Ajv校验器。七份Schema以静态导入
随JS打包，发现过程无需扫描源码Schema目录。错误返回
CAPABILITY_DESCRIPTOR_INVALID及独立错误详情；命令和测试资源解析仍由
独立的受信目录检查处理，普通发现的references仍可为NOT_CHECKED。

冻结预期：R10-CAPABILITY-SCHEMAS-v1.json；源码引用更新版为
R10-CAPABILITY-REFERENCES-v2.json，保留v1未解析基线。证据：

- `artifacts/r10-capability-schemas-v1/run-PPBEjb/result.json`：四类真实描述、
  每类21个负例、完整声明缺构建信息拒绝，Schema迁移目录引用闭合。
- `artifacts/r10-capability-references-v2/run-rRTTwT/result.json`：四个ID解析，
  未知Schema/命令/测试、重复ID及越界目录拒绝。
- `artifacts/r10-capability-admission-v1/run-5Lcey0/result.json`：完整性门禁回归。
- `artifacts/r10-runtime-capability-discovery-v1/run-vVYlS5/result.json`：普通命令
  与实际stdio MCP发现一致，保留原生支持/未选择/不支持/无效配置分流。
- `artifacts/r10-capability-schema-bundle-v1/run-KZ3sOD/result.json`：独立目录新
  Node进程仅含打包JS与测试入口，无源码和Schema目录，四类发现及返回值隔离通过。

类型与lint通过。以上不是安装版完整验收，也不是测试报告可信绑定、运行时
完整能力或性能资格。未修改R8/R9历史验收，R10分子不增加。
共享人工/AI写入及事务保护回归通过，证据
`artifacts/r10-native-write-parity-v1/run-EF55zQ/result.json`。
