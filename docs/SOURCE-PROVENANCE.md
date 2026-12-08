# 源码来源

Octopus DSH 插件基于 [xiaocqaq/octopus](https://github.com/xiaocqaq/octopus) 前端移植，增加宿主适配、分组模型提供方、模型能力、余额、凭据和日志功能。上游来源和许可文件见根目录 NOTICE。

## 1.0.0 发行入口

| 部分 | 维护源 | 发行材料 |
| --- | --- | --- |
| 宿主逻辑 | `lib/` 中普通 JavaScript 模块 | 原样分发，可直接运行 |
| 模型配置工厂 | `lib/model-config-ui.js` | `web/src/components/modules/model/config-ui.js` 为带模块导出的镜像，构建前校验 |
| 前端页面与实例生命周期 | `web/src/` | Vite 编译，使用独立 React 根、Shadow DOM 和所属 QueryClient |
| DSH 注册入口 | `web/src/dsh/plugin.ts` | `lib/client-source.js`，ModuleLoader 单文件插件 |
| 构建和依赖 | `web/package.json`、锁文件、pnpm workspace、配置和补丁 | 随安装包提供；构建使用 pnpm 11.28.5 |
| 构建来源证明 | `lib/client-source.provenance.json` | 产物及维护源哈希、输出模块成员和精确依赖版本、样式许可记录 |

原始 `octopus-1.0.0-source.zip` 漏掉了候选前端。2026-12-08 从固定上游参考快照开始，按本机会话中有成功结果的 write/edit 文本记录按时间重放，恢复 569 次修改、涉及 86 个文件；未执行历史 shell 命令。随后重新生成版本限定的拖拽库补丁，并完成冻结依赖安装、类型检查、回归和独立目录重建。后续新增的发行包装、接口适配和回归均在当前仓库维护。

恢复记录用于找回源码，不作为运行成功的依据；本次实际构建和测试结果记录于 RELEASE-STATUS。发行入口从可维护源码重新构建，不需要读取 legacy 拼接输入。

## 上游参考

`reference/upstream-v0.13.13/` 保存提交 `1a8dfdec8f285409d63bdafa17b67b9777d43063` 的前端参考，文件哈希见该目录的 `SNAPSHOT.json`。其角色描述指历史 DSH 压缩客户端，不作为新发行产物对应源码的声明。原参考快照保留原始字节和许可通知。

上游独立 SPA 的入口不能直接作为 DSH 插件入口；发行包使用本仓库的注册、主题语言桥、DOM 容器和清理边界。

## 旧客户端边界

`lib/client.js`、`src/legacy/` 和 `src/dsh/*.txt` 是历史维护基线，完整原始 TS/TSX 和精确依赖来源仍不确定。它们留在 Git 中供旧测试对照，正式安装包明确排除旧客户端及拼接输入。新前端不声称与旧压缩产物逐字节相同。

两项原许可缺口已通过精确 npm gitHead 及维护者接受的后补许可解决，来源和证据强度分别保留。最终发行依赖清单由实际输出模块与冻结安装的包信息生成，不用上游参考闭包代替最终产物清单。

仓库保持私有；接收发行包者同时取得构建所需源码、锁文件、补丁和许可材料。真实 DSH 界面的视觉效果、真实上游请求和浏览器登录验证范围见发布状态及发行说明。
