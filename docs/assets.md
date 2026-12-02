# 素材与资源

完整版本保留已有模型、图片和声音。这里区分构建所需资源与运行时上传数据，避免把真实玩家数据当成源码一起上传。

| 位置 | 内容 | 是否参与源码构建/发布 |
| --- | --- | --- |
| public/live2d/ | Cubism 运行库、模型、预览、原许可证 | 是 |
| src/vendor/live2d-widget/ | Cubism 2 控制代码 | 是 |
| src/assets/scenes/ | 场景照片，大厅和部分测试使用 | 是 |
| src/assets/dealers/ | 历史荷官参考图 | 保留，当前未被应用导入 |
| src/assets/felt-texture.png | 桌布纹理 | 是 |
| src/assets/action-originals/ | 当前影视动作音频及清单 | 是 |
| src/assets/action-voices/ | 旧合成音色资源 | 保留，当前动作 hook 不使用 |
| public/sound-clips/ | 预置音效、版本音频、处理报告 | 是，Vite 原样复制 |
| public/audio-profiles.json | 音效替换映射与音乐增益 | 是 |
| data/ | 玩家头像、上传音乐/背景/音效、录音和元数据 | 否，独立持久化 |

新安装保留内置模型与音频，但不会带上原服务器账号和管理员上传的素材库。首次运行后在管理页上传自己的背景、音乐和短音效；这是运行数据初始化，与代码完整性不同。

## 调整资源

当前荷官列表在 src/components/Live2DDealer.tsx；旧模型使用 Cubism 2，新模型使用 Pixi + Cubism 4。添加模型需要确认入口 JSON、纹理、物理及动作引用完整，并相应补充资源测试。

动作音包映射在 src/lib/action-voices.ts，音频由 useActionVoice.ts 通过 Vite glob 引入。更改映射后更新 manifest 的来源、哈希和时长，运行相关测试。

上传短音效由客户端裁剪和转码，服务端校验单声道、24 kHz、16-bit PCM WAV、0.3–20 秒以及文件大小。背景支持 JPG、PNG、WebP；上传入口有大小校验和限速。

## 来源说明

总索引见 [第三方声明](../THIRD_PARTY_NOTICES.md)。下载地址和哈希用于追溯来源，不代表已获得再许可。保留已有来源文件及上游版权说明，不用 Apache 许可证覆盖第三方权利。
