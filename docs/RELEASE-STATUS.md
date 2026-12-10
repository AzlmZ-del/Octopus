# Octopus 修复与发行候选验收

## 1.0.0 独立包发布准备（2026-12-10）

npm 包名已改为 `dsh-octopus-gateway`，与已存在的 `dsh-octopus` 分离；插件显示名称仍为 Octopus。起始版本按用户要求为 `1.0.0`。GitHub 仓库公开，npm 包发布后，DSH 客户端应输入 `dsh-octopus-gateway` 安装本包。

此前的 `dsh-octopus` 1.0.1 预发布属于旧包名候选，不作为本次发行入口。当前代码将运行时 bundle 与 ModuleLoader ID 统一为 `dsh-octopus-gateway`；内部 HTTP 路由 `/__dsh-octopus` 保持不变，避免改变应用 API。

GitHub 正式 [v1.0.0 Release](https://github.com/AzlmZ-del/Octopus/releases/tag/v1.0.0) 已创建，目标提交为 `7d18328fa481999010d9c746860aac2102f83a66`。附件 `dsh-octopus-gateway-1.0.0.tgz` 含 553 个文件、10,044,275 字节，SHA-256 为 `1517723f65bec0f8b692129557db7625bb5d209e73b05ebd091ba619c0cd3575`；`SHA256SUMS.txt` 已一并上传。npm 包发布仍是独立步骤；在 npm 发布前，客户端输入包名不会安装本次版本。


核实日期：2026-12-10（Asia/Shanghai）。改名及发行状态提交为 `7d18328fa481999010d9c746860aac2102f83a66`，分支 `rebuild-octopus-client`。远程 `AzlmZ-del/Octopus` 已公开，旧 `v1.0.1` 预发布仍保留为历史候选，不代表本次包名发行。

## 本轮结果

当前客户端从 `web/src/dsh/release-entry.ts` 经 TypeScript/Vite 构建，导出 `lib/client-source.js`。业务 React/ReactDOM 19.2.8 使用独立根，宿主 React 仅用于接入容器。历史压缩客户端和片段不进入候选安装包。构建方法见 [BUILD.md](BUILD.md)，快速安装工具参数见 [README.md](../README.md)。

对照用户提供的本地插件，开工时宿主模块字节一致；以下宿主问题是检查中复现的既有缺陷，前端及构建问题来自当前维护实现。

- 修复默认构建把 pnpm 当作本地 JavaScript 文件执行的问题；分离依赖安装与构建，统一编译样式、ModuleLoader 包装、source map 和来源记录。
- 恢复页面保留、实例主题图表、Shadow DOM 内截图、日志搜索/多选筛选/排序/清空确认；清空请求状态由实例持有，避免工具栏卸载后丢失 pending 与失败反馈。
- 备份导入验证父实体和渠道请求配置身份，冲突事务回滚；恢复七张统计表，重复导入不累加已有主键。
- 故障转移各选择分支跳过不可用成员。
- 声明固定 `undici@8.11.2` 依赖；代理支持缺失或初始化失败时明确报错，禁止静默直连；保留 HTTP/HTTPS/SOCKS5/SOCKS5H。

## 已完成的验收

环境：Windows、Node.js 24.22.1、pnpm 11.28.5。宿主契约参考当前安装 DSH 0.2.2-rc.5；未据此声称其他宿主版本均兼容。

| 验收 | 实测结果 |
| --- | --- |
| 宿主及历史客户端回归 | 465/465 通过，0 失败 |
| 当前维护前端离线回归 | 204/204 通过，0 失败 |
| 类型检查、构建、重复构建一致性 | 通过 |
| 严格来源材料校验 | missing/blockers 均为空；102 个客户端输出包，142 条许可材料、159 份全文及 2 份历史参考 |
| 独立离线冻结重建 | 345 个前端包，锁文件不变；175 个产物逐字节一致，独立副本 204 项测试通过 |
| 隔离浏览器保留页测试 | 页面/草稿保留、双实例隔离、设置重试、模型编辑器与订阅释放通过，React 错误为空 |
| 隔离浏览器生产前端测试 | 独立 bundle、Shadow DOM 样式、侧栏/面板注册与卸载通过，React 错误为空 |
| 实际代理回环集成 | HTTP 转发、HTTPS 目标 CONNECT、SOCKS 域名转发、拒绝 CONNECT 不直连及凭据隔离通过 |
| 候选 tgz | 553 个普通文件；含入口、维护源码、两级锁文件、补丁、许可、快照和 source map；无重复成员或链接；排除历史压缩客户端、旧组装输入及临时/用户数据 |
| 解包验证 | 入口语法、严格材料校验、根依赖离线冻结禁脚本安装通过 |
| 差异检查 | 保留既有 CRLF；`git -c core.whitespace=cr-at-eol diff --check` 通过 |

客户端 SHA-256：`923ef5c9bafd512295e82531f70b2e5ae596efe432148f96861ab1e10bf384ca`。

本次候选附件将位于 `tmp/release/dsh-octopus-gateway-1.0.0.tgz`，最终归档摘要及字节核验结果见同目录 `verification.json`。摘要不写入包内文档，以避免摘要自引用。npm dry-run 清单需由 `pack-release.py` 补入根 `pnpm-lock.yaml`、参考快照 `.gitignore` 与 `web/.npmrc`，不能直接用 npm pack 替代。

独立重建报告保存在 `tmp/octopus-release-source/clean-build-Qpb2kx/result.json`。本轮开工前修改的回退副本保存在 `tmp/repair-20261210/baseline-20261210-011141/`；临时材料供本地排错，不进入发行包。

## 运行与发布边界

这是可供安装验收的源码构建候选，不是已经发布或已经部署的稳定版。尚未在当前 Desktop 加载此最终包，也未执行真实上游模型、余额、登录或真实用户数据迁移。浏览器使用隔离页面和受控响应，不能替代这些验收，也不能证明与历史完整插件逐项等价。正式稳定发布前仍须完成实际 DSH 使用验收并取得发布授权。

备份导入采用保守身份校验，不做跨库 ID 映射；改名或改地址后的旧备份可能被拒绝。相同请求身份并不代表备份经过认证，仍只应导入可信备份。统计已有主键保留本地值，总计仅全零时恢复；小时统计按现有 hour 主键处理。SOCKS 属于 undici 实验性支持，未验证 HTTPS 代理服务器及 SOCKS 用户名密码认证。

## 历史记录边界

旧包名的历史 1.0.0 Release 和 `v1.0.0` 标签曾撤回；本次 `dsh-octopus-gateway@1.0.0` 是独立 npm 包的起始版本。2026-12-09 的片段组装版曾有 415 项根回归及用户手动 Desktop 使用确认，随后移除临时插件并恢复旧插件；这些均不作为当前维护源码候选的运行通过证据。

历史压缩客户端原始未压缩源码与精确依赖谱系仍未证实。当前包随附自身维护源码、锁文件和构建记录，严格检查针对当前实现；不宣称找回历史原版源码。详细来源与旧归档调查见 [SOURCE-PROVENANCE.md](SOURCE-PROVENANCE.md) 和 [NOTICE.md](../NOTICE.md)。
