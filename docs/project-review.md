# 项目整理与检查记录

整理日期：2026-12-02。目标是保留完整功能，整理为可供 GitHub 托管和后续维护的项目。

## 本次完成

- 保留全部前后端源码、共享协议、测试、Live2D 模型、图片和音频。
- 首页从逐版本功能堆叠改为项目介绍、快速开始、目录与文档导航。
- 增加开发、配置、架构、接口、规则、部署、素材和维护文档。
- 添加自有代码 Apache-2.0 许可证，保留第三方许可并集中索引。
- 初始化本地 main 分支，配置用户提供的 origin；首次发布沿用远端已有的 Apache 许可证初始提交。
- 历史发布包、阶段文档和服务器专用脚本归入 .local/archive；原文件未删除。
- 配置示例改为通用域名、地址和路径；不依赖原服务器。
- 扩充 Git 忽略规则，隔离账号、上传媒体、凭证、测试产物及本地工具。
- Docker 改为从源码构建，并限定构建上下文。
- 启动命令自动读取 .env；增加不覆盖已有配置的随机凭证初始化。
- 正式运行时拒绝缺失、过短或明显占位的管理员密码和会话密钥。
- 补齐 Vite 对头像、音乐、背景和上传音效的代理。
- 添加 GitHub CI、Issue / PR 模板和仓库检查脚本；关闭自动依赖升级，避免生成机器人分支。

## 依赖整理

初次 npm audit 报告 15 项漏洞（3 critical、9 high、3 moderate）。保持现有主版本，更新 concurrently、Vite、Vitest、Zod，并重新解析修复后的传递依赖；ws 固定覆盖到 8.23.0，避免 Socket.IO 的较窄版本范围保留旧版。

旧 npm 10 在重新解析可选 peer dependencies 时遇到 edgesOut 异常；锁文件在独立临时目录使用 npm 11 生成，随后以项目声明的安装流程验证。正常使用者通过 npm ci 消费锁文件。

## 验证记录

本次在 Windows、Node.js 22.22.3、npm 10.9.8 环境验证：

| 项目 | 结果 |
| --- | --- |
| npm ci | 从重新生成的锁文件成功安装 |
| npm run typecheck | 通过 |
| npm test | 32 个测试文件、172 项测试通过 |
| npm run build | 前端和服务端均成功 |
| npm run test:e2e | 12 项通过，12 项按原配置跳过，没有失败 |
| npm audit | 0 项已知漏洞 |
| npm run check:repo | 提交候选文件、明显凭证、文件大小和文档链接检查通过 |
| setup-env 脚本 | 临时目录验证随机凭证、回环默认值及重复执行不覆盖 |
| Docker / systemd / TURN | 模板已整理，当前本机没有 Docker，未做目标环境部署验证 |
| GitHub Actions | Ubuntu 主分支检查已通过（9aa98ec）；后续提交结果以 Actions 为准 |

浏览器跳过项来自原有的 desktop-only 场景；注册/登录/对局及快捷消息流程在桌面、平板、手机、横屏均运行。截图取自本次独立测试会话，放入 docs/images。

构建仍有 Cubism 4 懒加载模块超过 500 kB 的体积提示，构建成功且现有渲染测试通过。本次以完整保留功能为优先，没有为压缩体积移除模型或重写渲染器。

候选文件中未发现原生产地址、工作机绝对路径或高置信度凭证模式；这不是覆盖所有形式密钥的保证。原有 31 个归档包共约 565 MiB 已移入本地归档，候选源码与素材约 76 MiB，最大单文件约 4.1 MiB，无需因现有文件大小配置 Git LFS。

GitHub SSH 身份检查使用官方文档中的主机公钥。持有人添加公钥后，远端读取认证已通过；仅为当前仓库配置已核实的 known_hosts 路径，没有修改全局 SSH 配置或读取私钥。

## 保留的运行边界

- 房间和未完成牌局在内存，重启会清空；单实例 JSON 存储不支持直接横向扩容。
- 历史上传背景、音乐与用户资料属于原实例数据，不自动随源码提供；新安装通过管理页上传。
- 上传媒体采用静态 URL，录音没有逐次房间鉴权，也没有自动保留期清理。
- 当前浏览器测试覆盖功能流程，不等于多用户容量、弱网或完整安全审计。
- 保留的 GPL 控制层、模型、SDK 和影视音频沿用原声明，相关核实事项见 [第三方说明](../THIRD_PARTY_NOTICES.md)，本次未删减功能。

## 首次推送前

1. 确认 GitHub 上的 criminologiste/Texas-Hold-em 仓库已创建，填写项目介绍。
2. 本地运行 npm run check:repo 并检查 git status，确保没有运行数据和凭证。
3. 提交源码并推送 main；origin 已配置为用户提供的 SSH 地址，具体命令见 [推送说明](publishing.md)。
4. 查看首次 GitHub Actions 执行结果；按需启用 Private vulnerability reporting。
5. 配置仓库 About 和 Topics，可使用 texas-holdem、poker、react、typescript、socket-io、webrtc。

项目包名保留 friend-poker；GitHub 仓库为 [criminologiste/Texas-Hold-em](https://github.com/criminologiste/Texas-Hold-em)。未虚构维护者联系方式。
