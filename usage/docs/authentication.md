# Usage 本地会话认证

## 登录链路

```text
usage-agent login
  → POST /api/v1/auth/login
  → Usage API 返回本地访问 Token 和 refresh token
  → 后续事件请求使用 Authorization: Bearer <sessionToken>
```

默认 API 地址为：

```text
http://10.133.5.15:18080
```

可通过 `USAGE_API_BASE_URL` 覆盖。登录请求必须经过受信任的网络或 HTTPS 反向代理。

## 会话接口

- `POST /api/v1/auth/login`：交互式用户名/密码登录。
- `POST /api/v1/auth/refresh`：轮换访问 Token 和 refresh token。
- `GET /api/v1/auth/me`：检查当前会话和用户信息。
- `POST /api/v1/auth/logout`：撤销当前会话。

访问 Token 默认有效期 30 天，refresh token 默认有效期 180 天。refresh token 每次使用都会轮换，旧 token 立即失效。采集器会自动 refresh；两个 token 都不会写入项目文件。

## 本地存储

采集器把会话凭据存入 macOS Keychain、Windows Credential Manager 或 Linux 可用的安全凭据存储。没有安全凭据存储时，登录失败，不降级写明文文件。

`status` 会调用 `/api/v1/auth/me` 检查会话；收到过期或撤销响应后，提示重新执行 `usage-agent login`。事件上报失败会进入 outbox，不阻塞宿主 Agent。
