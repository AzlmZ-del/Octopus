# 构建与验证

当前客户端从 [web/src](../web/src/) 的维护源码构建，宿主逻辑维护于 [lib](../lib/)。根清单的 `exports["./client"]` 指向生成产物 [client-source.js](../lib/client-source.js)。历史压缩客户端与片段留作回归基线，不参与当前构建，也不应进入新版安装包。

## 工具链与构建

需要 Node.js >= 22.19.0，前端包管理器固定为 pnpm 11.28.5，版本声明见 [web/package.json](../web/package.json)。本机已使用 Node.js 24.22.1；这不表示其他满足 engines 的版本均已验证。

在仓库根目录，先确认 `pnpm --version` 为 `11.28.5`，然后执行：

```sh
pnpm install --frozen-lockfile --ignore-scripts --config.manage-package-manager-versions=false
pnpm --dir web install --frozen-lockfile --ignore-scripts
npm run build
npm run build:check
npm run materials:check
npm test
pnpm --dir web test
npm run release:check
```

根依赖包含固定 `undici@8.11.2`，用于宿主代理请求；缺少依赖时应明确报错，不能静默忽略代理。根锁文件 [pnpm-lock.yaml](../pnpm-lock.yaml) 已纳入清单，冻结安装默认禁用脚本，并使用 `--config.manage-package-manager-versions=false` 避免 pnpm 自动管理版本。代理支持 `http:`、`https:`、`socks5:` 和 `socks5h:`；[upstream.js](../lib/upstream.js) 将 `socks5h:` 规范化为 `socks5:`，两者均由代理解析目标域名。undici 将 SOCKS5 支持标记为实验性；代理失败不回退直连。

根构建 [build-web-client.mjs](../scripts/build-web-client.mjs) 不安装依赖。它使用当前 Node 依次执行模型配置镜像检查、TypeScript 检查、Vite 构建及插件打包；缺少依赖时应先执行上面的冻结安装。

模型配置工厂的唯一维护源是 [model-config-ui.js](../lib/model-config-ui.js)，前端使用 [config-ui.js](../web/src/components/modules/model/config-ui.js) 镜像，由 [check-model-source.mjs](../web/scripts/check-model-source.mjs) 核对。拖拽库补丁维护于 [web/patches](../web/patches/)，由 pnpm 锁文件记录，不直接修改 node_modules。

实际入口为 [release-entry.ts](../web/src/dsh/release-entry.ts)。业务界面使用打包的 React/ReactDOM 19.2.8 和独立 React 根；宿主 React 通过 DSH ModuleLoader 注入，用于宿主接入容器。根清单只声明 `react` 为宿主外部模块，不将业务组件交给宿主 React 渲染。

构建生成 [web/plugin-dist](../web/plugin-dist/) 中的单文件客户端、source map、样式与输入清单，并同步根导出产物及 [client-source.provenance.json](../lib/client-source.provenance.json)。来源类型为 `reconstructed-typescript-bundle`，记录输入、锁文件、产物哈希、实际打包依赖和样式来源。当前构建清单记录 102 个包；这与许可资料库的 142 条记录是不同统计范围。

`build:check` 会重新构建前端，再逐字节比较根导出与来源记录，因此也需要安装前端依赖，并会更新前端中间产物。`release:check` 追加严格材料校验。上述命令是验收方法，实际通过结果、独立重建状态和未完成项以 [RELEASE-STATUS.md](RELEASE-STATUS.md) 为准。

## 测试与独立重建

`npm test` 覆盖宿主及历史客户端回归；历史客户端测试通过不能替代当前前端验证。`pnpm --dir web test` 使用 `--experimental-vm-modules`，部分测试读取生成产物，必须先构建，缺产物应视为失败。

独立重建使用 [check-clean-build.mjs](../web/scripts/check-clean-build.mjs)。先完成当前基线构建，准备已缓存锁定依赖的 pnpm store，再在 `web` 目录执行：

```sh
node scripts/check-clean-build.mjs /absolute/path/to/pnpm.mjs /absolute/path/to/pnpm-store/v11
```

脚本创建排除依赖与产物的副本，离线冻结禁脚本安装、构建、测试，并比较 `dist` 与 `plugin-dist` 哈希及锁文件。默认结果保存在仓库 `tmp/octopus-release-source/`。源码或基线变化会使校验失败；同一工作树的构建应串行，收齐改动后再执行最终验收。当前这轮独立重建和实际包材料校验尚在核实，不能沿用历史通过记录。

## 候选安装包

发行候选应包含已构建入口、维护源码、锁文件、补丁、构建脚本、许可和固定参考快照。应排除历史 `lib/client.js`、`src/legacy/`、`src/dsh/` 以及旧片段组装脚本 `scripts/build-release-client.mjs`；实际内容以最终清单和 tgz 检查为准。

在已有的仓库临时目录中保存 npm 清单与候选包，例如先准备 `tmp/release/`，再执行：

```sh
npm pack --dry-run --ignore-scripts --json > tmp/release/pack-files.json
python scripts/pack-release.py tmp/release/pack-files.json tmp/release/dsh-octopus-gateway-1.0.0.tgz
```

[pack-release.py](../scripts/pack-release.py) 需要 Python >= 3.12，依据 npm 白名单补入必要来源文件，固定归档元数据并核对字节。npm 默认可能省略必要隐藏文件，直接 `npm pack` 成功不能替代实际 tgz 验收。解包后检查入口、维护源码、锁文件、补丁、许可、快照及文件字节，再执行严格材料检查；需要重建时先冻结安装依赖。仓库根测试未必在发行白名单中，完整回归应在源码工作树执行。

安装包自带运行产物，使用者安装时不需要重建前端。通过 DSH 插件管理器安装的参数示例见根 [README.md](../README.md)。候选包生成、安装、运行验证与正式 Release 是不同状态；本次 `dsh-octopus-gateway@1.0.0` 是独立包的起始版本。

## 运行验收边界

静态检查、离线组件测试、mock 宿主、独立重建、实际包检查与真实 DSH 验收分别记录。当前维护源码重建不证明历史原版客户端已找回原始源码，也不证明功能、界面和交互已全部等价。真实上游请求、余额查询、登录、用户数据迁移与插件启停均按实际授权和执行结果记录，不以测试全绿代替运行结论。备份导入是保守的增量操作：父实体必须随备份提供，实体身份不一致会回滚；不执行跨库 ID 映射。
