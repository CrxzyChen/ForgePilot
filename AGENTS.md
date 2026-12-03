# AI Game Kernel agent contract

当前交付依据[机器计划](docs/development/ENGINE-PLAN.json)修订 166（2026-11-19）。N18-02 已完成活动区留守角色的卸载与恢复。下一项任务等待负责人选择，N08-09 仅是独立性能资格游标。干净检出的协作检查见[贡献指南](CONTRIBUTING.md)。

历史主线（2026-11-18，计划修订164）。用户选定的 N18-01 已完成 Windows 制作与普通双端验收。活动区 /2 与动态行为模板 /3 允许同行角色随焦点跨区，完整 World 存档在新进程恢复同一代际。101 区地图、两万单位往返、独立包与旧组合拒绝见[验收](artifacts/engine-product/N18/01-cross-region-actors/acceptance.json)。原 102 项任务和 306 条验收保持。N08-09 仍是独立资格游标，下一项由用户选择。以下主线记录按其日期理解。

当前主线（2026-11-17，计划修订162）：N17-01新增3条验收通过。4个TypeScript、188条标准lint及Guest C1／Composition C4已逐项修复；旧失败日志保留。三桌面实际制作、普通Player／Studio和独立包通过。原101任务303验收保持；9431原检查中9400逐字节不变，31份原断言与身份保留。外围暂停，性能/设备/SDK/发行独立；Ubuntu使用更宽等待的功能回放，原固定时序三次失败保留。下一项待选择，N08-09仅资格游标。下文N16及更早结论为对应时点历史。

N17-01见[工程收敛合同](docs/development/contracts/N17-01-ENGINEERING-QUALITY.md)和[验收](artifacts/engine-product/N17/01-engineering-quality/acceptance.json)。UI的SourceHandoffUI按项目持提示/等待/退休token，旧chooser和迟到结果不能影响新项目；DocumentSession与原Coordinator继续持源及保存准入。Validation沿原schema生成静态JS和类型facade，无动态编译或CSP变化。SDK声明本体不改，精确登记N15已交付差异并保留原声明断言，发现/准入对齐显式pause/2。Runtime、Servers和Platform的2719份原生输入逐字节未改，Rust1930通过/0失败/225ignored及绑定构建仅在身份一致时复用，本轮未重跑Rust。原26文件50测试、7组语义回归、106项安装SDK、8组ADR0029门禁、33包695负例通过；三桌面Electron39组/9次预览和72条普通路径（独立包48、Studio24）通过；Ubuntu功能回放增加恢复等待，原固定时序失败不改判。

历史 N16-04 验收（2026-11-17，计划修订160）：N16-04新增3条验收通过。调试会话可显式完成当前Tick，在提交边界保存完整World，并以同源新会话恢复原Tick/状态。旧/7、纯进度/8、load/1和/2、默认拒绝及原断言/失败保持。三桌面实际制作、普通Player/Studio与独立Development/Release通过。原100任务300条、9419检查保持；暂停栈/VM堆、跨场景续栈和通用runtime.start持久化另列。外围暂停，性能/设备/SDK/签名独立，下一制作项待选择；N08-09仅资格游标。下文N16-03及更早为历史范围。

N16-04见[完整World调试合同](docs/development/contracts/N16-04-DEBUG-WORLD-PERSISTENCE.md)与[验收](artifacts/engine-product/N16/04-debug-world-persistence/acceptance.json)。Runtime唯一持有World/VM/solver，按需复用原完整检查点；Compiler提供同源插桩而不覆盖普通执行修订。Application新/9明确committed-world，严格恢复同release完整World，跨release仍仅沿原显式进度迁移。Host复核来源/停止身份、互斥、准备取消、提交后停止join和新会话交接；Storage/Platform保持原原子文件端口。UI将完成Tick、保存World、恢复World与玩法进度动作分开。完整World包含原持久化对象/组件/行为/系统状态、随机/输入/事件、游戏暂停、动画/音频逻辑及已支持物理/导航；不含暂停JS栈/VM堆、Presentation瞬态历史或设备/I/O句柄。 三桌面完整Electron39组/9次普通预览、90条普通路径（独立包60、Studio服务30）、新Host18组/原Host48组、真实并发停止9组和物理World9组通过。当前完整Rust1930通过/0失败/225ignored；原TS4、lint188和Guest C1/Composition C4失败保持。被替换的编码/写入/候选逻辑汇入唯一原实现，未增加第二套World、VM、迁移器或文件后端。

N16-03见[调试保存合同](docs/development/contracts/N16-03-DEBUG-PROGRESS-SAVE.md)与[验收](artifacts/engine-product/N16/03-debug-progress-save/acceptance.json)。Runtime唯一持有玩法进度，在原成功提交点发布只读观察；Application校验新纯进度封套，Host捕获当前session/revision/stop后准备可信写入进程，ready后再次核对来源与停止身份，再发一次commit。准备可取消；commit后停止必须等待真实结果，断链/超时报告未确认，不自动重试或伪造回滚。UI仅持写入意图/回执；Storage复用原锁/容量/原子替换，Platform不解释玩法。新进度通道256KiB与旧调试快照32KiB分离；普通Runtime无调试进度复制。三桌面完整Electron33组/9次普通预览、新Host18组、原组合/加载Host30组、72条普通路径（独立包48、Studio24）通过，包括/8同版本、跨版本、迁移拒绝重试及旧/7恢复。当前完整Rust1924通过/0失败/225ignored；原TS4、lint188和Guest C1/Composition C4旧失败保持。未增加第二套迁移器、VM、World或文件后端。

N16-02见[调试进度交接合同](docs/development/contracts/N16-02-DEBUG-PROGRESS-LOAD.md)与[验收](artifacts/engine-product/N16/02-debug-progress-load/acceptance.json)。`runtime.script_debug.load_progress`明确选择`native-save-evolution-debug-load/1`及当前session/revision/stop和普通预览槽位。Application复用完整原存档封套、精确兼容表、资源、schema和迁移校验，Host只传一次性候选并复核来源/代际，Runtime在未运行候选安装进度；候选成功后才取消旧未提交Tick、退休旧栈并接入新会话。准备失败保留旧停止；停止取消并等待候选退休；候选不入闲置worker池。UI只展示回执和真实局部变量，Storage/Platform原I/O不变。旧入口、原精确修订与旧格式拒绝保持；新入口不恢复或保存旧暂停栈，加载不改写存档字节，原Storage空锁侧文件沿用。三桌面完整Electron27组/9次普通预览、新Host15组、旧组合Host15组、普通交付36条（独立包24、Studio12）通过。当前源码完整Rust重跑1919通过/0失败/225ignored；原TS4、标准lint188及两项SDK旧失败保持，性能与设备资格独立。

## Current owner direction — 2026-11-17

N17-01 is DONE (ENGINE-PLAN revision162; docs/development/contracts/N17-01-ENGINEERING-QUALITY.md). TS4/lint188 and Guest C1/Composition C4 repaired; original failures/assertions retained. SourceHandoffUI owns only per-project UI intent/lifetime; static validation and SDK admission retain their owners. Native2719 inputs and SDK declarations unchanged. Three-desktop authoring and72 ordinary paths, including48 independent package paths, passed. Original101 tasks/303 criteria and9431 check identities preserved. Rust1930 passed/0 failed/225 ignored reused only under exact source/tool identity; not rerun here. Ubuntu fixed-time input rejection during restore remains a timing baseline, not a passed stability claim. Peripheral expansion PAUSED; performance/devices/SDK/signing independent. Await next owner selection; N08-09 is only a qualification cursor, not authorization or a Goal.

Preserve old-version behavior, assertions, evidence, ownership and cleanup; do not interpret old numeric budgets as permanent product limits. Establish real authoring workloads and measured costs before introducing explicit new capacity/semantic contracts with equivalent positive/negative tests. Missing features, conservative composition rejection, stale check preconditions and unrun qualification are separate. Prioritize actual game creation: capacity/checks, pause plus existing animation/audio, dynamic behavior templates, structured progress, basic script debugging, save evolution, ordinary end-to-end delivery. N13/CA/Web peripheral expansion remains PAUSED_BY_OWNER; SDK/device NOT_RUN, performance, full target GUI and distribution qualifications stay independent. No automatic N08/N09 work, continuous Goal, installation or publication is authorized.

## 项目审查约定（2026-11-18）

- 从一个具体玩法出发，沿普通 Studio 制作、保存、重新打开、预览调试和独立 Player 运行的相关步骤核对预期结果。记录创作者在哪一步受阻、影响哪些项目，以及可用的绕行方式。涉及容量时，记录实际工作负载和测得的开销。
- 从出现问题的入口追到相关的项目源、编译准入或 Runtime，确认谁持有权威状态。涉及保存、恢复或切换项目时，核对失败、取消和重试后的数据及会话是否仍可用。
- 每条发现记录复现条件、预期与实际结果、用户影响和证据位置。分别标明实现缺口、按合同拒绝、检查前提过时和环境未验证。功能、时序稳定性、性能、设备、SDK 和发行资格的结论各自对应其验证条件。
- 输出按影响排序的问题清单。数据丢失、旧项目回归、普通制作或交付中断优先，其次是可绕行但反复增加制作成本的问题。下一项实施任务由负责人从审查结果中另行选择。

## Authority

- `docs/MVP.md` defines product scope.
- `docs/architecture/*.md` contains accepted architecture decisions.
  `0028-single-game-sdk-and-engine-ownership.md` defines the sole SDK and engine ownership.
- `docs/design/STUDIO-UI-SYSTEM.md` defines the approved Studio shell design
  language and interaction-density contract.
- `studio/electron/renderer/studio-ui.tokens.json` is the machine-readable,
  versioned Studio theme baseline.
- `schemas/` files define the authoring and tool protocols.
- `lib/roadmap.ts` is the human-facing delivery status source.
- Game IR is authoritative; runtime ECS, physics, renderer, and editor state are
  derived and disposable.
- For game SDK work, check the selected manifest version and installed runtime
  contract. Game SDK is the sole SDK under ADR 0028; historical projects and SDKs
  are rejected without migration or fallback. Editor registration does not establish
  runtime support; keep shared template skills explicit about the backend.
  Distinguish engine internals, project compiler admission, guest SDK access and
  host delivery support; evidence for one does not establish the others.
  Describe rollback by the state it actually restores: component rollback does
  not establish solver or external-I/O rollback. Preserve failed-session handling
  where continuation cannot be guaranteed.
- When changing shared project instructions, edit the template source and verify
  that project initialization includes its referenced resources. For modeling
  knowledge upgrades, also maintain `studio/project/model-knowledge-plan.ts`;
  that migration is not a delivery path for unrelated gameplay skills. Update existing
  projects only against their installed contract, preserving local rules;
  generated build copies and historical evidence are not maintenance targets.

## Required workflow

Owner directive (2026-11-11): implement the ADR 0035 layered target using the
existing sole plan, starting with N11-01. Freeze current ownership, actual
dependencies, assertions and failure baselines, then advance N11 in dependency
order. Validate affected ordinary Studio/Player paths and retire each replaced
implementation. The preceding documentation-only restriction is superseded by
this explicit implementation request. Read architectureRevision.currentTask;
architectureRevision.performanceTask retains the separate N08 qualification.
N10 evidence stays source-scoped. Run `npm run check:engine:layers` for N11
package/module boundary changes; the existing ADR 0029 checks remain mandatory.
No historical Goal, installation or publication is resumed.

Owner directive (2026-10-17): unfinished R11–R18 advancement and the subsequent
D01–D06 continuation plan are CANCELLED/SUPERSEDED. Do not resume their Goal,
use their task dependencies, or import their progress into new development.
The sole active plan is `engine-product-development/1` in
`docs/development/ENGINE-PLAN.json`, with the development specification
`docs/development/ENGINE-DEVELOPMENT.md`, generated
`docs/development/ENGINE-CHECKLIST.md`, and current code baseline
`docs/development/ENGINE-BASELINE.md`. Owner directive (2026-10-23): construction
documentation is rebuilt around the responsibility-first target in ADR 0033,
`ENGINE-MAINLINE-ARCHITECTURE.md`, `ENGINE-IMPLEMENTATION.md` and
`ENGINE-VALIDATION.md`. Read architectureRevision.currentTask in the sole plan;
the new implementation sequence starts at N10-01, not N01-01 or archived N08
progress notes. Define responsibilities/state/contracts before execution strategy;
thread/task/scheduling choices are deferred to N10-08. Rebuild the runtime framework
within the sole runtime, reuse suitable engine capabilities, verify ordinary
Studio/Player paths and retire replaced orchestration. Original 33 tasks/99 criteria,
evidence, failures and deferrals remain valid within their source-bound scope;
they do not automatically qualify the new framework. No new runtime implementation
or continuous Goal is implied by documentation completion. The former R/D Goal
remains revoked. Do not stop at contracts, pure-function tests or repeated audits.

Existing code, accepted architecture, test identities/assertions, adopted budgets,
failures and explicit device deferrals remain valid inputs. Historical completion
does not automatically complete new tasks, and a new unchecked checklist does not
mean rewriting implemented features. Consult historical contracts only for the
specific behavior or evidence needed; never use them as the next-work scheduler.
Historical planning is indexed in `docs/history/README.md`; recoverable snapshots
are recorded in `docs/development/RESET-RECORD.md`. R10 remains historical
FRAMEWORK_ONLY; its scope is not expanded retroactively.

Use ADR 0029 for module dependencies and `docs/ENGINE-FRAMEWORK-WORKFLOW.md`
for current entry points and targeted checks. The sole runtime library is
`ai-game-runtime`; world and QuickJS are independent crates. Never recreate
`crates/script-host` or `studio/runtime` forwarding sources. Check real TS/Cargo
dependencies; target paths do not prove implementation. Keep original assertions
and actual failures/ignores; no fabricated success. Runtime owns backend SDK
adapters, guest owns VM/base world bindings; Player consumes runtime/core DTOs
and admission, never live world storage. Freeze changed contracts and failure
baselines before implementing them. No installation/publication is authorized.

1. For roadmap work, start with the active phase's earliest unfinished item.
   Explicit user requests determine the scope of other tasks.
   When a new request changes the immediate deliverable, complete that request
   before resuming applicable roadmap work; an active Goal does not override it.
2. Keep every external operation structured, addressable, and machine-readable.
3. Validate the changed behavior with checks proportional to its scope and risk.
4. Follow the fast-iteration policy below; reserve full gates for relevant
   cross-cutting changes or explicit acceptance requests.
5. Update `lib/roadmap.ts` only after evidence passes.
   For acceptance reports, verify actual case coverage, failures and skips;
   a PASS label or zero exit code alone is insufficient.

Continue authorized work through implementation, inspection and relevant fixes
until the requested deliverable is complete. A progress update or passing subtask
is not a stopping point. Ask only for missing decisions, new authorization or an
actual permission gate. Apply each phase's own acceptance criteria: a failure
baseline need not pass later performance qualification before implementation can
proceed. Keep unmeasured results explicit; do not expand a gate to unrelated work.

## Fast iteration (owner directive, 2026-09-14)

- Prioritize short edit/preview/feedback cycles. Make the requested change and
  show the result promptly; do not attach unrelated cleanup or features.
- For ordinary UI changes, use targeted formatting/lint/type checks and the
  relevant interaction or visual check. Do not automatically run `npm run check`,
  broad phase suites, or packaging. Add a regression assertion when it protects
  meaningful behavior; cosmetic edits do not require new test infrastructure.
- Reuse a suitable running development preview when available. Build only what
  is needed to view the change; do not replace or restart the user's active
  client automatically.
- Broaden verification when runtime, persistence, permissions, protocols or
  shared behavior change, or when a targeted failure indicates a wider impact.
  Explain the concrete reason; do not rerun passing checks without new evidence.
  Reuse evidence only when its source revision, runtime/tool version and tested
  scope still cover the change; historical passes are not current acceptance.
- Package, install, deploy or publish only when the user requests that outcome.
  A request to change UI is not a request for a release.
- Report what changed, the relevant verification, and any remaining limitation
  briefly. Ordinary UI iterations do not require roadmap or release updates.
- This owner-approved policy overrides unconditional full-suite, phase-gate and
  packaging requirements in the UI skill and design-system workflow below.

## Studio UI contract

- For changes to the Electron renderer, project manager, Workbench, panels,
  dialogs, menus, or visual interaction states, use
  `.agents/skills/maintain-studio-ui/SKILL.md`. Read the relevant design-system
  sections and nearby component patterns; review the whole contract for a
  global visual change or when first establishing the shell's design baseline.
- Preserve the approved Midnight Workshop tokens and component grammar. Do not
  change the global visual language unless the user explicitly requests a
  redesign.
- Use a targeted computed-style, geometry, interaction or visual check as
  appropriate. Run the UI contract or real Electron gate when the changed
  behavior requires it, following the fast-iteration policy above.
- This contract applies to Studio chrome, not to game HUD or game art; those
  remain governed by the individual game project's art direction.

## Reference-driven asset modeling

- For reference-driven 3D work, use the reference modeling skill and proactively
  supplement missing local angles, close-ups or structural views using the
  authorized image-generation workflow; do not wait for repeated user reminders.
- Generated references must enter the modeling loop: inspect, match model camera
  and common scale, overlay, compare multiple views, edit, and compare again.
  Align proportions and attachment landmarks before polishing surfaces.
- Preserve the original design as authority; check generated-view consistency
  and whole-asset proportions. Do not bypass upload restrictions or spending
  permissions, and do not mistake a generated sheet or passing tests for likeness.

## Framework performance contract (owner directive, 2026-09-24)

- Follow `docs/architecture/0027-framework-owned-runtime-performance.md` for
  runtime, SDK, resource, animation, rendering and scheduling changes.
- Use `docs/design/ENGINE-CAPABILITY-SCOPE.md` as the target engine boundary.
  Engine architecture is not constrained by existing games: version the SDK
  and content contracts when necessary; games may migrate or be recreated.
- Frameworks own ordinary SDK performance: reuse live state and versioned
  resources, avoid recurring full-world work, and keep slow simulation off input
  dispatch. Preserve isolation, validation and ordered authoritative ticks.
- ADR 0027 defines cost, invalidation and measurement obligations. Apply its
  relevant gates from `docs/testing/FRAMEWORK-PERFORMANCE-CONTRACT.json`, using
  neutral fixtures and measured exceptions, not game-specific fast paths.
  Pending gates remain NOT_IMPLEMENTED/NOT_RUN, never claimed as enforcement.

## Architectural prohibitions

- Do not expose renderer, ECS, physics, pointer, or array-index handles in the
  public protocol. Map them to stable semantic IDs.
- Do not make an editor-only or binary artifact the source of truth.
- Do not add a capability without a vertical-slice acceptance scenario.
- Do not couple headless simulation to a window, GPU, wall-clock time, or an
  unseeded random source.
- Do not bypass preview, validation, approval, audit, or rollback for AI writes.
