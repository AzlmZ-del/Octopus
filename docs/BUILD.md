# 构建与源码现状

需要 Node.js >= 22.19.0，测试使用 node:sqlite。当前已在 Windows、Node.js 24.21.0 上验证。以下命令在仓库根目录执行：

```sh
npm run build
npm run build:check
npm run materials:check
npm test
npm run release:check
```

本仓库的组装脚本只使用 Node.js 标准库，不需要安装 npm 依赖。它按固定顺序连接以下输入，生成 `lib/client.js`：

1. `src/legacy/client-prefix.js.txt`：现有定制客户端的前段，包含压缩的应用与第三方库。
2. `lib/model-config-ui.js`：可读、可独立测试的模型配置界面工厂，唯一维护源。
3. `src/legacy/client-suffix.js.txt`：现有客户端的其余应用部分。
4. `src/dsh/adapter-body.js.txt`：可读的 DSH 主题、语言、浮窗及插槽接入代码，放在模块加载器函数体内。
5. `src/dsh/loader-end.js.txt`：模块加载器的结束边界。

`build:check` 在输出不同于上述输入时失败。构建会先作 JavaScript 语法校验；重复构建不包含时间戳、绝对路径或联网步骤。修改模型配置界面后必须重新构建，禁止分别修改工厂的两份副本。其他客户端改动目前需要修改对应 legacy 输入，再运行构建。宿主侧 `lib/*.js`（除生成入口）是直接运行的 JavaScript，不另行转译。

`materials:check` 校验已保存的许可原文、参考快照和清单哈希；它不重新下载 tarball，也不证明参考依赖与当前 bundle 一一对应。`release:check` 还启用严格条件检查：目前会因两个许可来源缺失及 legacy 对应源码缺口返回非零，这是尚未完成发布准备的明确结果。该命令不包含全量测试，正式验收需同时运行 `npm test`。

## 重要限制

**这是一条既有客户端的确定性组装链，不是从原始 TypeScript/TSX 编译当前定制客户端。** 两个 legacy 输入仍含已有压缩代码，不能把它们称为恢复出的完整对应源码。

仓库已在 `reference/upstream-v0.13.13/` 收录上游提交 `1a8dfdec8f285409d63bdafa17b67b9777d43063` 的前端源、锁文件、Vite 配置及许可证参考快照，文件哈希见该目录的 `SNAPSHOT.json`。它来自 Git 提交归档，未复制 Git 元数据、安装依赖或执行上游构建。没有找到当前 DSH 定制版的原始入口、依赖解析记录、source map 或完整构建配置。上游构建独立 SPA，不会生成当前的 `window.__ModuleLoader__` 插件；把上游源码直接重编，不能保证保留当前定制。

因此，现有材料尚不足以声称已经提供当前打包客户端的完整对应源码。正式衍生发行前还需取得原始定制源及其构建依赖，或将当前定制迁回经过验证的可维护源码并重建。AGPL 许可证正文、出处说明及一次组装成功不能替代这一缺口。

## 隔离源码候选

原始工作仓库的 `web/` 是独立的源码构建候选，输出 `web/dist/`，不会覆盖 `lib/client.js`。**2026-12-08 核对当前 `octopus-1.0.0-source.zip`：其中的 `web/` 是空目录，未包含候选源码、锁文件、补丁或验证脚本。** 下文候选验证是原始工作仓库的历史记录，不能视为此压缩包的复测结果；当前副本只能运行上文现用客户端的组装与测试。`reference/upstream-v0.13.13/web/` 是固定上游参考，不能替代缺失的 DSH 定制候选。当前外层发布包白名单也不包含 `web/`。

## 独立源码副本验证

2026-12-08，在另一目录复制候选源码，排除原有 node_modules 和 dist，使用 Node 24.21.0、pnpm 11.28.5 完成以下验证：

1. 从本机已验证的 pnpm store 执行离线冻结安装，禁用依赖脚本，安装 345 包；锁文件哈希不变。
2. 最新分组面板与键盘交互阶段候选165项Node回归全部通过，TypeScript、模型工厂镜像检查及Vite构建通过。
3. 独立目录生成的171个输出文件与该阶段仓库产物逐文件SHA-256一致，没有新增、缺失或变化，比较包含source map、静态资源和模块来源清单。此前89项源码阶段也验证过139文件一致；两次结果对应不同源码基线。

候选构建本身依赖 web 目录以及外层 lib/model-config-ui.js（镜像一致性检查）。运行完整候选测试还必须保留 reference/upstream-v0.13.13/web/src/components/ui/ 中 tooltip.tsx、popover.tsx、select.tsx 三份固定上游对照；输出来源检查还读取外层 licenses/npm/MANIFEST.json。仅复制 web 目录不是完整验证材料。

该结果证明当前候选在本机迁移目录并重新安装依赖后可以重建，不证明跨系统、不同 Node/pnpm 版本或空依赖缓存环境可逐字节重现，也不证明候选已覆盖现用 DSH 全部定制。原始目录内的同依赖重复构建与本次独立副本验证应分别记录。

## 大依赖与低磁盘空间下的验证

候选依赖树与 pnpm 内容仓库体积较大（本次约 300 MB 以上）。磁盘余量紧张时，可把依赖、包仓与验证副本放在另一个卷，仓库只保留源码与小产物：

- `DSH_OCTOPUS_TMP` 覆盖 `check-clean-build.mjs` 与 `test-retained-react.mjs` 的临时根目录（默认仍为仓库同级 `tmp/octopus-release-source`）。把它指向大容量卷即可避免在仓库所在卷堆积重建副本与浏览器临时配置。
- `pnpm install --offline --ignore-scripts --frozen-lockfile --store-dir <卷>/pnpm-store`：包仓与 `node_modules` 必须在同一卷，才能继续使用硬链接；跨卷会让 pnpm 退化为复制并额外占用空间。
- 构建工作区可以是仓库 `web/` 的源码副本；验证结论仍要求该副本与仓库源码一致，并逐文件比较产物哈希，不能只跑副本而不同步源码。

删除 `node_modules` 不等于释放包体空间：pnpm 包文件硬链接到 `.pnpm-store`，必须同时处理内容仓库。清理临时副本前先确认验证报告已保留在交付位置。

## 拖拽依赖补丁

`@hello-pangea/dnd@18.0.1` 以版本限定补丁接入（`web/patches/@hello-pangea__dnd@18.0.1.patch`，`web/pnpm-workspace.yaml` 的 `patchedDependencies` 精确到版本）。补丁必须同时覆盖包内 `src`、实际运行的 `dist/dnd.esm.js`、`dist/dnd.cjs.js` 和 `dist/dnd.d.ts`；只改 `src` 不会影响运行。锁文件由 pnpm 生成并记录 `patch_hash`，不手工编辑。

验收方式：离线冻结禁脚本安装后，安装目录名应带 `_pa_` 后缀，且 `getRoot` 出现在 ESM、CJS、类型声明与 `src/view/dnd-root.ts` 中；随后用安装后的实际模块跑测试，而不是只断言补丁文本。把临时编辑目录或直接修改的 `node_modules` 当交付物都不算完成。

独立重建可在web目录重复执行：

```sh
node scripts/check-clean-build.mjs /absolute/path/to/pnpm.mjs /absolute/path/to/offline-store
```

也可用 `pnpm run build:clean-check -- <pnpm.mjs> <offline-store>`。先完成当前候选构建；脚本只用现有缓存，冻结锁并禁用依赖脚本。它创建新的独立副本，重跑测试和构建后比较全部产物；验证期间源码或基线产物发生变化会直接失败。副本及结果JSON保存在仓库同级tmp/octopus-release-source下，便于保留失败证据。脚本不删除或覆盖现用入口。

## 候选接入宿主的运行边界

当前候选输出是分块ES模块，发布入口仍是ModuleLoader格式。后续接入不能直接把候选ESM文件复制为现用入口：还需构建并验证加载包装、CSS和动态块的资源地址。宿主Slot使用宿主React运行时，候选内部使用锁定的React；不得把候选含hooks的组件直接交给宿主React渲染。可通过调用方DOM容器及候选mount/unmount边界接入，宿主卸载必须释放候选根和bindHostState订阅。

已新增可读面板工厂 `createHostPanel(ctx, hostReact, css)`（通过候选入口的 `loadHostPanel()` 加载）：宿主传入自己的 React，仅渲染 DOM 容器，候选在其 ShadowRoot 中挂载 app 并绑定宿主状态；传入的 CSS 只插入该 ShadowRoot。StrictMode 重放取消过期销毁，实际卸载在微任务中释放内部根和订阅。离线组件与真实 React 测试已通过；初次浏览器测试使用同一 React 实例模拟宿主；后续 `node scripts/test-retained-react.mjs --independent-runtime` 使用独立宿主 React 测试包，并从 dist 加载候选生产 ESM 与真实 CSS，验证 ShadowRoot 挂载、主题同步和卸载资源清理通过。该检查曾复现生产包残留 process.env.NODE_ENV 引起浏览器 process 未定义，现由 Vite define 固定 production 修复。真实 Slot 注册、加载包装与运行端切换仍待完成。

候选入口新增 `loadHostIntegration()`，返回注册模块的 `registerHostPanel(ctx, hostReact, css)`。只有显式调用才等待 main 声明并注册 octopus 键，返回注销函数。模块测试覆盖声明撤回与重建、幂等注销及异常回收；独立宿主React生产浏览器通过Slot替身接收该组件并完成实际渲染和卸载。此证据不等于真实DSH Slot已切换。

浮窗入口通过 `loadHostLauncherIntegration()` 加载 `registerHostLauncher(ctx,hostReact,css)`，显式注册 sidebar.footer.action 的 octopus/order:8 占位；label thunk读取宿主语言。宿主只渲染按钮，独立候选React根渲染native dialog，首次打开才创建自有ShadowRoot。关闭暂停并保留内部应用，重开复用，最终卸载按微任务顺序释放根/订阅/DOM。独立宿主React生产浏览器通过footer Slot替身验证以上行为、内层Escape优先与幂等注销。尚未替换真实DSH占位。

已实测的Slot为sidebar.footer.action（list，id/order/label，owner props仅wide）和main（keyed，key）。octopus键当前由现用插件占用。候选实现和离线验证可继续在仓库完成，真实注册应随最终运行入口切换进行，避免未完成候选覆盖现用占位。

## 验证范围

测试是代码层和隔离环境回归，不能代替 DSH 中的真实加载或用户界面验收。简单界面效果由维护者手动确认。版本回退、数据导入、真实上游调用和配置保存仍需各自的运行验收。
