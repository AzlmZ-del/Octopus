# NOTICE

本文件说明本仓库的来源、许可证与第三方组件材料状态。核对时间：2026-12-07（Asia/Shanghai）。

本仓库是 Octopus 上游项目的 DSH 原生插件衍生版本，以 GNU Affero General Public License v3.0（AGPL-3.0）发布。完整许可文本见根目录 [`LICENSE`](LICENSE)。

## 1. 上游来源与许可证

- 本地 git remote：<https://github.com/xiaocqaq/octopus>
- GitHub API 显示该仓库为 fork，其 source 为：<https://github.com/bestruirui/octopus>
- 本仓库整理时比对的上游 checkout：
  - 完整提交：`1a8dfdec8f285409d63bdafa17b67b9777d43063`
  - tag：`v0.13.13`（本地 tag 指向同一提交）
  - 提交信息：`Merge remote-tracking branch 'upstream/master' (v0.13.13 · CVE-2026-111943)`
  - 提交日期：2026-10-25
- 远程核对：2026-12-07 查询 `https://api.github.com/repos/xiaocqaq/octopus/git/ref/tags/v0.13.13`，返回的 commit SHA 与上述本地提交一致；同一 API 的仓库元数据中 license 为 `AGPL-3.0`。
- [`LICENSE`](LICENSE) 是上游 `LICENSE` 文件的逐字节副本：661 行、34,523 字节，SHA-256 `0d96a4ff68ad6d4b6f1f30f713b18d5184912ba8dd389f86aa7710db079abcb0`。该文件是 GNU 发布的 AGPL-3.0 标准全文，正文只含自由软件基金会对许可文本本身的版权行（`Copyright (C) 2007 Free Software Foundation, Inc.`），**没有**项目特定的版权归属行；上游 README 也未另附版权声明。因此本仓库不在这份 NOTICE 中臆造项目版权人。

上游可复现构建入口（仅适用于上游独立应用，不等同于本 DSH 插件产物）：`web/package.json`、`web/pnpm-lock.yaml`、`web/vite.config.ts`、`go.mod`、`go.sum`、`scripts/build.sh`。

## 2. 本仓库产物与对应源码状态

- `lib/client.js`（2,206,993 字节，SHA-256 `695c4c2e2bb496f7e716788bd10baafd1ec93c74fc7259e79e0018cb88845804`）是 DSH 客户端插件产物，其中包含压缩后的 React/ReactDOM 等第三方运行时和大量业务 UI；文件尾部及少量短行是 DSH 集成外壳。
- 该产物是通过对既有压缩产物做确定性分段拼接/替换维护的（例如 `lib/model-config-ui.js` 的整段内联），**不是**由已恢复的 TypeScript/TSX 源码经 bundler 重新构建；没有 source map，也没有 bundle 级依赖清单或构建清单。
- 因此无法证明当前 `lib/client.js` 精确对应上游任一提交或本 NOTICE 所列依赖锁；可读的 DSH 定制源只有 `lib/model-config-ui.js` 与产物中的可读外壳段，压缩核心 UI（约 91.5% 字节）没有可恢复源码。
- 上游 v0.13.13 的完整源码可从上述上游仓库获取。本仓库是 DSH 定制部分的发行载体；AGPL-3.0 下与产物对应的完整源码仍存在缺口（见第 5 节），发布前应提供实际对应的完整源码及获取方式；仅声明缺失不代替补齐。

## 3. 已随仓库提供的第三方许可材料

| 组件 | 版本/范围 | 许可证 | 材料 |
| --- | --- | --- | --- |
| GitHub Octicons（`mark-github-16`） | 现有图标副本 | MIT | [`licenses/GITHUB-OCTICONS-LICENSE.txt`](licenses/GITHUB-OCTICONS-LICENSE.txt)（与 `lib/GITHUB-OCTICONS-LICENSE.txt` 逐字节相同，SHA-256 `3968ff7edfd04cb2e3d285a15707aafdaedfa2f27111ec724efe4ef8c8e3f777`） |
| npm 运行时依赖（上游锁文件闭包） | 139 个包，版本见清单 | MIT / ISC / Apache-2.0 / BSD-3-Clause / 0BSD（逐包见清单） | [`licenses/npm/MANIFEST.md`](licenses/npm/MANIFEST.md)、[`licenses/npm/MANIFEST.json`](licenses/npm/MANIFEST.json) 及逐包原文 [`licenses/npm/`](licenses/npm/) |

Octicons 文件内注明的来源为 <https://github.com/primer/octicons/blob/main/icons/mark-github-16.svg>，版权行为 `Copyright (c) 2026 GitHub Inc.`（按现有文件原文照录）。

npm 依赖原文按上游 `web/pnpm-lock.yaml` 的运行时闭包抓取：下载 npm registry tarball，先用锁文件中的 sha512 integrity 校验，再用 tarfile 只读提取 `LICENSE`/`COPYING`/`NOTICE`/`UNLICENSE`/`COPYRIGHT` 文件，逐字节保存（未安装、未执行包内脚本）。136/139 个包从 tarball 内保存了原文（共 153 个许可证文件）；`@uiw/react-json-view@2.0.0-alpha.43` 的 tarball 内无许可证文件，已从其仓库精确版本 tag `v2.0.0-alpha.43`（commit `30b9760d22c4163d68c01c03854fd14bf5ae9bd9`，该 commit 的 `core/package.json` 名称/版本/许可证为 `@uiw/react-json-view` / `2.0.0-alpha.43` / `MIT`）补取根 `LICENSE`（1062 B，SHA-256 `d6c29a4acc00299dddc5ffb5d07a6480c1ddcc73adf3ade50743988b13c43808`），共 154 个许可证文件。`@schummar/icu-type-parser@1.21.5` 与 `react-remove-scroll-bar@2.3.8` 无精确 tag/gitHead 可定位，未取得精确覆盖的许可原文；这两个包另存有**参考候选**：`@schummar/icu-type-parser@1.21.5/LICENSE.reference`（1073 B，来源 commit `bb611c81666684ddffe8a4ab8a725aa4af909e43`，内容对应但非精确发布 commit）与 `react-remove-scroll-bar@2.3.8/README-license-excerpt.txt`（209 B，仅上游 README 的 `# License / MIT` 声明，无版权行；其代码 26/27 个文件与 v2.3.7 tag commit 相同，仅 `package.json` 不同）。参考候选记录在 MANIFEST 的 `referenceFiles`，**不改变 137/139、154 个许可证文件的统计，也不视为精确许可覆盖**。

**重要限定**：这些原文对应的是上游锁文件版本（其中 `@uiw/react-json-view` 对应精确版本 tag），只是**参考材料**，不证明当前 `lib/client.js` bundle 精确包含这些包或对应这些版本。bundle 内可独立确证的项见 4.1 的“bundle 证据”列。

## 4. 第三方依赖清单（版本与许可证元数据）

版本来自上游 `web/pnpm-lock.yaml`（v0.13.13 checkout）解析；许可证名称来自 npm registry 对应版本的 `license` 字段（2026-12-07 查询），并与 tarball 内 `package.json` 的 `license` 字段交叉核对；许可证原文见 [`licenses/npm/`](licenses/npm/)。这只能证明**上游构建源声明的版本与许可证**，不能证明当前压缩产物逐一包含这些代码。产物内是否可独立确证，见“bundle 证据”列。

### 4.1 直接声明依赖及关键运行时传递依赖（版本以 `web/package.json` + `web/pnpm-lock.yaml` 为准）

| 包 | 锁定版本 | 许可证 | bundle 证据（当前产物） |
| --- | --- | --- | --- |
| `react` | 19.2.8 | MIT | 确证：内嵌版本串 `19.2.8`（多处） |
| `react-dom` | 19.2.8 | MIT | 确证：内嵌版本串与版本校验 |
| `scheduler`（React 运行时依赖） | 0.27.0 | MIT | 确证：scheduler 源码结构 |
| `motion` | 13.1.1 | MIT | 确证：`framerAppearId`、`data-framer-portal-id`、`VisualElement` 等；版本串未内嵌，版本仅来自锁文件 |
| `framer-motion`（motion 依赖） | 13.1.1 | MIT | 确证：同上 |
| `motion-dom` | 13.1.1 | MIT | 未单独确证（随 motion 代码打包的可能性高） |
| `motion-utils` | 13.0.0 | MIT | 未单独确证 |
| `radix-ui` | 1.6.7 | MIT | 确证：`data-radix-*` 运行时属性 |
| `@radix-ui/react-accordion` | 1.2.20 | MIT | 谱系确证：radix 运行时属性；未逐一确证具体子包 |
| `@radix-ui/react-label` | 2.1.15 | MIT | 同上 |
| `@radix-ui/react-popover` | 1.1.23 | MIT | 同上 |
| `@radix-ui/react-progress` | 1.1.16 | MIT | 同上 |
| `@radix-ui/react-select` | 2.3.7 | MIT | 同上 |
| `@radix-ui/react-separator` | 1.1.15 | MIT | 同上 |
| `@radix-ui/react-slot` | 1.3.3 | MIT | 同上 |
| `@radix-ui/react-switch` | 1.3.7 | MIT | 同上 |
| `@tanstack/react-query` | 5.102.8 | MIT | 确证：`QueryClientProvider`、`QueryClient` |
| `@tanstack/react-virtual` | 3.14.10 | MIT | 确证：`getVirtualItems`、`overscan`、`measureElement` |
| `@thesvg/react` | 3.3.2 | MIT | 未确证（图标 SVG 组件通常不带包名字符串） |
| `@uidotdev/usehooks` | 2.4.1 | MIT | 未确证 |
| `@uiw/react-json-view` | 2.0.0-alpha.43 | MIT | 确证：`w-rjv`、`w-json-view-container` 类名 |
| `@zumer/snapdom` | 2.24.15 | MIT | 确证：`snapdom-sandbox` |
| `class-variance-authority` | 0.7.1 | Apache-2.0 | 未确证 |
| `clsx` | 2.1.1 | MIT | 未确证（通常被压缩内联） |
| `date-fns` | 4.4.0 | MIT | 未确证（react-day-picker 的依赖链可能带入） |
| `dayjs` | 1.11.23 | MIT | 确证：UMD 包装与 `dayjs` 工厂 |
| `lucide-react` | 1.38.0 | ISC | 确证：`lucide` 类名 |
| `react-day-picker` | 10.0.1 | MIT | 确证：`rdp-` 类名 |
| `recharts` | 3.10.1 | MIT | 确证：`recharts-surface` 等 |
| `sonner` | 2.0.8 | MIT | 确证：`sonner-loading-wrapper` |
| `tailwind-merge` | 3.6.0 | MIT | 未确证 |
| `use-intl` | 4.14.1 | MIT | 间接确证：`IntlMessageFormat` 等 formatjs 代码 |
| `zustand` | 5.0.15 | MIT | 确证：persist middleware 警告文案 |

### 4.2 已在产物中确认、但未附许可原文的传递依赖

| 包 | 锁定版本 | 许可证 | 说明 |
| --- | --- | --- | --- |
| `@tanstack/query-core` | 5.102.8 | MIT | react-query 运行时核心 |
| `@tanstack/virtual-core` | 3.17.8 | MIT | react-virtual 运行时核心 |
| `intl-messageformat` | 11.2.14 | BSD-3-Clause | 产物含 `IntlMessageFormat` |
| `@formatjs/icu-messageformat-parser` | 3.5.17 | MIT | 产物含 `__parse`/formatjs 错误串 |
| `@formatjs/fast-memoize` | 3.1.7 | MIT | 传递依赖，未单独确证 |
| `@formatjs/icu-skeleton-parser` | 2.1.11 | MIT | 传递依赖，未单独确证 |
| `icu-minify` | 4.14.1 | MIT | 传递依赖，未单独确证 |
| `@schummar/icu-type-parser` | 1.21.5 | MIT | 传递依赖，未单独确证 |
| `@babel/runtime` | 7.29.7 | MIT | 编译辅助代码，未单独确证 |
| `react-redux` | 9.3.0 | MIT | `@hello-pangea/dnd` 运行时依赖 |
| `redux` | 5.0.1 | MIT | 产物含 redux 相关串 |
| `reselect` | 5.2.0 | MIT | `@hello-pangea/dnd`/redux 依赖 |
| `raf-schd` | 4.0.3 | MIT | `@hello-pangea/dnd` 依赖 |
| `css-box-model` | 1.2.1 | MIT | `@hello-pangea/dnd` 依赖 |
| `tiny-invariant` | 1.3.3 | MIT | 传递依赖 |
| `react-is` | 18.3.1 | MIT | `recharts` 运行时依赖 |

## 5. 缺口与未完成项（不得视为已覆盖）

1. **2 个依赖包无精确许可文件**：`@schummar/icu-type-parser@1.21.5` 与 `react-remove-scroll-bar@2.3.8`（`package.json` 均声明 MIT）。task-25 内容比对结论已写入 `MANIFEST.json` 的 `referenceFiles`：
   - `@schummar/icu-type-parser@1.21.5`：tarball `package.json` 与 commit `de1cde15…` 除 version 外一致，`dist/index.d.ts` 的 `GetICUArgsOptions` 导出对应后续 commit `bb611c…` 的树；npm 发布（2024-11-12T06:44:45Z）早于 `bb611c` 提交（07:25:57Z），**精确发布 commit 不可证**。仓库根 `LICENSE`（1073 B，`Copyright (c) 2021 Marco Schumacher`）在两棵相邻树中一致，仅作为 `LICENSE.reference` 候选。
   - `react-remove-scroll-bar@2.3.8`：26/27 个 tarball 文件与 2.3.7 逐字节相同，仅 `package.json` 的版本与 `react-style-singleton` 依赖范围不同；代码可高置信对应 v2.3.7 tag commit `29e9fcd…`，但**该仓库在对应 commit 及所有可见 tag/分支均无 `LICENSE`/`COPYING`/`NOTICE` 文件**，README 仅声明 `MIT`、无版权行，因此不存在可复制的许可全文。
   两个包仍为 `no-license-file`，参考候选**不计入 137/139 统计**，也**未用通用 MIT 文本冒充版权声明**。发布前需取得发布者授权说明或删除/替换这两个依赖（若实际产物包含它们）。
2. **锁文件闭包不等于当前 bundle 清单**：`licenses/npm/` 覆盖的是上游 v0.13.13 `web/pnpm-lock.yaml` 的 139 个运行时闭包包，无法证明当前 `lib/client.js` 精确包含这些包或使用这些版本；没有构建入口、bundle 依赖清单或 source map。若实际打包版本与锁文件不同，这些原文不能替代对应版本的通知。压缩产物也无法可靠反推所有内联代码来源，DSH 宿主注入或历史拼接片段可能包含未列出的代码。
3. **AGPL 对应源码义务存在缺口**：仓库内只有产物与部分可读源（`lib/model-config-ui.js`、外壳段），压缩核心 UI 的原始 TS/TSX 源不可恢复；上游 v0.13.13 源码可从上游仓库获取，但本 DSH 定制部分没有完整源码。
4. **Octicons 材料沿用现有文件**：其版权年份与适用版本未独立核验，只按文件原文与其中注明的来源记录。

建议在公开发布前完成：以实际构建产物恢复依赖清单（`license-checker`、`rollup-plugin-license` 等工具）并核对与 `licenses/npm/` 的版本差异；取得上述 2 个无确切来源包的授权/许可说明或排除对应依赖；附上游对应源码归档或在发行说明中提供源码获取方式；若无法恢复构建源，保留“构建源不确定”的明确声明并做法务复核。

## 6. 核对方法（可复现）

```bash
# 上游提交（在整理时的上游 checkout 中执行）
git rev-parse HEAD
git describe --tags --always

# LICENSE 完整性
sha256sum Octopus/LICENSE
# 期望 0d96a4ff68ad6d4b6f1f30f713b18d5184912ba8dd389f86aa7710db079abcb0

# Octicons 副本完整性
sha256sum Octopus/licenses/GITHUB-OCTICONS-LICENSE.txt
# 期望 3968ff7edfd04cb2e3d285a15707aafdaedfa2f27111ec724efe4ef8c8e3f777

# 远程 tag 与提交对应
curl -s https://api.github.com/repos/xiaocqaq/octopus/git/ref/tags/v0.13.13

# 依赖锁定版本
grep -n "^  react@19.2.8" web/pnpm-lock.yaml

# npm 许可原文清单（139 包 / 137 包有原文：136 tarball + 1 精确 tag）
python -c "import json;d=json.load(open('Octopus/licenses/npm/MANIFEST.json'));print(d['summary'])"
# 期望 {'total': 139, 'ok': 137, 'failed': 2, 'fromTarball': 136, 'fromSourceTag': 1}

# @uiw/react-json-view 补取原文的来源核对（tag → commit → 文件）
git ls-remote https://github.com/uiwjs/react-json-view refs/tags/v2.0.0-alpha.43
sha256sum 'Octopus/licenses/npm/@uiw/react-json-view@2.0.0-alpha.43/LICENSE'
# 期望 d6c29a4acc00299dddc5ffb5d07a6480c1ddcc73adf3ade50743988b13c43808

# 许可证元数据（示例）
curl -s https://registry.npmjs.org/react/19.2.8 | grep -o '"license":"[^"]*"'
```

本 NOTICE 依据本机现有材料与上述公开 API 整理，不构成法律意见。
