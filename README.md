# skill-usage-agent

Skill Usage V1 的本地采集器和宿主 Hook 适配器。

## 快速安装

Node.js 20+ 环境下，直接从 GitHub 安装：

```bash
npm install --global github:939740372/skill-usage-agent
usage-agent install --host claude-code
usage-agent login
usage-agent status
```

默认连接内网 Usage API：`http://10.133.5.15:18080`。如环境不同，可设置：

```bash
export USAGE_API_BASE_URL="http://10.133.5.15:18080"
```

也可以安装本地 tarball：

```bash
npm install --global ./intretech-skill-usage-agent-0.1.1.tgz
```

完整安装和 Hook 配置见 [`usage/README.md`](usage/README.md)。

## 包内容

- `usage/collector/`：Node.js 20+ 采集器、登录会话、系统安全凭据存储、outbox 和宿主适配器。
- `usage/docs/`：认证与宿主接入说明。
- `usage/examples/`：Claude Code Hook 配置示例。

采集器只记录已归一化的 Skill 事件，不保存密码、访问 Token、refresh token、Prompt 或项目文件内容。网络异常时保持 fail-open，事件进入本地 outbox，之后可以使用 `usage-agent flush` 重试。
