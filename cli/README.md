# `occ` CLI

`occ` 无需打开应用即可读写本地工程库（`--data-dir` 可指定库路径）。

## MCP 客户端接入：`occ mcp`

MCP 客户端只支持 stdio 启动命令时，用 `occ mcp` 作为桥接：

```json
{
  "mcpServers": {
    "openchatcut": {
      "command": "occ",
      "args": ["mcp"]
    }
  }
}
```

`occ mcp` 通过 stdio 收发 JSON-RPC，把请求转发到本机 HTTP MCP 端点
`http://127.0.0.1:5199/api/external-mcp/mcp`（并自动带上当前 profile 的 MCP token）。

- 端点已启动时：直接桥接。
- 端点不可达时：自动尝试启动 OpenChatCut——已安装的桌面端（macOS/Windows/Linux）、
  源码目录中已构建的开发态 electron，或 Vite dev server；等待就绪后继续。
- stdout 只输出协议 JSON，日志与错误全部走 stderr；stdin 关闭时释放远端 MCP 会话。

常用参数与环境变量：

| 选项 | 环境变量 | 说明 |
| --- | --- | --- |
| `--url <url>` | `OPENCHATCUT_MCP_URL` | 指定 MCP 端点；只写 origin 会自动补 `/api/external-mcp/mcp` |
| `--launch <command>` | `OPENCHATCUT_MCP_LAUNCH` | 自定义启动命令（shell 字符串），优先级高于自动探测 |
| `--timeout <ms>` | `OPENCHATCUT_MCP_LAUNCH_TIMEOUT` | 等待端点就绪的超时，默认 60000ms |
| `--no-launch` | `OPENCHATCUT_MCP_NO_LAUNCH=1` | 禁止自动拉起；不可达时直接报错 |
| `--token <token>` | `OPENCHATCUT_MCP_TOKEN` | 覆盖 MCP bearer token |

注意：`occ mcp` 的 token 解析与 `occ` 其他命令一致（当前 profile 的
`~/.openchatcut/mcp-token`，或 `OPENCHATCUT_MCP_TOKEN`）。如果启动的应用使用另一个
HOME / dev profile，请让两边使用相同的环境，或直接用 `--url` + `--token` 指向已运行实例。
