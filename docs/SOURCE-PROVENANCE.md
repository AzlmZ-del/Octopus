# 源码来源

Octopus DSH 插件基于 xiaocqaq/octopus 移植，增加宿主适配、分组模型提供方、模型能力、余额、凭据和日志功能。来源与许可证材料见根 [NOTICE.md](../NOTICE.md)。

## 当前维护源码构建

宿主维护源是 [lib](../lib/) 下的普通 JavaScript，业务界面与 DSH 客户端接入维护于 [web/src](../web/src/)。根 [build-web-client.mjs](../scripts/build-web-client.mjs) 使用 [release-entry.ts](../web/src/dsh/release-entry.ts) 构建，生成导出的 [client-source.js](../lib/client-source.js)，不拼接历史压缩客户端。

业务界面打包 React/ReactDOM 19.2.8 并使用独立根；DSH 提供的 React 只用于宿主接入容器。模型配置工厂仍以 [model-config-ui.js](../lib/model-config-ui.js) 为唯一维护源，由前端镜像检查保证同步。详细命令见 [BUILD.md](BUILD.md)。

生成的 [client-source.provenance.json](../lib/client-source.provenance.json) 类型为 `reconstructed-typescript-bundle`，记录维护源码、构建配置、冻结锁文件、补丁、source map、依赖与样式、输出摘要。当前构建记录 102 个实际打包依赖，均对应原 139 包参考许可材料中的包版本；许可清单另保留 3 条 React 18 历史本地冻结安装材料，共 142 条，不代表当前运行包含 142 个包。

当前安装包应随附维护源码、构建所需配置与已生成运行产物，排除历史压缩客户端及片段组装输入。严格材料校验、独立重建与实际 tgz 字节核对仍须基于最终源码执行；生成来源记录不等于这些验收已经通过，结果见 [RELEASE-STATUS.md](RELEASE-STATUS.md)。

## 维护源码的恢复过程

早期源码归档遗漏了候选前端。2026-12-08 从固定上游快照开始，按本机会话中成功的 write/edit 记录重放 569 次修改、涉及 86 个文件，恢复到 [web](../web/)；未执行历史 shell 命令。这些源码随后继续维护，现已进入当前客户端构建链。

此前版本曾因与本地完整插件的界面、功能及交互存在差异而被撤回。本轮维护源码构建不等于已经找回历史原版未压缩源码，也不能仅凭同源上游或构建成功宣称完全等价；需要逐项运行验证。此前实验版的测试、包检查和 Web/Desktop 验收结果仅证明当时版本。

## 历史完整客户端材料及未证实部分

历史恢复版通过 `src/legacy/client-prefix.js.txt`、模型配置工厂、`src/legacy/client-suffix.js.txt`、`src/dsh/adapter-body.js.txt` 和 `src/dsh/loader-end.js.txt` 拼接，来源类型为 `preserved-client-assembly`。其确定性组装证明保存片段与产物的关系，不能证明压缩客户端的原始 TS/TSX、精确依赖及构建谱系。当前构建已不使用这些片段；它们仅留作仓库历史回归基线。

2026-12-09 的本地调查找到 `dsh-plugin/octopus-2.2.3-source.zip`，SHA-256 为 `88a2825bd53ef19ab89e82c29f74f5b28885aa2d1d8c2676a9e9ee1bd6dbdbaa`。归档含 87 项、解压 3,000,958 字节，不含 TS/TSX/JSX、source map 或包管理锁文件。归档客户端 SHA-256 为 `3c921762106c84a430ee5417febe9bdfed2b875221ee21ea0c1da28a67558402`，不同于当时安装版客户端的 `695c4c2e2bb496f7e716788bd10baafd1ec93c74fc7259e79e0018cb88845804`；87 项中 67 项与当时安装目录同路径字节相同。因此该旧归档不能证明当时安装客户端的精确对应源码或构建链。

既有 `octopus-refresh`、`octopus-daily` 临时快照也未能映射到该历史客户端；调查限于已枚举的 Octopus 临时文件和归档，并非整个磁盘穷举。历史压缩核心 UI 的未压缩源码与精确依赖谱系仍未证实。当前维护源码的 source map 只证明当前重建实现，不能倒推原版源码已恢复。

## 固定上游参考与发布边界

[reference/upstream-v0.13.13](../reference/upstream-v0.13.13/) 保存提交 `1a8dfdec8f285409d63bdafa17b67b9777d43063` 的参考源码，哈希见其 [SNAPSHOT.json](../reference/upstream-v0.13.13/SNAPSHOT.json)，保留原始字节和许可通知。参考快照、历史产物与当前维护源码是不同材料，各自证据不能互相替代。

仓库保持私有，历史 1.0.0 发布已撤回。当前源码构建、实际包检查、真实 DSH 界面、Desktop 及真实上游验证分别记录于 [RELEASE-STATUS.md](RELEASE-STATUS.md)。后续发布或安装状态必须以实际执行结果为准。
