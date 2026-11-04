# WebShell

> 基于 **Cloudflare Workers 原生全栈架构** 的网页版 FinalShell。单 Worker 覆盖：
* **SSH 交互式终端**（多标签切换、分屏、Xterm.js WebGL 硬件加速）
* **无 Agent 实时服务器监控**（CPU/内存/实时网速/磁盘/Top 进程表）
* **可视化 SFTP 文件管理**（文件树浏览、分片上传下载、Monaco 在线代码编辑）
* **快捷命令库**（分类管理、一键输入、多服务器批量广播）
* **零知识端到端加密云同步**（主密码 PBKDF2 派生 + AES-256-GCM 本地加解密，D1 数据库零明文凭据）
* **GitHub Actions 全自动部署**（代码 Push 即自动执行 D1 Schema 迁移与边缘节点发布）

---

## 快速开始

### 1. 本地依赖安装
```bash
pnpm install
```

### 2. 生成与应用 D1 数据库表结构
```bash
# 生成 SQL 迁移文件
pnpm drizzle:generate

# 本地 SQLite 测试环境迁移
pnpm d1:migrate:local
```

### 3. 本地启动开发

本地用 Wrangler 运行时，先建 `.dev.vars`（已在 .gitignore 里）放登录令牌的签名密钥：
```bash
echo "TOKEN_SECRET=$(openssl rand -hex 32)" > .dev.vars
```

```bash
# 启动 Vite 前端热更新服务器
pnpm dev

# 或使用 Wrangler 本地模拟 Cloudflare Workers & Durable Objects
pnpm preview
```

---

## GitHub Actions 自动化部署配置

本项目已内置 [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)。

在 GitHub 仓库中，进入 **Settings -> Secrets and variables -> Actions**，添加以下两个 Secret：
1. `CLOUDFLARE_API_TOKEN`：拥有 Workers 及 D1 编辑权限的 Cloudflare API Token。
2. `CLOUDFLARE_ACCOUNT_ID`：你的 Cloudflare 账户 ID。

**首次部署前**（以及从旧版本升级时）给 Worker 设置登录令牌的签名密钥，至少 32 个字符的随机值，只存在 Cloudflare 上，不进代码：
```bash
openssl rand -hex 32   # 复制输出
pnpm wrangler secret put TOKEN_SECRET
```
没有设置时部署流程会直接失败；更换这个密钥会让所有已登录的设备重新登录。

随后在 [wrangler.jsonc](wrangler.jsonc) 中将 `database_id` 填入你在 Cloudflare 控制台创建的 D1 数据库 UUID 即可。
每次向 `main` 分支执行 `git push`，GitHub Actions 就会自动完成：
`类型检查 -> 前后端全量编译 -> 远程 D1 表结构迁移 -> 全球边缘节点一键发布`。

## 安全说明

* **主机指纹校验**：每次 SSH 连接都会校验服务器对密钥交换的签名，并与保存的主机指纹（`SHA256:...`，与 `ssh-keygen -lf` 输出一致）比对。首次连接或指纹变化时，连接在发送密码**之前**中止，由你在浏览器里核对并确认；指纹变化通常意味着服务器被冒充，只有重装系统或换机后才是正常的。
* **登录令牌**：用 Worker 密钥 `TOKEN_SECRET` 签名，代码里没有任何固定密钥。
