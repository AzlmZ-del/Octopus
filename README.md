# Octopus

Octopus 是适用于 DeepSeek Harness（DSH）的本地多渠道 LLM 网关。你可以把多个模型服务接入渠道，再通过分组在对话中选择和切换模型。

## 功能

- **多渠道与分组路由**：为每个渠道配置地址、协议、模型和密钥；分组支持手动选择或故障转移、优先级、冷却、亲和期和健康探测。每个分组在 DSH 中显示为独立的 `octopus-g<ID>` 提供方。
- **模型能力与价格**：获取渠道模型，配置上下文、输出上限和推理等级；每日同步模型规格和参考价格，并保留手动覆盖。
- **余额与消耗**：按渠道查询余额，配置 JSON 字段路径和换算比例，并查看今日及单次消耗。余额访问令牌单独保存于宿主凭据库，不包含在渠道备份中。
- **实时日志与监控**：查看请求状态、用量、耗时、重试历史和错误详情；日志及请求／响应详情按保留条数保存于本地，重启后恢复；支持停止进行中的请求、清理日志及定时探测。
- **数据管理**：使用本地 SQLite 数据库保存配置和统计，支持备份导入与导出。
- **DSH 集成**：在左侧栏打开独立悬浮面板，使用宿主主题与语言，并提供 `octopus_gateway` 工具。Web 与 Desktop 的 DSH WebView 共用插件客户端入口。

## 安装

### 从发布包安装（推荐）

```bash
dsh plugin --profile desktop add dsh-octopus-gateway   # Desktop
dsh plugin --profile web add dsh-octopus-gateway       # Web
```

装完**重启该 profile 的 DSH 进程**（bundle 的 host 半边在启动时加载）。也可以在 DSH 的「插件市场 / 添加插件」里搜 `dsh-octopus-gateway` 安装。

> **找不到 `dsh` 命令？** 部分安装方式不会把 CLI 加进 PATH。可以直接调用宿主自带的入口（Windows）：
>
> ```powershell
> & "D:\Program Files\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd" plugin --profile desktop add dsh-octopus-gateway
> ```
>
> `--profile` 决定 profile 目录；profile 名与 `%USERPROFILE%\.dsh\profiles` 下的目录一致。

也可以让 DSH Agent 使用插件管理器安装。先调用 `{"action":"list_bundles"}` 检查是否已经安装，再使用以下工具参数：

```json
{
  "action": "install_bundle",
  "target": "dsh-octopus-gateway",
  "enabled": true
}
```

以上 JSON 是工具参数，不是终端命令。

### 从 Release 附件安装

下载 GitHub Release 的 `.tgz` 附件，在 DSH 的「添加插件」中输入安装包的绝对路径：

```json
{
  "action": "install_bundle",
  "target": "D:/Downloads/dsh-octopus-gateway-1.2.0.tgz",
  "enabled": true
}
```

安装包已包含客户端产物，无需使用者安装前端依赖或运行构建。安装后按插件管理器的提示完成启用或重启。

### 从源码构建（开发）

```bash
git clone https://github.com/AzlmZ-del/Octopus.git
cd Octopus
pnpm install --frozen-lockfile
pnpm run build        # 生成客户端产物与来源清单
pnpm test             # 宿主与历史回归
```

以本地目录安装进当前 profile，改码并重新构建后重启 DSH 即生效（不会重装依赖树）：

```bash
dsh plugin --profile desktop add "D:/Agents Work Folder/Octopus"
```

本地目录安装依赖该目录，源码变化后必须重新构建；构建产物变化后按插件管理器的提示重启，使新客户端加载。

### 验证安装

- DSH 左侧导航栏出现 **Octopus** 图标，点开是独立悬浮面板。
- 面板左侧导航依次是首页、渠道、分组、模型监控、日志与设置，各页能正常打开。
- 在「渠道」页新建一个渠道后，对话的模型选择器出现对应的 `octopus-g<ID>` 分组。
- npm 包名不带作用域：`dsh-octopus-gateway`。插件在 DSH 内的配置标识与包名一致，升级后配置照旧生效。

## 使用

在 Octopus 面板创建渠道和分组，再在对话中选择对应的 `octopus-g<ID>` 提供方及模型。

代理支持 `http://`、`https://`、`socks5://` 和 `socks5h://`，渠道代理优先于全局代理。两种 SOCKS 地址都由代理解析目标域名；undici 将 SOCKS5 支持标记为实验性。配置代理后，依赖缺失、配置无效或代理请求失败会明确报错，不会回退直连。

配置渠道时，模型 API 密钥会随数据库备份导出，请妥善保管备份。导入会在事务内校验父实体和渠道请求配置；缺失父实体或身份不一致的子记录会整批拒绝，不执行跨库 ID 映射。升级前也应先备份；卸载插件不会自动删除数据库。请勿同时启用使用同一路由的多个 Octopus 插件。

## 1.2.0 升级与验证

此前发布的 1.2.0 安装包已撤回，重新发布的同版本包含 HTTP 权限修复。已安装旧包的用户应重新下载附件并重新安装，不能仅凭版本号判断是否已更新。

需要 DSH >= 0.2.2-rc.5，并由宿主提供 `connection.admit` 准入服务。所有插件 HTTP 接口（包括日志事件流）先验证宿主 Host／Origin 和登录身份，仅允许所有者访问；未认证返回 401、来源或身份不允许返回 403，准入服务不可用时拒绝访问。插件不会通过仅检查本机地址来绕过认证。

升级后需完全退出并重新启动 DSH，加载新的后端模块；仅刷新窗口不能更新后端代码。新版本启用后产生的日志会按设置的保留条数持久化，请求／响应正文也会留存在本地数据库；旧版已经丢失的内存日志无法恢复。日志不包含在配置备份导出中，可使用清空日志操作删除已完成记录。

已执行离线组件、mock 上游、数据库重开及构建材料校验。真实上游重试、桌面窗口中的弹层定位与打开延迟、升级后的现场日志恢复未纳入自动化验收；筛选打开优化尚不能保证消除所有设备上的延迟。

## 来源与许可证

Octopus 基于 [xiaocqaq/octopus](https://github.com/xiaocqaq/octopus) 移植，以 AGPL-3.0-only 发布。完整许可证及第三方来源见 [LICENSE](LICENSE) 和 [NOTICE](NOTICE.md)。
