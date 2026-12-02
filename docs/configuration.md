# 配置说明

开发和生产启动命令使用 Node 的 `--env-file-if-exists=.env`，已有系统环境变量优先。Docker Compose 读取根目录 .env 后显式注入服务配置；systemd 使用 EnvironmentFile。

| 变量 | 应用默认值 | 说明 |
| --- | --- | --- |
| NODE_ENV | 未设置 | 生产必须设为 production；启用凭证检查 |
| HOST | 0.0.0.0 | 服务监听地址；setup 为本地开发写入 127.0.0.1 |
| PORT | 3000 | 应用监听端口 |
| DATA_DIR | 项目根目录/data | 相对路径以进程工作目录解析 |
| ADMIN_USERNAME | admin | 管理员名称，与玩家账号独立 |
| ADMIN_PASSWORD | 仅开发回退值 | 生产必填，至少 12 字符，拒绝示例占位值 |
| SESSION_SECRET | 仅开发回退值 | 生产必填，至少 32 字符；建议使用 setup 生成的随机值 |
| TURN_HOST | 空 | TURN 公网域名或 IP，不含协议和端口 |
| TURN_SECRET | 空 | 与 coturn static-auth-secret 相同的独立随机密钥 |

生产环境下 TURN_HOST 和 TURN_SECRET 必须同时填写或同时为空。应用通过 HMAC 生成有效期约 10 分钟的 TURN 凭证，端口固定为 3478。

开发回退凭证不是正式部署配置。更换 SESSION_SECRET 会让已有账号和管理员登录令牌失效；更换管理员密码后还应更换 SESSION_SECRET，以使已签发的管理员令牌失效。

## 网关配置

以下变量由 Caddy 使用，应用本身不读取：

| 变量 | 示例 | 用途 |
| --- | --- | --- |
| POKER_DOMAIN | poker.example.com | DNS 已指向服务器的自有域名 |
| ACME_EMAIL | admin@example.com | 证书联系邮箱 |
| POKER_UPSTREAM | 127.0.0.1:3200 | Docker 映射端口或 systemd 监听端口 |

旧版示例中的 PUBLIC_BASE_URL 没有对应实现，已移除。Vite 代理固定指向 localhost:3000；自定义开发 API 端口时同步修改 `vite.config.ts`。

## 测试专用变量

NIGHTTABLE_E2E_DATA_DIR 由 Playwright 创建，用于独立临时目录。它不是正式运行数据路径。不要使用个人 data 目录运行测试。

所有真实配置、密码、证书、数据目录均不提交到仓库。不要在日志、Issue 或截图中公开 .env 内容。
