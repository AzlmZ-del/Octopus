# Octopus 功能介绍

在 DSH 中集中管理多个模型渠道，通过分组选择模型或自动故障转移。

- **渠道管理**：配置服务地址、协议、模型和多组密钥，支持模型发现、参数覆盖和余额查询。
- **分组路由**：组合不同渠道的模型，手动切换成员，或按优先级和健康状态进行故障转移。
- **模型配置**：查看和调整上下文、输出上限、推理等级及参考价格，保留手动设置。
- **余额与消耗**：配置余额接口、查询字段和换算比例，查看余额、今日消耗与单次消耗。
- **日志与监控**：查看请求状态、耗时、用量、费用、重试历史和错误详情，停止请求并设置定时探测。
- **备份与恢复**：导出和导入本地配置、统计及模型参数；导入要求父实体完整且身份一致，冲突会整批回滚，不执行跨库 ID 映射。
- **外观与语言**：支持浅色、深色及跟随宿主主题，提供简体中文、繁体中文和英文界面。

## 开发与构建

此目录是当前客户端维护源码，已进入根构建链。业务界面使用 React/ReactDOM 19.2.8 独立根，宿主 React 只渲染接入容器。实际发行入口为 [release-entry.ts](src/dsh/release-entry.ts)，产物进入 [plugin-dist](plugin-dist/) 并同步根导出。

使用 Node.js >= 22.19.0 和 pnpm 11.28.5，在仓库根目录执行：

```sh
pnpm install --frozen-lockfile --ignore-scripts --config.manage-package-manager-versions=false
pnpm --dir web install --frozen-lockfile --ignore-scripts
npm run build
pnpm --dir web test
```

根构建不自动安装依赖。代理支持 `http:`、`https:`、`socks5:` 和 `socks5h:`；SOCKS5 支持为实验性，代理失败不会回退直连。模型配置工厂维护于 [model-config-ui.js](../lib/model-config-ui.js)，前端镜像一致性由构建检查。完整构建、独立重建、打包与验收步骤见 [BUILD.md](../docs/BUILD.md)，安装入口见根 [README.md](../README.md)。

历史压缩客户端的原始源码谱系仍未证实，当前源码是维护中的重建实现；不能以本次构建替代历史原版等价性或真实 DSH 验收。当前结果见 [RELEASE-STATUS.md](../docs/RELEASE-STATUS.md)。
