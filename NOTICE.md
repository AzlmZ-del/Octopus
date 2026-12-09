# NOTICE

本文件说明本仓库的来源、许可证与第三方组件材料状态。上游与历史产物调查基线：2026-12-07；许可补证复核：2026-12-08（Asia/Shanghai）；完整客户端恢复说明：2026-12-09（Asia/Shanghai）。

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

## 2. 当前维护源码构建与历史来源限制

历史 1.0.0 Release 及其标签已撤回。当前客户端入口为 [client-source.js](lib/client-source.js)，由 [build-web-client.mjs](scripts/build-web-client.mjs) 从 [web/src](web/src/) 的维护源码经 TypeScript/Vite 构建。业务界面使用 React/ReactDOM 19.2.8 独立根，宿主 React 通过 DSH 注入用于接入容器。构建不安装依赖，须先按 [BUILD.md](docs/BUILD.md) 冻结安装。

[client-source.provenance.json](lib/client-source.provenance.json) 的 `buildType` 为 `reconstructed-typescript-bundle`，记录维护源码、锁文件、补丁、source map、构建依赖和产物摘要。当前构建清单记录 102 个实际打包包版本，均有原 139 包参考许可材料对应；样式来源另行记录。新版安装包应包含这些对应材料，并排除历史压缩客户端、`src/legacy/`、`src/dsh/` 及旧组装脚本。最终包内容及严格检查结果须以实际 tgz 验收为准。

历史客户端 SHA-256 `695c4c2e2bb496f7e716788bd10baafd1ec93c74fc7259e79e0018cb88845804` 的压缩核心 UI 原始未压缩源码、精确依赖版本与构建谱系仍未证实。此前 `preserved-client-assembly` 只是保存片段的确定性拼接，不能补齐该历史来源缺口。当前维护源码及其 source map 证明当前重建实现，不能倒推原版源码已经恢复，也不证明界面、功能及交互已全部等价；调查证据见 [SOURCE-PROVENANCE.md](docs/SOURCE-PROVENANCE.md)。

## 3. 已随仓库提供的第三方许可材料

| 组件 | 版本/范围 | 许可证 | 材料 |
| --- | --- | --- | --- |
| GitHub Octicons（`mark-github-16`） | 现有图标副本 | MIT | [`licenses/GITHUB-OCTICONS-LICENSE.txt`](licenses/GITHUB-OCTICONS-LICENSE.txt)（与 `lib/GITHUB-OCTICONS-LICENSE.txt` 逐字节相同，SHA-256 `3968ff7edfd04cb2e3d285a15707aafdaedfa2f27111ec724efe4ef8c8e3f777`） |
| npm 许可资料库（参考闭包及历史补充） | 142 条：139 个参考包及 3 条历史本地冻结安装材料 | MIT / ISC / Apache-2.0 / BSD-3-Clause / 0BSD（逐包见清单） | [`licenses/npm/MANIFEST.md`](licenses/npm/MANIFEST.md)、[`licenses/npm/MANIFEST.json`](licenses/npm/MANIFEST.json) 及逐包原文 [`licenses/npm/`](licenses/npm/) |

Octicons 文件内注明的来源为 <https://github.com/primer/octicons/blob/main/icons/mark-github-16.svg>，版权行为 `Copyright (c) 2026 GitHub Inc.`（按现有文件原文照录）。

npm 依赖原文按上游 `web/pnpm-lock.yaml` 的运行时闭包抓取，tarball 经锁文件 sha512 integrity 校验后只读提取，未安装或执行包内脚本。严格材料检查当前报告 142 条清单记录、159 份许可证全文：原 139 个参考包的来源分项为 136 个包取自 tarball（153 份），1 个包取自精确版本 tag，1 个包取自 npm 精确版本元数据的 gitHead，1 个包采用维护者合并的后补许可；另有 3 条历史本地冻结安装材料。来源分别记录，不把后补全文称为原 tarball 内文件。

- `@uiw/react-json-view@2.0.0-alpha.43`：精确 tag `v2.0.0-alpha.43`，commit `30b9760d22c4163d68c01c03854fd14bf5ae9bd9`；同提交 `core/package.json` 名称、版本和 MIT 声明相符。补取根 `LICENSE`，1062 B，SHA-256 `d6c29a4acc00299dddc5ffb5d07a6480c1ddcc73adf3ade50743988b13c43808`。
- `@schummar/icu-type-parser@1.21.5`：[精确 npm 元数据](https://registry.npmjs.org/@schummar/icu-type-parser/1.21.5) 声明 MIT，并提供 `gitHead=de1cde15a76f4f60874dbe9b7c5395ae2d38b610`；同提交根 LICENSE 与包目录 MIT 声明已核对。全文 1073 B，SHA-256 `872f31f366abf7225ef12fc28320977c6287ed01f6569f40070a48ac890186dd`，真实版权行 `Copyright (c) 2021 Marco Schumacher`。tarball 的 package.json 无 gitHead，不代表 registry 文档也无此字段；发布者提供的 gitHead 是来源依据，不是可复现构建证明。
- `react-remove-scroll-bar@2.3.8`：[精确 npm 元数据](https://registry.npmjs.org/react-remove-scroll-bar/2.3.8) 和原 tarball 均声明 MIT。其 gitHead `b3b1287aad81def2e2ae707274b74531b61ddbaf` 在公开仓库不可解析；采用维护者 `theKashey` 于 2025-05-26 合并的 [PR #76](https://github.com/theKashey/react-remove-scroll-bar/pull/76) 所补全文，commit `8ca9ba5ea52de03308fe8ced94f7b159a44d28ff`。该合并相对 v2.3.7 源码仅新增 LICENSE，2.3.7 与 2.3.8 tarball 的 27 个文件中 26 个字节一致，唯一差异为 package.json 的版本及依赖范围。全文 1093 B，SHA-256 `a79aae0c0f21990d9d963bb3c5a79cdcea9a46f8523ba55c58d7fe776b6ebc84`，真实版权行 `Copyright (c) 2025 Anton Korzunov <thekashey@gmail.com>`；保留上游年份，明确属于维护者接受的后补材料。

原 `LICENSE.reference` 与 README 许可声明摘录作为两份历史辅助材料保留并校验，不重复计入许可证全文统计。两项许可全文缺口已解决，完整来源与限制见清单。

清单现另含 `react@18.3.1`、`react-dom@18.3.1`、`scheduler@0.23.2` 三条 `local-frozen-install` 历史材料，总记录数为 142；它们的 3 份许可证全文计入当前 159 份全文。原 139 包参考闭包的来源分项仍按上段记录，不把本地材料混算成上游 tarball 取证。

**重要限定**：参考许可原文不能证明历史压缩客户端包含相同版本。当前维护源码构建的实际依赖则由 [source-inputs.json](web/plugin-dist/source-inputs.json) 和 [client-source.provenance.json](lib/client-source.provenance.json) 记录，当前 102 个包均来自原 139 包参考材料覆盖范围。4.1 的“历史 bundle 证据”列仍只记录历史调查，不是当前产物依赖清单；最终材料完整性仍须严格校验。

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

## 5. 发布与验证边界

当前维护源码版本的构建、回归、独立重建、严格材料校验、实际 tgz 及真实宿主验收，均需重新执行并记录，不能沿用旧实验前端或历史片段版的结果。仓库保持私有，历史 1.0.0 已撤回；后续发布按明确授权执行。

1. **历史来源限制**：原压缩 bundle 的未压缩源码和精确依赖谱系仍未证实。该事实针对历史产物及片段组装版；当前源码构建应根据自身实际输入、依赖和安装包材料审查。
2. **来源材料范围**：资料库 142 条、原参考闭包 139 包、当前产物 102 包是不同范围。当前产物的依赖证据来自生成清单和冻结锁文件，不能用历史包表代替。
3. **构建与运行验收分开**：源码构建、mock/离线测试不替代实际包检查、真实 DSH 界面和真实上游/登录验证。独立重建与实际包材料核查仍在进行，最终结果和未完成项见 [RELEASE-STATUS.md](docs/RELEASE-STATUS.md)。
4. **Octicons 材料沿用现有文件**：版权年份按随源码保存的原文保留，未另行改变。

本说明不构成已发布或完整可发布的结论。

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

# npm 许可清单（142 条，159 份许可证全文；原139包参考闭包有156份全文及2份历史辅助材料）
python -c "import json;d=json.load(open('licenses/npm/MANIFEST.json'));print(d['summary'])"
# 当前 total=142, ok=142, failed=0, fromLocalFrozenInstall=3；各来源分项以清单为准

# @uiw/react-json-view 补取原文的来源核对（tag → commit → 文件）
git ls-remote https://github.com/uiwjs/react-json-view refs/tags/v2.0.0-alpha.43
sha256sum 'Octopus/licenses/npm/@uiw/react-json-view@2.0.0-alpha.43/LICENSE'
# 期望 d6c29a4acc00299dddc5ffb5d07a6480c1ddcc73adf3ade50743988b13c43808

# 许可证元数据（示例）
curl -s https://registry.npmjs.org/react/19.2.8 | grep -o '"license":"[^"]*"'
```

本 NOTICE 依据本机现有材料与上述公开 API 整理，不构成法律意见。
