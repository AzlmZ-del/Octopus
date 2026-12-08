# 构建与验证

发行入口为 `lib/client-source.js`，由 `web/src/dsh/plugin.ts` 及其依赖源码构建。宿主逻辑为 `lib/` 下的 JavaScript 模块。插件清单的 `./client` 明确指向源码构建入口。

## 工具链

- Node.js >= 22.19.0；本次使用 Windows、Node.js 24.22.1。
- pnpm 11.28.5；依赖版本固定于 `web/pnpm-lock.yaml`。
- `@hello-pangea/dnd@18.0.1` 的 Shadow DOM 支持保存在 `web/patches/`，由 pnpm 的 `patchedDependencies` 安装，不依赖手工修改 node_modules。

## 从源码构建

在仓库根目录执行：

```sh
pnpm --dir web install --frozen-lockfile --ignore-scripts
npm run build
npm run build:check
npm run materials:check
npm run release:check
npm test
```

`npm run build` 校验模型配置工厂镜像、执行 TypeScript 检查，并用 Vite 构建单文件 ModuleLoader 插件，内联 CSS 和动态模块。只向宿主请求其 React，业务界面使用独立 React 根。安装者使用已构建产物，无须安装前端开发依赖。

`lib/model-config-ui.js` 是模型配置工厂的维护源；`web/src/components/modules/model/config-ui.js` 是带模块导出的镜像。修改工厂后需同步镜像，`check-model-source.mjs` 会拒绝漂移。

`lib/client-source.provenance.json` 记录发行产物 SHA-256、源码与配置哈希、输出模块成员、精确依赖版本，以及生成 CSS 所用的 Tailwind 和动画样式许可。来源记录不包含时间戳和机器绝对路径。

`build:check` 会重新构建并逐字节核对正式入口及来源记录。`release:check` 在此基础上校验上游参考快照、许可文件、来源分类、发行入口和源码哈希。材料校验不重新下载 tarball，也不能独立证明人工保存的外部来源记录，因此发布时还应保留构建与测试结果。

## 前端测试与独立重建

```sh
pnpm --dir web run build
pnpm --dir web test
```

先构建再测试，因为入口测试实际读取生成的 ModuleLoader 插件；缺失产物会失败，不跳过。测试使用 `--experimental-vm-modules`，Node 的实验性提示不是失败。

独立重建在 `web` 目录执行：

```sh
node scripts/check-clean-build.mjs /absolute/path/to/pnpm.mjs /absolute/path/to/pnpm-store/v11
```

脚本创建新的副本，排除原 node_modules、dist 和 plugin-dist，离线冻结禁脚本安装，然后构建并运行完整前端回归，比较 `dist/` 与 `plugin-dist/` 的所有产物哈希。验证期间源码或基线发生变化也会失败。临时根可用 `DSH_OCTOPUS_TMP` 指定，默认位于仓库同级 `tmp/octopus-release-source`。该结果限定相同工具链与已有缓存，不宣称跨操作系统逐字节重现。

Tailwind 扫描范围显式限定为 `web/src/`，不会因测试文件、生成目录或所在目录的 Git 忽略状态改变样式输出。

## 发行包

```sh
npm pack --dry-run --ignore-scripts --json > pack-files.json
python scripts/pack-release.py pack-files.json octopus-1.0.0.tgz
```

打包需要 Python >= 3.12。脚本以 npm 白名单为基础补入来源清单要求的隐藏文件（npm 默认会省略 `.gitignore` 和 `.npmrc`），固定 tar/gzip 元数据并校验包内字节。发行附件命名为 `octopus-1.0.0.tgz`。包内同时保留宿主源码、前端源码、构建脚本、锁文件、补丁、许可证和上游参考材料。正式包排除旧 `lib/client.js`、legacy 拼接输入、依赖目录及前端临时产物。解包后可直接运行 `node scripts/verify-release-materials.mjs --strict`。

## 历史基线与验证边界

旧 `lib/client.js`、`src/legacy/` 和 `src/dsh/*.txt` 只留在 Git 仓库用于旧实现回归，不是发行入口，也不包含于安装包。`build:legacy` 与 `build:legacy-check` 仅验证该历史组装链。旧产物完整对应源码与精确依赖仍不确定，不将新源码描述为对旧产物的逐字节还原。

隔离组件测试、ModuleLoader 注册测试与独立重建不等于在真实 DSH 窗口中的视觉验收。本次没有替换用户已安装插件，没有执行真实上游请求、浏览器登录或用户数据导入；这些限制在发行说明中保留。
