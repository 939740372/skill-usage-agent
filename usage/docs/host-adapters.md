# 宿主适配器

所有宿主适配器最终调用：

```bash
usage-agent record --host <host> --stdin
```

事件从 stdin 读取。采集器只保留 Skill 名称、版本、宿主、调用 ID、会话 ID、结果和白名单元数据，不采集 Prompt、代码、文件内容或宿主内部 Token。

## Claude Code

```bash
usage-agent install --host claude-code
```

该命令只创建 `~/.skill-usage/adapters/claude-code.json`，不会自动覆盖宿主配置。将 `record` 命令增量加入 `PreToolUse`、`PostToolUse`、`PostToolUseFailure` 和 `UserPromptExpansion` Hook，完整示例见 `usage/examples/claude-code-settings.local.json`。

## 其他宿主

| 宿主 | 接入方式 | 状态 |
| --- | --- | --- |
| Claude Code | Skill 工具生命周期 Hook + 直接 Slash 的 `UserPromptExpansion` Hook | 已完成运行级验证 |
| Codex | 宿主 Hook → `usage-agent record --host codex --stdin` | 按实际版本探针 |
| Cursor | 宿主 Hook/Plugin → `usage-agent record --host cursor --stdin` | 按实际版本探针 |
| OpenCode | Plugin 的 Skill 工具事件 → `usage-agent record --host opencode --stdin` | 按实际版本探针 |
| WorkBuddy | Claude Code 兼容 Hook | 按实际版本探针 |
| TRAE | 仅在存在稳定 Skill Hook/Plugin 时接入 | 默认不承诺可靠统计 |

没有稳定 Skill 专属事件时，不能用模型自报补齐统计。所有 Hook 都必须保持 fail-open。
