# 开发指南

## 环境与首次启动

使用 Node.js 22.12+（推荐 22 LTS），npm 10+。Windows PowerShell、macOS 和 Linux 均可使用以下命令：

~~~bash
npm ci
npm run setup
npm run dev
~~~

`.nvmrc` 记录本次验证的 Node 版本。无需 Python、FFmpeg、数据库或云服务账号即可运行现有应用；历史素材制作工具不参与构建。

`npm run setup` 不覆盖已有配置。也可手动复制 `.env.example` 为 `.env`，填写管理员密码和会话密钥。管理员登录 `/admin`，普通玩家需先注册并通过审核。

## 命令

| 命令 | 用途 |
| --- | --- |
| `npm run setup` | 初始化随机本地凭证 |
| `npm run dev` | 同时启动 API 和 Vite |
| `npm run dev:server` | Node + tsx 监听服务端源码 |
| `npm run dev:web` | 单独启动 Vite |
| `npm run typecheck` | 前端与服务端 TypeScript 检查 |
| `npm test` | 全部 Vitest 单元、组件、接口集成测试 |
| `npm run test:watch` | Vitest 交互模式 |
| `npm run build` | 生成 dist-server 和 dist |
| `npm start` | 读取 .env，运行构建后的服务 |
| `npm run test:e2e` | Playwright 自动构建并启动独立测试服务 |
| `npm run verify` | 类型检查、Vitest、构建、浏览器测试 |
| `npm run check:repo` | 检查提交候选文件、明显凭证、大小和文档链接 |

`verify` 与浏览器测试的 webServer 都会构建；这是当前测试配置的行为。

## 测试隔离

集成测试在系统临时目录保存数据，并使用独立端口（例如 3198、3199）；Playwright 使用 3301。不要在这些端口运行个人实例。

~~~bash
npx playwright install chromium webkit
npm run test:e2e
~~~

Linux 需用 `--with-deps` 安装浏览器系统依赖。桌面、平板和横屏项目使用 Chromium，iPhone 项目使用 WebKit。

测试凭证只用于本地测试服务器。Playwright 明确设置 `NODE_ENV=test`、回环地址和独立数据目录，不使用个人 `.env` 中的管理员身份。它会在 `test-results/`、`playwright-report/` 写入截图和报告，均已忽略。

## 常见问题

- **注册后不能直接登录**：先去管理页同意申请。管理员账号不自动等同于普通玩家账号。
- **页面显示旧内容**：生产服务读取 `dist/`；修改前端后重新构建。开发时访问 5173。
- **本地上传的头像或背景看不到**：通过 Vite 的代理访问，代理包含 API、Socket.IO、头像、音乐、背景和上传音效。
- **麦克风无法启用**：检查浏览器权限；本机 localhost 可测试，远程地址请使用 HTTPS。
- **手机访问不到开发服务器**：本机默认监听 127.0.0.1。局域网临时测试可将应用 HOST 改成 0.0.0.0，并运行 `npm run dev:web -- --host 0.0.0.0`。不要将 Vite 开发服务器作为公网服务。
- **管理员密码不生效**：检查系统环境变量是否覆盖 .env，修改后重启服务。
- **E2E 提示浏览器不存在**：安装 Playwright 的 Chromium 与 WebKit，不只是系统 Chrome。
- **EADDRINUSE**：关闭占用对应端口的个人进程；不要结束不认识的服务。

## 修改约定

共享协议放在 `shared/types.ts`；规则由服务端校验，前端只展示合法操作。新增媒体时同时记录来源，账号或规则行为变化应补充对应测试。避免为排版或文档调整重排全部源码。
