# Octopus 隔离源码构建候选

这是完整模块迁回的首个构建候选，不是当前 DSH 发布入口。真实上游模块、静态文件和锁文件来自 `../reference/upstream-v0.13.13/web/`；候选只输出本目录 `dist/`，不读取 legacy，不替换 `../lib/client.js`。

`src/client.tsx` 导出 `mount(container, host?, options?)`、`setVisible(container, visible)`、`updateHost(container, state)`、`unmount(container)`、`loadUpstreamApp()` 和 `loadFloatingModal()`。前两参数兼容原入口；第三参数仅接受 `{ page: 'diagnostic' | 'model' | 'log' | 'log-settings' | 'app' }`，省略 options 或使用 `{}` 时默认诊断壳，不挂模型页、不发后端请求。null、数组、非对象、未知字段或无效 page 在 DOM/QueryClient 创建前拒绝。返回的清理函数只释放自己那次挂载。调用方可把 container 放在自己的 ShadowRoot 内，并自行载入生成的 CSS。

显式 `mount(container, host, { page: 'model' })` 才在实例 QueryClient 下挂载 ModelConfigProvider 与 ModelConfigPage；Page 自带完整样式，入口不额外挂载 ModelParameterStyles，后者仅保留公开导出供其它组件使用；该模式会按模型工厂的正常逻辑请求模型数据，也提供保存等业务操作，本文的验证仅使用离线 stub，没有连接真实后端。它不挂上游 App/登录页、不注册 Service Worker。模型页选择在挂载时复制保存，updateHost 不改变视图、portal 或 QueryClient 身份。需要切换模式时先卸载再挂载。

`loadUpstreamApp()` 使真实上游页面图参与构建，只有显式调用才动态加载，不自动渲染。不要在完成宿主 transport/登录/portal 等迁移前渲染其中的 AppContainer。原上游 main.tsx、index.html、public/sw.js 仅保留为参考源码/资源，候选构建入口不引用它们。

`src/components/modules/model/config-ui.js` 是 `../lib/model-config-ui.js` 的机械镜像，只增加命名导出。唯一编辑来源仍为后者；构建先运行 `scripts/check-model-source.mjs` 拒绝漂移，不能分别编辑两份。

## 显式宿主状态接口

`mount(container, { scheme: 'dark', locale: 'en' })` 可传初值；省略字段默认 `light / zh_hans`。`updateHost(container, { locale: 'zh_hant' })` 只更新该实例的指定字段。支持 scheme `light/dark`，locale `zh_hans/zh_hant/en`；不接受 null、数组、未知字段、其它字符串或显式 undefined 值，无效更新整体拒绝，不部分应用。卸载后的 updateHost 无效果；旧 disposer 不影响重新挂载的实例。

主题默认 system，跟随传入 host.scheme；显式选择 light/dark 优先，使用 legacy 的 `octopus-theme` 存储键。语言默认 system，跟随 host.locale，兼容 `octopus-settings` 的 Zustand JSON 格式；provider 的 `useLocaleSelection()` 提供显式选择与恢复 system。每个已挂载 provider 持有自己的选择，写入持久化仅影响未来挂载初值，不向其它实例广播。宿主更新不写本地偏好。主题 class/colorScheme 与语言 lang 只写各自 surface，未传 scope 的 provider 不写 document，也不监听全局 media/storage 事件。调用方可提供已解析的宿主状态，或在mount后调用 `bindHostState(container, ctx)` 绑定当前DSH Context。后者只读theme.getTheme()/theme/change与locale.getSnapshot()/subscribe，不写宿主偏好；隐藏保持同步，unmount释放，旧disposer和晚回调不影响新绑定/新实例。未挂载容器调用会抛错，绑定失败回收部分订阅；尚未注册真实Slot自动调用。

Appearance 页面已改用实例 `useLocaleSelection()`，三语选择及恢复 system 的回调通过离线测试；已由app模式的设置页挂载。主题过渡及真实Slot自动绑定仍待迁回，只读宿主订阅桥已接入显式bindHostState接口并通过离线验证。入口正常 re-export ModelConfigProvider/ModelConfigPage/ModelParameterButton/ModelParameterStyles，使模型运行适配模块进入候选构建图；仅第三参数显式选择 model 时挂载模型业务组件。

## 公共 Portal 容器

入口导出 `PortalProvider`。在调用方的 React 树中使用 `<PortalProvider container={portalRoot}>...</PortalProvider>`，可为 TooltipContent、PopoverContent、SelectContent 提供同一实例的浮层容器；容器可为 Element 或 DocumentFragment（包括 ShadowRoot），未提供 provider 时保持 Radix 默认行为。三个 Content 也支持显式 `container`，优先于 context；显式 null 传给 Radix 使用其默认行为，undefined 则继承 context。容器不会作为 DOM prop 传给 Content。不存在模块全局容器，嵌套 provider 和不同 React root 互不覆盖。

Tooltip/Popover/Select 的适配只传递 Portal 的 container，没有改变 Content 的样式、事件、定位、动画或子节点。后续 morphing-dialog 适配已接入相同容器：有容器时绝对定位，无容器保留 body/fixed 回退；键盘使用所属文档与 ShadowRoot 焦点，退出节点不消费 Escape，不锁全局 body。外点 hook 使用 composedPath 识别内部点击。源触发器持续打开时仍为非 Motion 隐藏占位，layoutId 和动画参数保留。外层候选浮窗现已接入关闭后的触发器焦点返回，真实 DSH launcher 接线仍待完成。拖拽实现仍未迁回。候选 shell 现在为每实例创建专用 portal 并挂载 PortalProvider：surface 使用 relative/isolate 定位边界，React 内容和 absolute inset-0/z-index 50 的 portal 互为子节点；空 portal 使用 :empty 隐藏，不设置 pointer-events:none，保留模型工厂绝对定位抽屉的交互。卸载移除自有 surface 及其内容和 portal。容器需由调用方提供有效高度，真实浏览器中的尺寸、层级和点击仍待验证。离线测试执行实际 provider 与 wrapper，并对照上游 JSX 验证内容 props 不变，不等于真实浏览器内的浮层布局验收。

## 工具与命令

实测工具为 bundled Node 24.21.0、pnpm 11.28.5，packageManager 固定该 pnpm。依赖保持上游锁，安装命令为 `pnpm install --frozen-lockfile --ignore-scripts --store-dir ./node_modules/.pnpm-store`；未执行依赖生命周期脚本，store 仅在本候选目录。`.npmrc` 禁止包管理器版本自动下载切换。

在本目录执行：

```powershell
pnpm exec tsc --noEmit
pnpm run build
pnpm test
```

构建会验证工厂镜像、检查整个 src 的 TypeScript，再用 Vite 生成 ES 模块入口、上游动态页面 chunks、CSS、source maps、public 静态资源与 `dist/source-inputs.json`。该 JSON 列出真实模块输入，包括依赖模块；Vite 不读取 legacy 或候选目录外的业务源码。上游构建配置中的 git 元信息探测、Go static/out 输出、Service Worker 修改、gzip 删除原文件插件均不用于候选。Node 下限暂沿用外层 >=22.19.0；本次执行矩阵只实测 Node24.21.0。

生命周期测试用真实 TypeScript 入口转译与隔离模块依赖，验证容器所有权/provider 顺序、重复 mount、query/root 清理和过期 disposer。它不等于浏览器布局或 Shadow DOM 拖拽验收。

## 本次实际验证

拖拽补丁与实例根阶段：179/179 Node测试、工厂镜像、TypeScript与生产构建通过。`@hello-pangea/dnd@18.0.1` 通过版本限定 pnpm patch 同步修改包内 source、实际运行的 ESM/CJS 与类型声明；workspace 记录精确 `patchedDependencies`，锁文件由 pnpm 生成并含 `patch_hash`。离线冻结禁脚本安装后，安装目录带 `_pa_`，ESM/CJS 各 6 处、`dnd.d.ts` 1 处、`src/view/dnd-root.ts` 5 处带 `getRoot`。成员列表把所属 DOM 根交给 `getRoot`，预览改挂实例 Portal 并抵消偏移与非等比缩放，保留库的拖拽层级；提交顺序、取消与同位置不提交未改。产物来源 4112 处理输入、1240 输出模块、75 块、105 第三方包，仍缺 scrollbar 精确许可全文。真实生产 ShadowRoot 键盘拖拽与真实 DSH 加载尚未验证。

分组成员面板阶段：165/165 Node测试、工厂镜像、TypeScript与生产构建通过。成员面板挂入所属Portal，以局部坐标抵消偏移和缩放，限制短容器高度；挂载后立即测量，ResizeObserver与外层滚动合帧更新，成员内滚动不测量，无持续RAF轮询。标题支持二次点击及Enter/Space，内部控件和面板内点保持，外点收起。最终生产浏览器覆盖真实ShadowRoot浮窗的偏移/scale(.8)/短容器、键盘与aria-expanded；源码浏览器覆盖实际双实例Group搜索草稿隔离及切页保留，两种模式reactErrors均为空。仓库check-clean-build命令实际完成离线冻结安装345包、165项测试及构建，171个产物哈希一致，锁文件不变。来源记录4111处理输入、1239输出模块、75块、105第三方包，仍缺scrollbar精确许可全文。DnD库ShadowRoot适配和真实DSH加载尚未完成。以下数字是对应阶段历史。

footer注册与实例视图隔离阶段：156/156 Node测试、工厂镜像、TypeScript与生产构建通过。新增 `loadHostLauncherIntegration()` 返回显式 `registerHostLauncher(ctx,hostReact,css)`，footer使用sidebar.footer.action/id:octopus/order:8及语言label thunk。生产浏览器使用Slot替身取得组件，由独立宿主React实际渲染：wide/rail、首次关闭零浮窗根、native dialog、内层Escape优先、关闭断流、闭合状态主题同步、重开复用surface及最终幂等注销通过，reactErrors为空。PageActionsProvider隔离搜索/排序/布局/筛选；持久化仅初始化未来实例，不保存搜索草稿。浏览器runner改用内存ESM与全部生成块，源码和独立生产模式通过；移除暂停标记的负对照仍准确报旧弹层残留。入口17个函数导出，来源4110处理输入、1238输出模块、75块、105第三方包，许可缺口未变。该基线另外在独立源码副本中完成离线冻结安装345包（禁依赖脚本）、156项测试与完整重建，锁文件不变，171个产物逐文件SHA-256完全一致。证据限定本机相同工具链和本地缓存。真实DSH占位未切换，以下数字为阶段历史。

主面板注册集成阶段：141/141 Node测试、工厂镜像、TypeScript与生产构建通过。新增 `loadHostIntegration()` 按需加载 `registerHostPanel(ctx,hostReact,css)`；导入不注册，显式调用才通过slots.inject等待main声明并注册octopus键。延迟声明、撤回/重声明、幂等注销、调用receiver和失败回收通过7项模块回归。独立React生产浏览器通过Slot替身获得注册组件后实际渲染，CSS、主题同步、单一活动日志连接及卸载清理通过，reactErrors为空。当前入口15个函数导出，来源记录4108处理输入、1236输出模块、73块、105第三方包；候选输出许可全文缺口未变。真实DSH Slot与加载包装尚未切换，以下数字为阶段历史。

最新统一验证（生产运行时与余额状态修正）：134/134 Node测试、工厂镜像、TypeScript与生产构建通过。真实React离线回归新增余额配置→令牌→查询顺序、令牌失败保留草稿重试、manual密钥只进入查询请求，reactErrors为空。入口14个函数导出，禁fetch下动态加载面板工厂成功；来源记录4107处理输入、1235输出模块、72块、105第三方包，唯一候选输出许可全文缺口仍为react-remove-scroll-bar@2.3.8。新增 `node scripts/test-retained-react.mjs --independent-runtime`：独立宿主React测试包加载候选生产dist及真实CSS，验证挂载、主题同步、日志订阅及卸载清理通过。该检查先复现production包残留NODE_ENV导致process未定义，已在Vite define中固定production修复；未添加process垫片。余额保存无新令牌时的状态持续loading已补回归并修正为保存后显式重查，旧GET结果不能覆盖新状态。真实Slot加载与完整发布验收未完成。

面板桥阶段：新增 `loadHostPanel()` 按需加载 `createHostPanel(ctx,hostReact,css)`。宿主 React 只调用自己的 hooks 并创建 DOM，候选在自有 ShadowRoot 中挂载 app、注入传入 CSS 和绑定宿主状态。18项相关测试、TypeScript及真实React StrictMode检查通过，重放保留内部根，卸载清空根、订阅和事件源；测试使用同一React模拟宿主，独立React运行时与真实Slot尚未验收。余额配置往返和凭据API已有5项定向测试，界面正在迁回，尚未计入下面117项统一构建基线。

宿主绑定与六排序阶段：117/117 Node测试、工厂镜像、TypeScript和生产构建通过。渠道六排序使用卡片展示快照的raw次数/费用，数值平局按名称升序，支持三语标签和已有排序偏好；余额配置与凭据界面仍在迁回。入口13个函数导出，bindHostState在禁fetch环境导入成功；来源记录4114处理输入、1244输出模块、71块、105第三方包，许可缺口未变。真实React离线stub验证宿主主题/语言进入实际provider、隐藏期间继续同步、卸载无订阅残留，reactErrors为空。以下103项及89项数字是此前阶段证据，独立目录139文件一致仅对应89项源码阶段。

应用壳迁回进展：显式 `page:'app'` 接入首页、渠道、分组、监控、日志、设置导航，模型页复用可读配置工厂。导航通过所属 React 树的 AppNavigationProvider 隔离；非模型页面使用访问记录与 Activity 保留节点并暂停隐藏效果，模型页按 active 暂停。AppShell 增加容器内嵌布局。真实 React 离线测试已确认两个实例导航互不影响、返回日志页保留原节点、离开日志页和隐藏应用均释放日志源，恢复重新订阅，reactErrors 为空。本轮稳定版本统一验证为103/103 Node测试、工厂镜像、TypeScript与Vite构建通过；相同浏览器回归再次通过。渠道余额数据层及列表成对统计也已接通：新余额与刷新后的统计成对发布，失败保持旧对；列表基线与Card displayStats通过转译回归。当前输出记录为4113处理输入、1243输出模块记录、71块和105第三方包，缺全文仍为react-remove-scroll-bar@2.3.8。此项不代表其它页面业务、全局视图选项隔离、toast 或真实宿主接入已全部验收；余额配置界面仍待迁回；六排序已在后续117项阶段完成，当前仍不部署候选。

最新日志迁回阶段：89/89 Node 离线测试、工厂镜像、TypeScript 和 Vite 生产构建通过。显式 `page:'log'` 挂日志列表，`page:'log-settings'` 挂两项保留设置；二者与 model 一样接受可见性暂停。日志的 retention/snapshot/log 契约、权威快照替换、总量硬裁（含进行中）、坏事件与迟到回调隔离通过测试。设置支持日志条数1–10000默认100、归档天数1–365默认7，默认空显示、Enter/blur去重、错误重试及重拉保护。真实 React 浏览器用例还验证日志快照空状态、隐藏关闭EventSource、恢复重订阅和最终断流，全部使用离线stub，reactErrors为空。后续设置草稿回归先复现旧保存500覆盖新输入600；提交修订号保护后，旧成功/错误均保留新草稿。真实设置页使用fetch stub验证加载250/30、空值保存默认100、45天保存失败后失焦重试成功及无重复提交，reactErrors为空。

当前来源统计更新为4111处理输入、59输出块、1241去重输出模块记录、105第三方包，缺全文仍为react-remove-scroll-bar@2.3.8。RAF事件合并（16毫秒timer回退）、CLOSED连接1500毫秒重试和终态日志后的所属QueryClient统计/余额刷新已迁回；隐藏清理取消排队工作。日志详情的全部定制尚未验收。2026-12-08独立目录验证：不复制原node_modules或dist，从本机缓存离线冻结安装345包并禁脚本，锁文件不变，89项测试与构建全部通过。139个输出文件逐文件SHA-256与仓库当前产物完全一致。完整测试还依赖外层模型工厂与三份固定上游Portal对照组件；材料边界见外层docs/BUILD.md。此验证限定本机相同工具链与依赖缓存。以下其它数字为阶段历史。

此前关闭保留阶段检查为 72/72 离线测试通过，工厂镜像、TypeScript 和 Vite 构建退出 0。`loadFloatingModal()` 按需加载 `CandidateFloatingModal`，组件以显式 host/options/open/onClose/triggerRef 工作，不注册真实宿主 Slot。组件保持挂载时，open=false 关闭原生浮窗、保留页面实例；再次 open 复用根与缓存，真正卸载才销毁。首次 open=false 不创建页面。setVisible 立即隐藏并 inert 化 surface，模型页收到 inactive；暂停 token 经后置 passive effect 确认后才能恢复交互，快速重开也不会跳过清理。仅模型模式接入了暂停，不能据此声称其它业务页已完成后台订阅释放。浮窗与两个语言页面测试覆盖当前输入和清理边界。provider 的 `resolvedLocale` 用于渠道预设描述和仪表盘语言循环，`locale` 继续表示 system 或显式选择。

62 项测试阶段两次连续构建的 129 个输出文件 SHA-256 一致，包括 source map 与模块清单；只验证本机同一源码、依赖与工具链。后续浮窗修正版本重新构建和导入成功，未重跑双构建哈希比较。

浮窗修正后的三项回归覆盖 trigger 自身焦点样式抑制与原 inline 声明还原、两个浮窗按路径分发 Escape 及旧窗退出不抢焦点、inner/outer close 和 dispose 异常后仍完成清理。layout effect 负责关闭及捕获焦点归属，最终内部根销毁与复焦放到外层提交后的微任务，避免 React 嵌套卸载警告；异常仍合并报告。焦点样式在 blur/keydown/pointerdown 恢复，同一 trigger 的重复恢复不会累加旧记录。当前产物 12 个函数导出和浮窗按需加载已在禁 fetch 环境核对，未执行真实后端保存。

真实调度回归：在 web 目录运行 `node scripts/test-retained-react.mjs`。脚本使用现有 Vite、React 开发构建、固定路径 `C:/Program Files/Google/Chrome/Application/chrome.exe`，独立 headless 临时 profile 与随机 loopback 端口，不操作 DSH 窗口，不写 dist。浏览器运行真实模型工厂与 native dialog，当前 StrictMode 扩展用例的 6 次数据请求全部 stub；快速重开清除创建弹层、容器保留、原生浮窗复用和初次打开的 StrictMode 效果重放通过，reactErrors 为空。延后销毁使用取消标记，重放效果复用原实例，真正卸载才释放。加 `--negative-control` 仅在内存测试构建移除暂停标记，预期退出 1 并报 `Coalesced resume retained old editor`，正常组退出 0。此检查不属于默认 Node 测试计数，不是视觉或真实宿主验收。最新来源统计为 4111 个处理输入、54 个输出块、1241 个去重输出模块记录和 105 个第三方包，唯一缺全文仍为 react-remove-scroll-bar@2.3.8；下文其它数字是阶段历史。

task-37 入口定向测试改前 3 项失败、4 项通过，接线后 7/7 通过；候选全量离线测试 48/48 通过，独立 TypeScript 检查退出 0。新增覆盖默认诊断不挂业务组件、显式 model 模式、实例 portal 与 QueryClient 身份、host 更新保持视图、卸载清理及非法 options 在 DOM/QueryClient 副作用前拒绝。入口测试转译真实源码并替换 React root/模型组件为 stub，不连接真实后端；没有声称模型数据请求、保存、真实 DOM 抽屉点击或浏览器层级已运行验收。随后主代理统一执行了品牌接线版本的 48 项测试与构建，均退出 0。分组按 QueryClient 隔离和输出来源检查加入后，全候选 55/55 测试、工厂镜像、TypeScript 与 Vite 构建均通过。输出来源检查命令为 `node scripts/check-output-provenance.mjs`：4111 个处理输入、51 个输出块、1241 条去重输出模块记录、105 个第三方包，其中 104 个匹配既存精确版本许可记录，react-remove-scroll-bar@2.3.8 仍缺全文。该统计是输出块成员及 package.json 对应，不能证明字节级归属或现用 legacy 来源。

task-33 与 task-34 文件稳定后，候选全量离线测试 36/36 通过；构建中的模型工厂镜像检查、TypeScript 和 Vite 均退出 0，Vite 转换 4112 模块。Portal 的 9 项测试覆盖默认行为、不同 provider 容器与嵌套恢复、显式 container 优先及上游 Content props 保持。新产物入口导出 10 个函数，包含 PortalProvider；禁 fetch 环境导入入口并显式加载上游 App 成功，没有发请求。最新 source-inputs.json 为 4111 个非虚拟输入、112 个 src 模块，包含 provider/portal.tsx，无 legacy 或候选目录外模块输入。仍未验证真实浏览器的浮层布局。

后续 task-35/36 最终统一检查：候选 45/45 测试通过（含变形弹层 8 项与外观设置 1 项），工厂镜像、TypeScript 和 Vite 构建退出 0。产物仍有 4111 个非虚拟输入；10 个函数导出及禁 fetch 下导入入口和上游页面模块已由主代理复核。输入包含变形弹层、外观设置和 portal provider，未含 legacy。本结论为离线接线与构建验证，不等于真实浮层或逐帧动画验收。

以下为首个候选的历史基线，模块数和导出数不代表上述最新产物：

2026-12-07 使用 bundled Node 24.21.0 / pnpm 11.28.5 完成：冻结且禁脚本安装 345 包退出 0、独立 `tsc --noEmit` 退出 0、`pnpm run build` 退出 0（Vite 转换 4109 模块）、生命周期测试 2/2 通过、模型工厂镜像检查通过。未执行任何依赖生命周期脚本。

`dist/source-inputs.json` 记录 4108 个非虚拟模块输入，其中 109 个为 `src/` 模块；入口、模型工厂和动态上游 App 均在清单内，未包含 legacy 或候选目录外模块。Node 环境禁用 fetch 后可直接 import 构建入口，四个命名导出均为函数。随后在同一禁 fetch 环境显式调用 `loadUpstreamApp()`，成功得到 AppContainer 函数且未发请求或挂载页面。此检查没有调用真实 React DOM mount，不代替真实 DOM 和业务页面运行测试。public 的 20 个静态资源已逐字节对照 dist 验证一致，模块清单不列这些复制项。

候选锁文件与上游 SHA-256 同为 `e017fdab57d80abc98e175d92f3bb760b3862b78505ad9bec8ffccb20e363cee`，安装没有改锁。忽略换行比较后，上游 src 仅新增候选入口、工厂镜像，并修改 globals.css/provider locale/provider theme 三处范围适配；其余上游源码保持一致。

## 尚未迁回

主面板和footer注册、宿主状态桥、应用暂停、渠道成对统计和余额配置已迁回并完成离线阶段验收；真实DSH加载包装及运行占位切换仍待完成。主题过渡、统计明细、分组成员面板与拖拽的ShadowRoot边界，以及完整预设和登录辅助交互仍需逐项核对。分组基础运行状态和成员顺序提交已有实现，不能笼统记为缺失。日志RAF合并、终止连接重试和终态统计/余额刷新已迁回，隐藏清理相关任务的回归通过。日志 snapshot/retention 与两项保留设置已接入显式候选模式，日志详情完整定制仍需验收。API/直接 SSE 与备份请求根、公共 portal 及变形弹层边界已分别迁回；显式宿主状态和 opt-in 模型业务页入口已离线验证，但未接真实宿主服务或真实后端验收。复制并编译上游不能证明这些定制已经恢复，也不构成完整对应源码发布验收。
