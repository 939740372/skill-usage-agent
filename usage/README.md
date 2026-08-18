# usage-agent 安装指南

本文档面向负责安装的 Agent。目标是在不覆盖用户已有配置的前提下，安装本地 `usage-agent`、完成登录、接入当前 Claude Code，并验证一次 Skill 事件上报。

## 1. 安装

要求 Node.js 20 或更高版本：

```bash
npm install --global github:939740372/skill-usage-agent
command -v usage-agent
usage-agent install --host claude-code
```

默认 API 地址为：

```text
http://10.133.5.15:18080
```

需要切换地址时设置环境变量：

```bash
export USAGE_API_BASE_URL="http://10.133.5.15:18080"
```

## 2. 登录和状态

```bash
usage-agent login
usage-agent status
```

`login` 会在终端交互式读取用户名和隐藏密码，不接受命令行密码参数。密码只用于当前登录请求，不写入文件、日志或 outbox。

登录成功后，访问 Token 和 refresh token 只保存到操作系统安全凭据存储。访问 Token 默认有效期 30 天，refresh token 默认有效期 180 天；采集器会在临近过期时自动 refresh。refresh token 失效后重新执行 `usage-agent login`。

退出登录并清理本机凭据：

```bash
usage-agent logout
```

## 3. Claude Code 接入

`usage-agent install --host claude-code` 只创建本地 adapter manifest，不覆盖已有宿主配置。将下面的 Hook 增量合并到项目的 `.claude/settings.local.json`，把 `<USAGE_AGENT_BIN>` 替换为 `command -v usage-agent` 的绝对路径：

```json
{
  "env": {
    "USAGE_API_BASE_URL": "http://10.133.5.15:18080"
  },
  "hooks": {
    "PreToolUse": [{
      "matcher": "Skill",
      "hooks": [{
        "type": "command",
        "command": "<USAGE_AGENT_BIN> record --host claude-code --stdin",
        "timeout": 3
      }]
    }],
    "PostToolUse": [{
      "matcher": "Skill",
      "hooks": [{
        "type": "command",
        "command": "<USAGE_AGENT_BIN> record --host claude-code --stdin",
        "timeout": 3
      }]
    }],
    "PostToolUseFailure": [{
      "matcher": "Skill",
      "hooks": [{
        "type": "command",
        "command": "<USAGE_AGENT_BIN> record --host claude-code --stdin",
        "timeout": 3
      }]
    }],
    "UserPromptExpansion": [{
      "matcher": "",
      "hooks": [{
        "type": "command",
        "command": "<USAGE_AGENT_BIN> record --host claude-code --stdin",
        "timeout": 3
      }]
    }]
  }
}
```

已有 `env`、`hooks` 和其他配置必须保留，只增量合并上述条目。采集器只接受已识别的 Skill 事件，不记录 Prompt、参数或项目路径。

## 4. 验证和重试

实际调用一次 Skill 后执行：

```bash
usage-agent flush
usage-agent status
```

上报失败不会阻塞宿主 Agent，事件会写入 `~/.skill-usage/outbox`。网络恢复后再次执行 `flush`；普通用户只能看到自己的统计数据，权限由服务端会话决定。

## 安全约定

- 不输出或提交密码、访问 Token、refresh token、Client Secret 或 SSH 私钥。
- Token 只使用系统安全凭据存储，不降级写入明文配置。
- 不读取或复用宿主自身的登录凭据。
- 生产环境应通过 HTTPS 访问 Usage API。
