# NOTICE

本文件说明本仓库的来源、许可证与第三方组件材料状态。上游与产物调查基线：2026-12-07；许可补证复核：2026-12-08（Asia/Shanghai）。

本仓库是 Octopus 上游项目的 DSH 原生插件衍生版本，以 GNU Affero General Public License v3.0（AGPL-3.0）发布。完整许可文本见根目录 [`LICENSE`](LICENSE)。

## 1. 上游来源与许可证

- 上游来源 remote：<https://github.com/xiaocqaq/octopus>（本仓库 origin 为 AzlmZ-del/Octopus）
- GitHub API 显示该仓库为 fork，其 source 为：<https://github.com/bestruirui/octopus>
- 本仓库整理时比对的上游 checkout：
  - 完整提交：`1a8dfdec8f285409d63bdafa17b67b9777d43063`
  - tag：`v0.13.13`（本地 tag 指向同一提交）
  - 提交信息：`Merge remote-tracking branch 'upstream/master' (v0.13.13 · CVE-2026-111943)`
  - 提交日期：2026-10-25
- 远程核对：2026-12-07 查询 `https://api.github.com/repos/xiaocqaq/octopus/git/ref/tags/v0.13.13`，返回的 commit SHA 与上述本地提交一致；同一 API 的仓库元数据中 license 为 `AGPL-3.0`。
- [`LICENSE`](LICENSE) 是上游 `LICENSE` 文件的逐字节副本：661 行、34,523 字节，SHA-256 `0d96a4ff68ad6d4b6f1f30f713b18d5184912ba8dd389f86aa7710db079abcb0`。该文件是 GNU 发布的 AGPL-3.0 标准全文，正文只含自由软件基金会对许可文本本身的版权行（`Copyright (C) 2007 Free Software Foundation, Inc.`），**没有**项目特定的版权归属行；上游 README 也未另附版权声明。因此本仓库不在这份 NOTICE 中臆造项目版权人。

上游可复现构建入口（仅适用于上游独立应用，不等同于本 DSH 插件产物）：`web/package.json`、`web/pnpm-lock.yaml`、`web/vite.config.ts`、`go.mod`、`go.sum`、`scripts/build.sh`。

## 2. 1.0.0 发行产物与对应源码

正式入口为 `lib/client-source.js`，由 `web/src/dsh/plugin.ts` 和 `web/src/` 页面、宿主桥等维护源经 Vite 编译。包内提供源码、冻结锁文件、pnpm 拖拽库补丁、构建脚本及 `lib/client-source.provenance.json`，可独立重建和检查源码及产物哈希。最终输出的精确 JavaScript 依赖版本见该来源清单，不以参考闭包代替实际输出清单。

Tailwind CSS 4.3.3 和 tw-animate-css 1.4.0 的 MIT 原文分别保存于 `licenses/TAILWINDCSS-LICENSE.txt` 和 `licenses/TW-ANIMATE-CSS-LICENSE.txt`；版本与许可文件哈希也记录于来源清单。Sonner 样式的许可随 sonner 2.0.8 通知文件提供。

### 历史压缩客户端（只作 Git 回归基线，安装包排除）

- `lib/client.js`（2,206,993 字节，SHA-256 `695c4c2e2bb496f7e716788bd10baafd1ec93c74fc7259e79e0018cb88845804`）是 DSH 客户端插件产物，其中包含压缩后的 React/ReactDOM 等第三方运行时和大量业务 UI；文件尾部及少量短行是 DSH 集成外壳。
- 该产物是通过对既有压缩产物做确定性分段拼接/替换维护的（例如 `lib/model-config-ui.js` 的整段内联），**不是**由已恢复的 TypeScript/TSX 源码经 bundler 重新构建；没有 source map，也没有 bundle 级依赖清单或构建清单。
- 因此无法证明当前 `lib/client.js` 精确对应上游任一提交或本 NOTICE 所列依赖锁；可读的 DSH 定制源只有 `lib/model-config-ui.js` 与产物中的可读外壳段，压缩核心 UI（约 91.5% 字节）没有可恢复源码。
- 上述不确定性只适用于历史压缩客户端；1.0.0 安装包使用本节开头说明的源码构建入口，随包提供其维护源码和构建材料。历史产物不属于该安装包。

## 3. 已随仓库提供的第三方许可材料

| 组件 | 版本/范围 | 许可证 | 材料 |
| --- | --- | --- | --- |
| GitHub Octicons（`mark-github-16`） | 现有图标副本 | MIT | [`licenses/GITHUB-OCTICONS-LICENSE.txt`](licenses/GITHUB-OCTICONS-LICENSE.txt)（与 `lib/GITHUB-OCTICONS-LICENSE.txt` 逐字节相同，SHA-256 `3968ff7edfd04cb2e3d285a15707aafdaedfa2f27111ec724efe4ef8c8e3f777`） |
| npm 运行时依赖（上游锁文件闭包） | 139 个包，版本见清单 | MIT / ISC / Apache-2.0 / BSD-3-Clause / 0BSD（逐包见清单） | [`licenses/npm/MANIFEST.md`](licenses/npm/MANIFEST.md)、[`licenses/npm/MANIFEST.json`](licenses/npm/MANIFEST.json) 及逐包原文 [`licenses/npm/`](licenses/npm/) |

Octicons 文件内注明的来源为 <https://github.com/primer/octicons/blob/main/icons/mark-github-16.svg>，版权行为 `Copyright (c) 2026 GitHub Inc.`（按现有文件原文照录）。

npm 依赖原文按上游 `web/pnpm-lock.yaml` 的运行时闭包抓取，tarball 经锁文件 sha512 integrity 校验后只读提取，未安装或执行包内脚本。2026-12-08 补证后，139 个包均保存了有来源依据的许可全文，共 156 份：136 个包取自 tarball（153 份），1 个包取自精确版本 tag，1 个包取自 npm 精确版本元数据的 gitHead，1 个包采用维护者合并的后补许可。来源分别记录，不把后补全文称为原 tarball 内文件。

- `@uiw/react-json-view@2.0.0-alpha.43`：精确 tag `v2.0.0-alpha.43`，commit `30b9760d22c4163d68c01c03854fd14bf5ae9bd9`；同提交 `core/package.json` 名称、版本和 MIT 声明相符。补取根 `LICENSE`，1062 B，SHA-256 `d6c29a4acc00299dddc5ffb5d07a6480c1ddcc73adf3ade50743988b13c43808`。
- `@schummar/icu-type-parser@1.21.5`：[精确 npm 元数据](https://registry.npmjs.org/@schummar/icu-type-parser/1.21.5) 声明 MIT，并提供 `gitHead=de1cde15a76f4f60874dbe9b7c5395ae2d38b610`；同提交根 LICENSE 与包目录 MIT 声明已核对。全文 1073 B，SHA-256 `872f31f366abf7225ef12fc28320977c6287ed01f6569f40070a48ac890186dd`，真实版权行 `Copyright (c) 2021 Marco Schumacher`。tarball 的 package.json 无 gitHead，不代表 registry 文档也无此字段；发布者提供的 gitHead 是来源依据，不是可复现构建证明。
- `react-remove-scroll-bar@2.3.8`：[精确 npm 元数据](https://registry.npmjs.org/react-remove-scroll-bar/2.3.8) 和原 tarball 均声明 MIT。其 gitHead `b3b1287aad81def2e2ae707274b74531b61ddbaf` 在公开仓库不可解析；采用维护者 `theKashey` 于 2025-05-26 合并的 [PR #76](https://github.com/theKashey/react-remove-scroll-bar/pull/76) 所补全文，commit `8ca9ba5ea52de03308fe8ced94f7b159a44d28ff`。该合并相对 v2.3.7 源码仅新增 LICENSE，2.3.7 与 2.3.8 tarball 的 27 个文件中 26 个字节一致，唯一差异为 package.json 的版本及依赖范围。全文 1093 B，SHA-256 `a79aae0c0f21990d9d963bb3c5a79cdcea9a46f8523ba55c58d7fe776b6ebc84`，真实版权行 `Copyright (c) 2025 Anton Korzunov <thekashey@gmail.com>`；保留上游年份，明确属于维护者接受的后补材料。

原 `LICENSE.reference` 与 README 许可声明摘录作为两份历史辅助材料保留并校验，不重复计入 156 份全文。两项许可全文缺口已解决，完整来源与限制见清单。

**重要限定**：这些原文对应的是上游锁文件版本（其中 `@uiw/react-json-view` 对应精确版本 tag），只是**参考材料**，不证明当前 `lib/client.js` bundle 精确包含这些包或对应这些版本。bundle 内可独立确证的项见 4.1 的“bundle 证据”列。

## 4. 第三方依赖清单（版本与许可证元数据）

版本来自上游 `web/pnpm-lock.yaml`（v0.13.13 checkout）解析；许可证名称来自 npm registry 对应版本的 `license` 字段（2026-12-07 查询），并与 tarball 内 `package.json` 的 `license` 字段交叉核对；许可证原文见 [`licenses/npm/`](licenses/npm/)。这只能证明**上游构建源声明的版本与许可证**，不能证明历史压缩产物 `lib/client.js` 逐一包含这些代码。产物内是否可独立确证，见“bundle 证据”列。

### 4.1 直接声明依赖及关键运行时传递依赖（版本以 `web/package.json` + `web/pnpm-lock.yaml` 为准）

| 包 | 锁定版本 | 许可证 | bundle 证据（历史 lib/client.js） |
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

### 4.2 传递依赖及产物证据（参考锁定版本的许可原文已提供）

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

## 5. 发行与验证边界

2026-12-08 已补齐两项许可全文，并恢复维护源码、完成源码发行入口和冻结依赖构建。严格检查核对实际发行产物、源码哈希、许可及样式来源，正式安装包排除旧压缩客户端与 legacy 拼接输入。

1. **历史产物不确定性仍保留**：参考闭包不能证明旧 `lib/client.js` 的精确依赖来源；新构建不宣称还原了旧产物的原始 TS/TSX。旧产物仅在 Git 回归材料中保留，不在 1.0.0 安装包内运行。
2. **来源清单的证明范围**：JavaScript 输出模块成员与已安装包信息提供依赖归属，CSS 输入另外记录。它不是字节级著作权归属证明，也不重新下载全部 tarball；保存的来源证据与全文仍供接收者核对。
3. **运行验收与构建验收分开**：代码测试、独立目录重建及打包检查不能替代真实 DSH 窗口中的视觉、真实上游调用和登录验证；本次未改已安装插件，实际验证范围见 RELEASE-STATUS。
4. **Octicons 材料沿用现有文件**：版权年份按随源码保存的原文保留，未另行改变。

仓库保持私有，发行接收者随安装包取得源码、构建材料与许可证。公开仓库和发布到 npm 属于另行决定的分发范围。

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

# npm 许可原文清单（139 包 / 156 份全文，另有 2 份历史参考）
python -c "import json;d=json.load(open('Octopus/licenses/npm/MANIFEST.json'));print(d['summary'])"
# 期望 {'total': 139, 'ok': 139, 'failed': 0, 'fromTarball': 136, 'fromSourceTag': 1, 'fromSourceGitHead': 1, 'fromMaintainerSupplement': 1}

# @uiw/react-json-view 补取原文的来源核对（tag → commit → 文件）
git ls-remote https://github.com/uiwjs/react-json-view refs/tags/v2.0.0-alpha.43
sha256sum 'Octopus/licenses/npm/@uiw/react-json-view@2.0.0-alpha.43/LICENSE'
# 期望 d6c29a4acc00299dddc5ffb5d07a6480c1ddcc73adf3ade50743988b13c43808

# 许可证元数据（示例）
curl -s https://registry.npmjs.org/react/19.2.8 | grep -o '"license":"[^"]*"'
```

本 NOTICE 依据本机现有材料与上述公开 API 整理，不构成法律意见。
