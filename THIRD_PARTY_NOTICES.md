# 第三方代码与素材声明

根目录 LICENSE 中的 Apache-2.0 适用于项目自有代码，不覆盖下列第三方内容。为保持项目完整性，目前保留全部已有运行库、模型、图片和音频，以及其原有来源文件。该记录不构成对第三方素材重新授权，也不声称完整应用可仅按 Apache-2.0 分发。

| 内容 | 路径 / 来源说明 | 当前已记录的许可或状态 |
| --- | --- | --- |
| live2d-widget 控制层 | src/vendor/live2d-widget/；[许可证](public/live2d/LICENSE.live2d-widget.txt) | GPL-3.0-or-later，保留原声明；组合分发义务待核实 |
| PixiJS / pixi-live2d-display | [Pixi 许可证](public/live2d/LICENSE.pixi.txt)、[渲染器许可证](public/live2d/LICENSE.pixi-live2d-display.txt) | MIT |
| Cubism 2 / Cubism Core | [Live2D 来源说明](public/live2d/README-LICENSE.md) | Live2D SDK / 专有运行库条款；不属于 Apache |
| Live2D 角色模型和预览 | [模型说明](public/live2d/README-LICENSE.md)、[新增模型来源](public/live2d/R21-SOURCES.md) | 来源仓库标注学习/非商用限制，原角色权利保留 |
| 场景照片 | [场景来源](src/assets/scenes/ATTRIBUTION.md) | 来源记录为 Pexels License |
| 荷官参考照片 | [参考图来源](src/assets/dealers/ATTRIBUTION.md) | 来源记录为 Pexels / Pixabay；当前未被导入 |
| 影视动作音频与音效 | [动作清单](src/assets/action-originals/manifest.json)、[音效来源](public/sound-clips/sources.json) | 保留来源与哈希，仓库内未见覆盖全部片段的再分发授权凭据 |
| 旧合成音色 | [生成记录](src/assets/action-voices/manifest.json) | 保留生成记录，当前动作音包未使用 |
| npm 依赖 | package-lock.json 及各包 LICENSE | 遵循对应包许可证；根目录许可证不替代依赖条款 |

## 后续核实项

- 确认保留 GPL 控制层时，组合应用的分发方式和对应义务。
- 核实模型、SDK、影视音频的再分发条件，必要时补充授权凭据或提供替代素材。
- 保留源文件和发布构建中的必要版权、许可及 NOTICE。

这些事项作为项目记录保留，本次整理未删除素材或改动牌局功能。来源网站可访问、文件可下载或仅临时托管，都不等于原权利方已授予新的许可。
