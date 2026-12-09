# dsh-octopus

Octopus 是适用于 DeepSeek Harness（DSH）的本地多渠道 LLM 网关。你可以把多个模型服务接入渠道，再通过分组在对话中选择和切换模型。

## 功能

- **多渠道与分组路由**：为每个渠道配置地址、协议、模型和密钥；分组支持手动选择或故障转移、优先级、冷却、亲和期和健康探测。每个分组在 DSH 中显示为独立的 `octopus-g<ID>` 提供方。
- **模型能力与价格**：获取渠道模型，配置上下文、输出上限和推理等级；每日同步模型规格和参考价格，并保留手动覆盖。
- **余额与消耗**：按渠道查询余额，配置 JSON 字段路径和换算比例，并查看今日及单次消耗。余额访问令牌单独保存于宿主凭据库，不包含在渠道备份中。
- **实时日志与监控**：查看请求状态、用量、耗时、重试历史和错误详情；支持停止进行中的请求、清理日志及定时探测。
- **数据管理**：使用本地 SQLite 数据库保存配置和统计，支持备份导入与导出。
- **DSH 集成**：在左侧栏打开独立悬浮面板，使用宿主主题与语言，并提供 `octopus_gateway` 工具。Web 与 Desktop 的 DSH WebView 共用插件客户端入口。

## 使用

npm 发布完成后，在 DSH 客户端的“插件 → 添加插件”中输入 `dsh-octopus` 即可安装最新版本；输入 `dsh-octopus@1.0.1` 可固定本次版本。仅上传 GitHub Release 不会更新 npm 短包名。当前发布状态见 [RELEASE-STATUS.md](docs/RELEASE-STATUS.md)。

也可以安装 GitHub Release 的 `.tgz` 附件。包内已包含客户端产物，无需使用者安装前端依赖或运行构建。

在 DSH 的“插件”页面添加安装包的绝对路径，或让 DSH Agent 调用 `plugin_manager`。先用 `{"action":"list_bundles"}` 核对当前 profile，确认目标和版本，再将以下示例的路径换为真实附件路径：

```json
{
  "action": "install_bundle",
  "target": "D:/Downloads/dsh-octopus-1.0.1.tgz",
  "enabled": true
}
```

这是工具参数，不是终端命令。DSH 插件管理器也支持本地目录目标：开发者按 [BUILD.md](docs/BUILD.md) 冻结安装依赖并构建后，可将 `target` 改为仓库绝对路径。目录安装保留对本地源码的依赖，运行入口变化后需重新构建，并按工具返回的 `application` / `nextStep` 核对启用或重启结果。不要把安装命令成功视为界面已加载，也不要同时启用使用同一路由的旧版 Octopus。

代理支持 `http://`、`https://`、`socks5://` 和 `socks5h://`，渠道代理优先于全局代理。两种 SOCKS 地址都由代理解析目标域名；undici 将 SOCKS5 支持标记为实验性。配置代理后，依赖缺失、配置无效或代理请求失败会明确报错，不会回退直连。

安装并启用后，在 Octopus 面板创建渠道和分组，再在对话中选择对应的 `octopus-g<ID>` 提供方及模型。

配置渠道时，模型 API 密钥会随数据库备份导出，请妥善保管备份。导入会在事务内校验父实体和渠道请求配置；缺失父实体或身份不一致的子记录会整批拒绝，不执行跨库 ID 映射。升级前也应先备份；卸载插件不会自动删除数据库。

## 来源与许可证

Octopus 基于 [xiaocqaq/octopus](https://github.com/xiaocqaq/octopus) 移植，以 AGPL-3.0-only 发布。完整许可证及第三方来源见 [LICENSE](LICENSE) 和 [NOTICE](NOTICE.md)。
