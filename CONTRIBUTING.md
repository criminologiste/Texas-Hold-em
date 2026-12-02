# 贡献指南

感谢帮助改进德州夜局。提交前请先阅读 [开发指南](docs/development.md) 和 [架构说明](docs/architecture.md)。

## 工作流程

1. 说明要解决的问题、复现步骤或预期效果，功能变更尽量先开 Issue。
2. 创建分支，保持修改范围集中，避免无关格式化。
3. 协议变更同步更新 shared 类型与文档；规则和权限变更补充行为测试。
4. 提交 PR，说明修改原因、验证结果和已知限制。

~~~bash
npm ci
npm run typecheck
npm test
npm run build
npx playwright install chromium webkit
npm run test:e2e
npm run check:repo
~~~

不要提交 .env、运行数据、账号令牌、上传录音、证书、构建目录或测试报告。测试账号必须使用独立临时目录，不能连接真实服务器。

新增图片、音频、模型或复制代码时说明来源及许可证，保留原作者声明。项目自有代码贡献按 Apache-2.0 提交；第三方文件遵循各自许可，具体范围见 [第三方声明](THIRD_PARTY_NOTICES.md)。

Issue 中请附 Node/npm 版本、操作系统、浏览器、复现步骤和经过脱敏的日志。涉及安全漏洞请遵循 [安全说明](SECURITY.md)。
