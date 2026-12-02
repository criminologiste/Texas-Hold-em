# 架构说明

应用是单进程、服务端权威的实时牌桌。浏览器负责交互和渲染，Express 与 Socket.IO 负责认证、规则验证和向每个玩家发送其有权查看的状态。

~~~mermaid
flowchart LR
  Browser["浏览器：React / Vite"] -->|HTTP| API["Express API"]
  Browser <-->|Socket.IO| Rooms["RoomManager"]
  Browser <-->|WebRTC / 音频帧| Voice["VoiceHub"]
  API --> Rooms
  API --> Stores["JSON 存储与上传文件"]
  Rooms --> Engine["PokerEngine"]
  Rooms --> Stores
  Browser --> Worker["本地胜率 Worker"]
~~~

## 模块职责

| 位置 | 职责 |
| --- | --- |
| src/App.tsx | 账号和房间会话、实时连接、音频状态与页面切换 |
| src/components/ | 大厅、牌桌、管理页、聊天、下注、摊牌与记录 |
| src/hooks/ | 实时语音、录音、动作音频、提示音与胜率计算 |
| src/lib/holdem-equity.ts / equity.worker.ts | 根据本人底牌、公共牌和对手人数估算胜率 |
| server/index.ts | HTTP 路由、上传、Socket.IO 连接与事件校验 |
| server/services/room-manager.ts | 房间生命周期、成员、观战、治理、消息、计时器 |
| server/poker/ | 牌堆、下注轮次、有效筹码、边池、胜负与摊牌 |
| server/storage/ | 账号、配置、音乐、背景和音效 JSON 存储 |
| shared/ | 客户端视图、动作和语音协议的 TypeScript 类型 |
| src/vendor/live2d-widget/ | 保留的第三方 Cubism 2 控制代码 |
| src/lib/cubism4-dealer.ts | Pixi / Cubism 4 加载和渲染适配 |

## 会话与数据流

1. 玩家提交注册，管理员审核后才可获取账号令牌。
2. 使用账号令牌创建或加入房间，返回独立的房间会话令牌。
3. Socket.IO 握手以房间令牌认证。
4. 服务端接收动作，验证玩家身份和合法操作，然后更新牌局。
5. 每个连接收到独立 RoomView；未公开的他人手牌被隐藏，观战者不可操作。
6. 禁用账号、移出成员或关闭房间时撤销相应会话和语音成员资格。

管理员令牌约 12 小时有效；账号令牌约 90 天有效，并通过 accessVersion 支持禁用和密码重置后的失效。管理员令牌使用独立用途标记，不能替代玩家身份。

## 数据保存

| 数据 | 保存方式 | 重启后的行为 |
| --- | --- | --- |
| 账号及审核/禁用状态 | data/accounts.json | 保留 |
| 全局规则 | data/settings.json | 保留 |
| 音乐、背景、音效元数据 | data 下对应 JSON | 保留 |
| 头像、音乐、背景、录音、上传音效 | data 下子目录 | 保留 |
| 房间、手牌、聊天、观战队列、投票 | 进程内存 | 清空 |
| 音量、外观、账号会话等 | 浏览器存储 | 按客户端逻辑恢复 |

JSON 存储使用临时文件与 rename；不同 Store 的写入策略分别由实现负责。没有跨进程写锁或数据库事务，不能让多个实例同时写同一数据目录。

## 音视频与静态资源

实时语音通过 WebRTC 建连；服务端转发信令并提供可选 TURN 凭证。连接不通时可使用 Socket.IO 转发音频帧。录音消息则走 HTTP 上传并保存为文件。上传媒体按不可预测的文件名公开提供静态访问，并非逐次进行房间鉴权。

开发时 Vite 代理动态请求；构建后 Express 同时提供 dist 和上传媒体。大多数服务端依赖由 tsup 打包，Docker 仍安装生产依赖以支持运行时解析。

## 扩展边界

增加多实例部署前，需要外置房间状态、跨节点事件路由、持久化事务和共享媒体存储，不能仅增加 Socket.IO adapter。CPU 密集的胜率估算已移至浏览器 Worker，但服务端连接容量和语音开销仍需按实际人数压测。
