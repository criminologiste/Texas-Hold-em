# 德州夜局 · Friend Poker

面向朋友聚会的实时网页德州扑克：创建房间、邀请朋友、观战聊天，支持手机和桌面浏览器。使用虚拟筹码，不提供充值、提现或真实货币结算。

React 19 · TypeScript · Vite · Express 5 · Socket.IO · WebRTC

## 界面预览

以下截图来自独立测试账号与本地测试牌局。

![桌面牌桌](docs/images/table-desktop.png)

<details>
<summary>查看手机竖屏</summary>

<img src="docs/images/table-mobile.png" alt="手机竖屏牌桌" width="300">

</details>

## 功能

- **实时牌局**：2–22 人入座，公共房与密码房、准备开局、断线重连、跨设备恢复、排队观战。
- **完整下注流程**：翻牌前、翻牌、转牌、河牌；弃牌、过牌、跟注、加注、有效筹码全下、主池与边池结算。
- **牌局辅助**：牌型提示、本人视角胜率估算、摊牌展示、最近 50 手牌记录和回放。
- **房间交流**：文字、快捷回复、表情、录音消息、音效弹幕、WebRTC 实时语音及 Socket.IO 音频兜底。
- **外观与声音**：16 款 Live2D 荷官、8 组影视动作音包、桌布和布局调整；管理员上传背景、音乐及短音效。
- **账号与管理**：注册审核、头像与昵称、禁用/恢复、重置密码、游戏规则设置、房间监控与关闭。
- **房间治理**：房主移出成员、投票踢人、掉线后房主继任；服务端校验权限。
- **多端适配**：桌面、平板、手机竖屏和横屏。

## 快速开始

需要 Node.js 22.12+（推荐 22 LTS）和 npm 10+。项目使用 JSON 文件保存持久数据，无需数据库。

~~~bash
git clone https://github.com/criminologiste/Texas-Hold-em.git
cd Texas-Hold-em
npm ci
npm run setup
npm run dev
~~~

打开 [本地大厅](http://localhost:5173)，服务端健康检查为 [localhost:3000/api/health](http://localhost:3000/api/health)。

1. `npm run setup` 会创建带随机密码和会话密钥的 `.env`，已有文件不会被覆盖。
2. 在 `.env` 查看 `ADMIN_USERNAME`、`ADMIN_PASSWORD`，打开 [管理页](http://localhost:5173/admin) 登录。
3. 在大厅提交普通玩家注册申请，管理员在「注册审核」中同意。
4. 玩家使用原用户名、密码登录后即可建房。管理员凭证与玩家账号相互独立。

启动命令自动读取项目根目录的 `.env`；操作系统环境变量优先。开发服务器默认仅监听本机。

## 构建与验证

~~~bash
npm run typecheck
npm test
npm run build
npm start
~~~

构建后打开 [localhost:3000](http://localhost:3000)。`npm start` 只启动已有构建，不自动构建。

浏览器测试首次运行前安装浏览器：

~~~bash
npx playwright install chromium webkit
npm run verify
npm run check:repo
~~~

Linux CI 安装浏览器时使用 `npx playwright install --with-deps chromium webkit`。完整验证覆盖桌面、平板、手机及横屏；详情见 [开发指南](docs/development.md)。

## 部署

推荐用 Docker Compose 构建应用，再由 Caddy 或已有网关提供 HTTPS：

~~~bash
npm run setup
docker compose up -d --build
~~~

应用默认映射到宿主机 `127.0.0.1:3200`，运行数据保存到 Docker 命名卷。对公网使用前配置自己的域名和 HTTPS；跨设备麦克风通常需要安全上下文。完整步骤、systemd、TURN 与备份说明见 [部署指南](docs/deployment.md)。

## 项目结构

~~~text
src/          React 页面、组件、音视频 hooks、胜率 Worker、静态素材
server/       HTTP / Socket.IO 接口、牌局引擎、房间管理、JSON 存储
shared/       前后端共享类型、音频约束与内置音效清单
public/       Live2D 模型和运行库、音效文件
tests/        单元、集成与 Playwright 浏览器测试
scripts/      本地初始化、仓库检查
deploy/       systemd / coturn 配置模板
docs/         架构、开发、部署、接口、规则、素材与维护说明
.github/      CI、Issue / PR 模板、依赖更新配置
~~~

`data/`、构建输出、测试截图、历史发布包及本地运维资料不属于源码提交范围。原有资料保存在本地归档中，没有删除。

## 文档

| 文档 | 内容 |
| --- | --- |
| [文档导航](docs/README.md) | 按使用场景查找说明 |
| [开发指南](docs/development.md) | 安装、命令、调试、测试与常见问题 |
| [配置说明](docs/configuration.md) | 应用、开发代理、网关与 TURN 环境变量 |
| [架构说明](docs/architecture.md) | 模块关系、状态流、持久化与扩展边界 |
| [接口说明](docs/api.md) | HTTP 路由、令牌类型和 Socket.IO 事件 |
| [游戏与治理规则](docs/game-rules.md) | 筹码、观战、盲注、离桌与权限 |
| [部署指南](docs/deployment.md) | Docker、HTTPS、systemd、TURN 和备份 |
| [素材说明](docs/assets.md) | 内置资源、上传资源与音频处理 |
| [整理记录](docs/project-review.md) | 本次检查结果、已处理内容和后续事项 |
| [上传到 GitHub](docs/publishing.md) | 本仓库地址、SSH 认证和首次推送 |

## 运行边界

房间、进行中的牌局、聊天与手牌记录保存在内存，服务重启后清空；账号、设置和上传素材保存在数据目录。当前采用单实例架构，多进程共用数据目录或多个副本直接负载均衡不受支持。

观战人数没有业务层硬上限，但连接数、实时语音和资源消耗仍受服务器能力限制。22 人是牌局席位上限，不代表完成了该规模实时语音的容量验证。

## 贡献与许可

欢迎通过 Issue 反馈问题或提交 PR，参见 [贡献指南](CONTRIBUTING.md) 和 [安全说明](SECURITY.md)。

项目自有代码采用 [Apache License 2.0](LICENSE)。第三方代码、Live2D SDK、模型、图片和影视音频保留原有声明，不因根目录许可证而获得新的授权。当前完整版本保留这些资源，相关来源及 GPL 组合分发问题记录在 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
