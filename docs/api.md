# 接口说明

本文件提供开发索引，不是稳定的独立 SDK 契约。字段定义以 `shared/types.ts` 为准，校验和返回状态以 `server/index.ts` 为准。

## 三种凭证

- **账号令牌**：注册审核通过后登录获得，用于个人信息、建房、加入房间等。
- **房间会话令牌**：建房、入房或恢复会话获得，用于 Socket.IO、录音消息和手牌记录。
- **管理员令牌**：管理员登录获得，用于 /api/admin 下受保护接口。

HTTP 使用 `Authorization: Bearer <token>`。Socket.IO 连接使用 `auth: { token: roomSession.token }`。三者不可混用。

## HTTP 路由

| 方法与路径 | 身份 | 用途 |
| --- | --- | --- |
| GET /api/health | 公开 | 健康检查 |
| GET /api/config | 公开 | 游戏全局配置 |
| GET /api/music、/api/backgrounds、/api/sound-clips | 公开 | 媒体列表 |
| POST /api/account/register | 公开 | 注册申请 |
| POST /api/account/login | 公开 | 已审核账号登录 |
| GET /api/account/me | 账号 | 当前账号和可恢复会话 |
| PATCH /api/account/profile | 账号 | 更新显示名称 |
| POST /api/account/avatar | 账号 | 原始图片请求体上传头像 |
| GET /api/rooms | 账号或管理员 | 房间目录 |
| POST /api/rooms | 账号 | 建房 |
| POST /api/rooms/join | 账号 | 加入指定房间 |
| POST /api/rooms/resume | 请求体房间令牌 | 恢复会话 |
| GET /api/rooms/history | 房间 | 获取当前房间记录 |
| GET /api/voice/ice | 账号 | STUN / TURN 配置 |
| POST /api/voice | 房间 | 上传录音消息 |
| POST /api/admin/login | 公开 | 管理员登录 |
| GET /api/admin/settings | 管理员 | 管理配置 |
| PUT /api/admin/settings | 管理员 | 更新规则 |
| GET /api/admin/accounts | 管理员 | 按状态、搜索、分页查询账号 |
| POST /api/admin/accounts/:id/review | 管理员 | 同意或拒绝申请 |
| POST /api/admin/accounts/:id/access | 管理员 | 禁用或恢复 |
| POST /api/admin/accounts/:id/password | 管理员 | 重置密码 |
| GET /api/admin/rooms | 管理员 | 房间监控 |
| DELETE /api/admin/rooms/:code | 管理员 | 关闭房间 |
| POST /api/admin/music、/api/admin/backgrounds | 管理员 | 上传媒体 |
| DELETE /api/admin/music/:id、/api/admin/backgrounds/:id | 管理员 | 删除媒体 |
| GET /api/admin/sound-clips | 管理员 | 包含停用音效的列表 |
| POST /api/admin/sound-clips | 管理员 | 上传 WAV 音效 |
| PATCH /api/admin/sound-clips/:id | 管理员 | 启停音效 |
| DELETE /api/admin/sound-clips/:id | 管理员 | 删除自定义音效 |
| PUT /api/admin/sound-clips/settings | 管理员 | 开关与限频设置 |

注册请求应发送 `X-Registration-Flow: approval`，请求体为 username、password、displayName；成功接收申请返回 202，不返回登录令牌。旧客户端未声明该流程时返回 403，以免其将申请成功误当成登录成功。

建房请求包含 name、maxPlayers、visibility，以及私人房所需的 password；加入房间使用 code 和可选 password。恢复房间使用 `{ token }`。

上传使用对应 Content-Type 的原始二进制，不是 multipart/form-data。录音还需要 X-Room-Code 与 X-Audio-Duration。音乐、背景与音效的文件名、时长、裁剪等元数据参见服务端对应路由和前端上传实现。

常见错误状态：400 参数/规则错误、401 未认证、403 待审核/拒绝/禁用、409 状态冲突、413 文件过大、429 触发限频。错误体通常包含 error，审核相关错误额外包含 code。

## Socket.IO

客户端发送：

| 事件 | 载荷 |
| --- | --- |
| room:ready | { ready: boolean } |
| game:action | { type: fold/check/call/raise/allin, amount?: number } |
| game:reveal | 无 |
| room:leave | 无 |
| room:kick、room:vote-kick | { targetId } |
| room:cast-kick-vote | { voteId, choice: yes/no } |
| chat:send | { kind: text/quick/emoji, content } |
| sound:send | { clipId } |
| voice:join、voice:leave | 无 |
| voice:signal | { targetSocketId, signal } |
| voice:audio | { samples, sampleRate: 16000, excludeSocketIds } |

服务端推送包括 room:state、game:legal、room:messages、chat:new、room:closed、game:action-performed、sound:cooldown、voice:peer-joined、voice:peer-left、voice:signal 和 voice:audio。sound:send 与部分语音事件使用确认回调；请以当前实现处理错误，不假设所有事件都有相同 ACK 格式。

客户端不能传入任意 playerId 冒充他人，服务端从房间令牌推导成员身份。
