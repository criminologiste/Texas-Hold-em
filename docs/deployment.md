# 部署指南

推荐单实例部署。先备份已有 data 与 .env，维护期间停止入桌；服务重启会丢失内存中的房间和未完成牌局。

## Docker Compose

准备 Docker Engine 与 Compose 插件，在项目根目录执行：

~~~bash
npm run setup
docker compose up -d --build
docker compose ps
docker compose logs --tail=100 poker
~~~

没有 Node 的服务器可手动复制 .env.example 为 .env，并使用密码管理器生成 ADMIN_PASSWORD 和 SESSION_SECRET。Compose 会显式设置容器 NODE_ENV=production、HOST=0.0.0.0、PORT=3000 和 DATA_DIR=/app/data，因此本地 .env 中的开发端口不会影响容器。

Dockerfile 自行安装依赖并构建前后端，无需先在宿主机生成 dist。运行容器使用 node 非 root 用户、只读根文件系统、持久数据卷和独立 tmpfs。

默认映射为宿主机 127.0.0.1:3200 → 容器 3000，适合由宿主机 HTTPS 网关转发。命名卷 poker-data 的实际名称通常带 Compose 项目前缀。首次运行将创建空账号和媒体存储，之后通过管理页初始化。

## HTTPS 与 Caddy

1. 将自己的域名 DNS 指向服务器，开放 TCP 80/443。
2. 安装 Caddy，复制根目录 Caddyfile 到 /etc/friend-poker/Caddyfile。
3. 创建 /etc/friend-poker/caddy.env：

~~~dotenv
POKER_DOMAIN=poker.example.com
ACME_EMAIL=admin@example.com
POKER_UPSTREAM=127.0.0.1:3200
~~~

替换示例域名和邮箱，确保 Caddy 用户可读这两个文件。

使用系统已有的 Caddy 服务时，将等价站点配置和环境变量并入该服务；或者安装本项目的 deploy/friend-poker-caddy.service。两种方式选择一种，避免争用端口。独立模板假设 Caddy 位于 /usr/bin/caddy 且系统已有 caddy 用户。

~~~bash
sudo install -m 0644 deploy/friend-poker-caddy.service /etc/systemd/system/friend-poker-caddy.service
sudo systemctl daemon-reload
sudo systemctl enable --now friend-poker-caddy
sudo journalctl -u friend-poker-caddy -n 100 --no-pager
~~~

Caddy 自动申请域名证书并代理 WebSocket。HTTPS 必须提供有效证书；普通远程 HTTP 地址通常无法使用麦克风。不要公开 Vite 开发服务器。

应用配置 trust proxy=1，假设恰好一层可信反向代理；增加 CDN 或多层代理时先复核客户端 IP 和限频行为。

## 直接使用 Node + systemd

准备 Node.js 22.12+、npm、friendpoker 系统用户和 /opt/friend-poker 目录。复制源码到该目录并确保该用户能写 data，然后执行：

~~~bash
npm ci
npm run setup
npm run build
~~~

正式 .env 至少设置：

~~~dotenv
NODE_ENV=production
HOST=127.0.0.1
PORT=3200
DATA_DIR=/opt/friend-poker/data
ADMIN_USERNAME=admin
ADMIN_PASSWORD=填写至少12字符的独立随机密码
SESSION_SECRET=填写至少32字符的独立随机密钥
~~~

使用实际随机值，限制 .env 权限（如 0600），并确保 friendpoker 用户能读取。EnvironmentFile 会覆盖 service 中的同名 Environment，因此不要保留 development、3000 或不合适的 HOST。

deploy/friend-poker.service 假设 Node 在 /usr/bin/node；先用 `command -v node` 核对并按实际路径修改 ExecStart。随后安装和启动：

~~~bash
sudo install -m 0644 deploy/friend-poker.service /etc/systemd/system/friend-poker.service
sudo systemctl daemon-reload
sudo systemctl enable --now friend-poker
sudo journalctl -u friend-poker -n 100 --no-pager
~~~

Caddy 继续转发到 127.0.0.1:3200。systemd 数据目录和 Docker 命名卷是两种独立部署方式，不会自动互通。

## 可选 TURN

不设置 TURN 也可以运行。跨 NAT 的实时语音可通过 TURN 提高连通率，Socket.IO 音频通道仍作为兜底。

1. 安装 coturn，按发行版确认 turnserver 路径及服务用户。
2. 在 deploy/turnserver.conf 替换 __LOCAL_IP__、__PUBLIC_IP__、__TURN_HOST__、__TURN_SECRET__。
3. 将配置以 root:coturn、0640 权限安装到 /etc/coturn/friend-poker.conf；若系统用户不同，调整组名。
4. 应用 .env 设置相同 TURN_HOST 和 TURN_SECRET。
5. 将 deploy/coturn-friend-poker.conf 作为 coturn.service.d 下的 override，按发行版确认运行目录。
6. 开放 TCP/UDP 3478 与 UDP 49160–49200，重启 coturn 和应用。

模板用于有公网映射的主机；无 NAT 时应按实际网络调整 external-ip。不要原样运行含占位符的配置。

## 备份与升级

备份范围：全部 data、.env 和网关配置。源码和 dist 不能替代数据备份。运行数据含密码哈希和录音，不放到公开仓库或 Release。

升级步骤：停止新牌局 → 备份数据 → 运行验证 → 停止旧实例 → 部署并启动 → 验证健康检查、管理员登录和新建房间。备份 JSON 时建议先停服务，避免跨文件不一致。

Docker 可停止 poker 后，通过挂载相同命名卷的临时容器导出 /app/data；恢复前确认目标卷和权限，保留原备份。不要执行 `docker compose down -v`，该参数会移除持久卷。

当前没有数据库迁移框架；重大版本升级需阅读相关存储变更，并在数据副本上验证。回退代码前同时检查新版本数据格式是否仍被旧版本支持。

## 部署验收

- /api/health 返回 ok。
- 公网 HTTPS、WebSocket 和 /admin 可用。
- 申请、审核、登录、建房和双人动作同步正常。
- 头像、背景、音乐和短音效上传可访问。
- 重启后账号和素材保留，旧房间清空符合预期。
- 跨设备检查麦克风、静音、TURN 或音频兜底。

本次整理没有访问或修改原生产服务器。Docker、systemd 和 TURN 模板应在目标机器按上述步骤验收。
