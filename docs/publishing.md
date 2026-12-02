# 上传到 GitHub

目标仓库：[criminologiste/Texas-Hold-em](https://github.com/criminologiste/Texas-Hold-em)。

本地已经初始化 main 分支，origin 为：

~~~text
git@github.com:criminologiste/Texas-Hold-em.git
~~~

首次发布沿用远端已有的 Apache 许可证初始提交。后续更新也应保留远端历史，避免强制覆盖。

## SSH 认证

在本机 PowerShell 执行：

~~~powershell
ssh -T git@github.com
~~~

第一次连接时会询问是否信任主机，先对照 [GitHub 官方指纹](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints) 核实。成功会显示 Hi 加 GitHub 用户名；GitHub 不提供 shell，因此测试成功也可能返回退出码 1。

如果提示 Permission denied (publickey)，将本机 SSH **公钥**加入 GitHub → Settings → SSH and GPG keys → New SSH key。不要覆盖已有密钥，也不要将私钥、口令或访问令牌发送到聊天中。

~~~powershell
Get-Content "$env:USERPROFILE\.ssh\id_rsa.pub"
~~~

只复制 .pub 文件内容到 GitHub。如果已有密钥不适合此账号，可另外生成新密钥，指定新的文件名，避免覆盖其他服务器正在使用的密钥。

认证成功仍需对目标仓库有写入权限；“Repository not found”可能是地址、仓库未创建或访问权限问题。

## 首次推送

在项目目录执行：

~~~bash
npm run check:repo
git status --short
git add .
git commit -m "chore: prepare project for GitHub"
git push -u origin main
~~~

如果 Git 提示缺少作者身份，在此仓库设置自己的姓名和 GitHub 邮箱后重试提交。不要填写其他人的身份。

如果远端已经有 README 或其他提交，先 git fetch origin 并检查两边历史，不要直接使用 force push 覆盖。需要合并已有内容后再推送。

## 不使用 SSH 的选择

可以使用 GitHub Desktop 登录 GitHub 并添加此本地仓库；也可以将 origin 改成 HTTPS 地址，通过凭证管理器的浏览器登录完成认证：

~~~bash
git remote set-url origin https://github.com/criminologiste/Texas-Hold-em.git
git push -u origin main
~~~

本项目包含大量模型和音频，推荐 Git 推送。网页手动上传容易遗漏隐藏配置、目录或文件；不要直接把包含 data、.env 和本地归档的整个工作目录拖入网页。

推送后在 Actions 检查 CI，再按需要填写仓库 About、Topics 和启用私密漏洞报告。
