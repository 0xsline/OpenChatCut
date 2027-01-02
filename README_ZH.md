<p align="center">
  <img src="public/openchatcut-icon.png" width="96" alt="OpenChatCut" />
</p>

<h1 align="center">OpenChatCut</h1>

<p align="center">
  <strong>简体中文</strong> · <a href="README.md">English</a>
</p>

<p align="center">
  <strong>开源 ChatCut 替代 · Agent-native · local-first AI 视频编辑器</strong>
</p>

<p align="center">
  让 Codex、Claude Code 和内置 Agent 直接读取、剪辑并导出可继续编辑的真实视频工程。
  官网：<a href="https://openchatcut.com">openchatcut.com</a>
</p>

<p align="center">
  <a href="https://openchatcut.com/zh/pro">
    <img src="https://img.shields.io/badge/OpenChatCut_Pro-Download_for_Desktop-FF5A1F?style=for-the-badge&logo=windows&logoColor=white" alt="下载 OpenChatCut Pro 桌面版" height="40" />
  </a>
</p>

<p align="center">
  <sub>桌面版一键安装 · 本地模型 · 硬件加速导出 · 7 天免费试用</sub>
</p>

<p align="center">
  <a href="#openchatcut-是什么">产品介绍</a> ·
  <a href="#产品导览">产品导览</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#在-codex--claude-code-中使用">Agent / MCP</a> ·
  <a href="#社区">社区</a> ·
  <a href="#赞助商">赞助商</a> ·
  <a href="#更新日志">更新日志</a> ·
  <a href="#star-趋势">Star 趋势</a> ·
  <a href="#贡献">参与贡献</a>
</p>

<p align="center">
  <a href="https://github.com/0xsline/OpenChatCut"><img alt="GitHub Repository" src="https://img.shields.io/badge/GitHub-Repository-181717?style=flat&logo=github" /></a>
  <a href="https://discord.gg/bSGUAeWYkh"><img alt="Discord 社区" src="https://img.shields.io/badge/Discord-Join_Community-5865F2?style=flat&logo=discord&logoColor=white" /></a>
  <img alt="Status" src="https://img.shields.io/badge/status-active_development-FF8A3D?style=flat" />
  <img alt="Local First" src="https://img.shields.io/badge/data-local_first-111827?style=flat" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-6-3178C6?style=flat&logo=typescript&logoColor=white" />
  <img alt="React" src="https://img.shields.io/badge/React-19-149ECA?style=flat&logo=react&logoColor=white" />
  <img alt="Remotion" src="https://img.shields.io/badge/Remotion-4-0B84F3?style=flat" />
  <img alt="Electron" src="https://img.shields.io/badge/Electron-43-47848F?style=flat&logo=electron&logoColor=white" />
  <img alt="MCP" src="https://img.shields.io/badge/MCP-Agent_native-7C3AED?style=flat" />
  <a href="https://atomgit.com/Oxsline/openchatcut"><img alt="AtomGit G-Star" src="https://img.shields.io/badge/AtomGit-G--Star-DA203E?logo=gitcode&logoColor=white" /></a>
</p>

<p align="center">
  <a href="https://linux.do" alt="LINUX DO"><img src="https://shorturl.at/ggSqS" /></a>
</p>

<p align="center">
  <a href="https://www.producthunt.com/products/openchatcut?embed=true&amp;utm_source=badge-featured&amp;utm_medium=badge&amp;utm_campaign=badge-openchatcut" target="_blank" rel="noopener noreferrer"><img alt="OpenChatCut - 带真实时间线的开源 AI Agent 视频编辑器 | Product Hunt" width="250" height="54" src="https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1201995&amp;theme=light&amp;t=1784645557617" /></a>
</p>

<p align="center">
  <img src="assets/readme-pic/01-editor-overview.png" alt="OpenChatCut 编辑器总览：Agent 工作台、素材池、预览窗口与多轨时间线" />
</p>

<p align="center">
  <sub>从一句话到真实时间线：Agent、素材、预览、动态图形、转场、特效与多轨音频在同一个工程中协作。</sub>
</p>

> [!TIP]
> **OpenChatCut Pro 桌面版，装好就能剪。** 本地模型、原生拖放、硬件加速导出，7 天免费试用；开源版继续免费、数据留在本地。[下载 OpenChatCut Pro →](https://openchatcut.com/zh/pro)

---
## 赞助商

<!-- Sponsor slot 2 -->
<p align="center">
  <a href="https://hiapi.ai/invite/openchatcut?utm_source=github&utm_medium=sponsor&utm_campaign=openchatcut&utm_content=readme_zh">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="assets/readme-pic/hiapi-logo-dark.svg" />
      <source media="(prefers-color-scheme: light)" srcset="assets/readme-pic/hiapi-logo-light.svg" />
      <img src="assets/readme-pic/hiapi-logo-light.svg" width="240" alt="HiAPI" />
    </picture>
  </a>
</p>

**HiAPI — 用一个 API Key 和托管 MCP 调用 150+ 视频、图像、音频与语言模型**

通过一个 API Key 或 **15 个托管 MCP 工具**（`https://mcp.hiapi.sh/mcp`），为 OpenChatCut 多轨时间线、Agent Skills 和 Remotion 项目生成素材。HiAPI 按量计费，无需订阅。任务失败时自动退还预扣积分，生成的素材自带永久 CDN 直链。

- **视频生成** — 以 480p 为例，Seedance 2.0-mini 不使用参考视频时为 &#36;0.0177/秒，Kling 4.5 Preview 为 &#36;0.0631/秒，HappyWan 为 &#36;0.031/秒。另支持 Seedance 2.6、Veo 3.1 和 MiniMax H3。
- **图像生成** — 以 1K 为例，Seedream 5.5 低至 &#36;0.0156/张，Nano Banana 3 低至 &#36;0.0286/张。另支持 GPT Image 2.6。
- **脚本与音频** — 用 Claude、GPT、Gemini 或 DeepSeek 写脚本，用 ElevenLabs 配音，用 MiniMax Music 配乐。

🎁 新用户注册即送 **200 积分**。通过 OpenChatCut 专属链接注册，首充除常规加赠（最高 12%）外，**额外再送 5%**。

[立即体验 HiAPI 模型与 MCP →](https://hiapi.ai/invite/openchatcut?utm_source=github&utm_medium=sponsor&utm_campaign=openchatcut&utm_content=readme_zh)

<br />

如果 OpenChatCut 对你有帮助，欢迎通过 Ko-fi 或爱发电支持项目持续开发。

<p align="center">
  <a href="https://ko-fi.com/Y5N2241IP5">
    <img alt="通过 Ko-fi 支持项目" src="https://img.shields.io/badge/Support_me_on-Ko--fi-72a4f2?logo=kofi&amp;logoColor=white" />
  </a>
  <a href="https://www.ifdian.net/a/sline?utm_source=copylink&amp;utm_medium=link">
    <img alt="通过爱发电支持 OpenChatCut" src="https://img.shields.io/badge/%E6%94%AF%E6%8C%81%E9%A1%B9%E7%9B%AE-%E7%88%B1%E5%8F%91%E7%94%B5-946CE6" />
  </a>
</p>

---

## OpenChatCut 是什么

OpenChatCut 是 **开源 ChatCut 替代方案**：把 **对话式 Agent** 和 **专业时间线编辑** 放在同一工作区的 AI 视频编辑器。独立开源（AGPL），与商业版 ChatCut 无隶属关系。

**OpenChatCut = 本地视频工程 + 多轨时间线 + AI Agent + MCP + 可交付导出。**

它不是只生成一段不可修改的视频。每次编辑都会落到真实工程中的轨道、片段、转场、字幕、特效和素材上；你可以继续手动调整，也可以撤销、重做、保存版本或交给另一个 Agent 接着完成。

它适合希望让 AI 真正参与剪辑流程、同时保留专业编辑控制权的创作者和开发者，而不是每次都从一个空白聊天框或不可修改的生成结果重新开始。

- 官网：[https://openchatcut.com](https://openchatcut.com)
- 开源 ChatCut 替代说明：[https://openchatcut.com/zh/blog/open-source-chatcut-alternative](https://openchatcut.com/zh/blog/open-source-chatcut-alternative)
- ChatCut 与 OpenChatCut 对比：[https://openchatcut.com/zh/blog/chatcut-vs-openchatcut](https://openchatcut.com/zh/blog/chatcut-vs-openchatcut)

- 🤖 **Agent-native**：内置 Agent 与外部 MCP Agent 共用同一套编辑工具。
- 🎞️ **真实时间线**：多视频轨、多音频轨、转场、特效、LUT、缩放和关键帧。
- 📝 **文字稿驱动**：词级转写、删词剪辑、停顿处理、说话人和字幕联动。
- ✨ **生成与素材**：图片、视频、语音、音乐、音效及在线素材检索。
- 🧩 **MG 与 WebGL**：动态图形模板、自定义 shader、视觉特效和转场。
- 👁️ **视觉几何**：浏览器内人像分割与人脸安全区——字幕自动避开说话人、竖屏转换跟随主体、叠加图形自动放入空区。
- 📦 **可交付导出**：MP4、音频、字幕、FCPXML 和工程数据。
- 🖥️ **Local-first**：工程和素材优先保存在本机，密钥只进入服务端。

## 社区

加入 OpenChatCut 社区，交流使用心得、功能建议与开发进展：

- [加入 Discord](https://discord.gg/bSGUAeWYkh)
- 使用微信扫描下方二维码加入微信群。

<p align="center">
  <br />
  <img src="assets/readme-pic/wechat-community.jpg" width="220" alt="OpenChatCut 微信社区二维码" />
</p>

---

## 产品导览

下面均为 OpenChatCut 中的真实工程与编辑状态，而不是静态界面稿。

<table>
  <tr>
    <td width="50%" valign="top" align="center">
      <img src="assets/readme-pic/02-project-dashboard.png" alt="OpenChatCut 本地工程管理界面" /><br />
      <sub><b>本地工程管理</b> — 创建、导入、复制、导出并继续编辑多个真实工程。</sub>
    </td>
    <td width="50%" valign="top" align="center">
      <img src="assets/readme-pic/03-agent-transitions.png" alt="Agent 生成音乐并编辑海风日记工程的转场和多轨时间线" /><br />
      <sub><b>Agent 驱动的完整剪辑</b> — 生成音乐、调用工具并把转场、字幕与多轨素材写入时间线。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top" align="center">
      <img src="assets/readme-pic/04-motion-graphics.png" alt="Agent 工具执行记录与 Motion Graphics 资源库" /><br />
      <sub><b>Motion Graphics 与 Agent</b> — 浏览动态图形模板，也可以让 Agent 生成并组合可继续编辑的 MG 片段。</sub>
    </td>
    <td width="50%" valign="top" align="center">
      <img src="assets/readme-pic/05-effects.png" alt="OpenChatCut WebGL 视觉特效资源库" /><br />
      <sub><b>WebGL 视觉特效</b> — 像素化、双色调、鱼眼、万花筒、柔化与漏光等效果可直接应用到片段。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top" align="center">
      <img src="assets/readme-pic/06-zoom.png" alt="OpenChatCut 镜头运动与缩放效果资源库" /><br />
      <sub><b>镜头运动与缩放</b> — 推拉、慢推、快速缩放和缓动镜头效果与时间线协同工作。</sub>
    </td>
    <td width="50%" valign="top" align="center">
      <img src="assets/readme-pic/07-lut.png" alt="OpenChatCut 使用东京塔风景预览不同 LUT 色彩风格" /><br />
      <sub><b>LUT 与色彩风格</b> — 使用统一参考画面实时比较相机转换与胶片风格。</sub>
    </td>
  </tr>
</table>

---

## 为什么是 OpenChatCut

传统编辑器擅长精细操作，一次性 AI 生成器擅长快速出片。OpenChatCut 把两者连成同一个可持续编辑的工程：

| 能力 | 传统时间线编辑器 | 一次性 AI 视频生成 | **OpenChatCut** |
|---|:---:|:---:|:---:|
| 精确到轨道和片段 | ✅ | ❌ | **✅** |
| 自然语言修改工程 | ❌ | ✅ | **✅** |
| 修改可检查、可撤销 | ✅ | 通常不可 | **✅** |
| 文字稿与画面联动 | 部分支持 | ❌ | **✅** |
| Codex / Claude Code 直接操作 | ❌ | ❌ | **✅ MCP** |
| 内置 Agent 与外部 Agent 协作 | ❌ | ❌ | **✅ 同一工具面** |
| 本地工程与 BYOK | 视产品而定 | 通常云端 | **✅** |

核心编辑循环：

```text
描述目标 → Agent 读取工程 → 生成可验证编辑 → 写入时间线
         → 预览 / 调整 / 撤销 → 字幕与混音 → 导出
```

---

## 核心能力

[协作剪辑、工程迁移与素材工具操作指南](STUDIO-TOOLS.md#中文操作速查)

| 领域 | 已实现能力 |
|---|---|
| 时间线 | 多轨、移动、裁剪、切分、波纹编辑、吸附、关键帧、标记、撤销与重做 |
| 视觉 | WebGL 特效、LUT、色度键、缩放、转场、自定义 shader |
| 音频 | 多音轨、音效、背景音乐、旁白录制、响度、自动闪避、人声隔离 |
| 文字稿 | 转写任务、词级编辑、停顿压缩、查找、说话人和片段视图 |
| 字幕 | 自动字幕、命名样式、翻译、时间线 overlay、SRT 导出 |
| MG | 内置动态图形模板、安全沙箱、自定义模板与视频化 |
| AI 生成 | 图片、视频、语音、音乐和音效任务，支持进度追踪 |
| 素材 | 上传、文件夹、在线图片/视频/音频检索、Firecrawl 视觉素材兜底 |
| 导出 | MP4、音频、字幕、FCPXML、工程导入导出、导出历史、硬件感知的 H.264 加速和资源感知的导出排队 |
| 发布 | Agent 通过 Upload-Post 把成片发布到 TikTok、Instagram、YouTube、LinkedIn、Facebook、X、Threads、Pinterest、Bluesky，先预览、确认后才上传 |
| Agent | 内置对话 Agent、技能系统、提案式编辑、外部 Streamable HTTP MCP |

---

## 社区资源库

[OpenChatCut 社区资源库](https://openchatcut.com/zh/resources)用于发现、安装和分享可复用的 MG 动画、音效、转场、特效、缩放和 LUT。

<p align="center">
  <a href="https://openchatcut.com/zh/resources">
    <img src="assets/readme-pic/08-community-resources.png" alt="OpenChatCut 社区资源库" />
  </a>
</p>

### 发现与安装

- 悬停视觉卡片查看完整变化，下载前可直接试听音频资源。
- 复制资源的安装 URL 到 OpenChatCut 扩展中心，或下载原始资源包。
- 在编辑器内浏览官网目录，并在本机管理已安装扩展。

### 贡献资源

1. 打开[贡献资源](https://openchatcut.com/zh/resources/submit)，选择资源分类。
2. 上传资源与该分类要求的预览输入，网站会渲染用于公开展示的预览。
3. 填写作者和许可证信息，提交审核；审核通过后公开上架。

可安装的视觉资源沿用编辑器的 `openchatcut-plugin@1` 格式与运行时校验。OpenChatCut 官方资源使用 MIT 许可证；社区投稿者在提交时选择许可证，发布卡片会显示作者与许可信息。

---

## 典型使用场景

- **口播与访谈精剪**：转写音视频，按文字删除口误、停顿和冗余内容，再自动生成字幕。
- **多素材快速成片**：导入视频、图片和音频，让 Agent 完成粗剪、转场、配乐和节奏调整。
- **短视频与社交内容**：重构画幅，生成标题、字幕、旁白、音乐和视觉包装。
- **Motion Graphics**：使用内置模板或让 Agent 生成可继续编辑的动态图形片段。
- **开发者自动化**：通过 MCP 让 Codex、Claude Code 或其他兼容客户端读取并修改真实工程。

## 使用流程

1. 创建工程并导入本地素材。
2. 在时间线上手动剪辑，或直接描述想要的结果。
3. Agent 读取工程上下文并调用编辑工具。
4. 检查提案、预览画面，再应用、调整或撤销。
5. 完成字幕、音频、特效和色彩处理。
6. 导出视频、音频、字幕、FCPXML 或完整工程。

---

## 快速开始

### 桌面安装包

从 [GitHub Releases](https://github.com/0xsline/OpenChatCut/releases/latest) 下载最新的 macOS、Windows 与 Linux 构建。目前提供 Apple Silicon、Intel Mac 的 DMG、Windows x64 安装包，以及 Linux x64 AppImage。

这些仍是早期构建。macOS 安装包尚未签名和公证，首次启动时可能需要在系统设置中手动允许。

### 从源码运行

需要 Node.js 24.x 和 npm。`package.json` 会约束支持的 Node.js 范围，`.nvmrc` 可供 Node 版本管理器直接选择对应主版本。

在 Linux x64 上，`npm install` 还会从 NuGet 下载 ONNX Runtime 可选的 CUDA 组件（数百 MB）。只需 CPU 推理时，可改用 `ONNXRUNTIME_NODE_INSTALL=skip npm install`。

```bash
git clone https://github.com/0xsline/OpenChatCut.git
cd OpenChatCut
npm install
cp .env.example .env.local
npm run dev
```

打开：

```text
http://localhost:5199
```

编辑器需要浏览器的[安全上下文](https://developer.mozilla.org/zh-CN/docs/Web/Security/Defenses/Secure_Contexts)：请在运行 OpenChatCut 的电脑上通过 `http://localhost` 或 `http://127.0.0.1` 访问，或通过 HTTPS 提供服务。从其他设备以普通 HTTP 访问（局域网 IP 或反向代理）时，浏览器会禁用 Web Crypto、WebCodecs 和剪贴板，工程列表仍可打开，但编辑器会显示这一要求而不会进入。

`.env.local` 中只需填写你实际使用的模型或素材服务。没有配置的第三方能力会明确提示缺少对应 Key，不影响本地时间线编辑、内置素材和已配置的其他能力。

开发启动默认按 Git checkout/worktree 隔离。`npm run dev` 与 `npm run desktop:dev`
会把当前工作区的工程、导入素材、生成任务、凭据、设置和本机授权状态写入
`~/.openchatcut/dev-profiles/` 下的独立配置；只有明确需要旧版共享开发存储时，
才使用 `npm run dev:shared`。

### 使用 Docker 运行

需要 Docker 与 Compose v2.24 或更新版本（macOS/Windows 使用 Docker Desktop，Linux 使用 Docker Engine）。镜像基于 Node.js 24 构建源码，运行与 `npm run dev` 相同的 Web 编辑器。

```bash
git clone https://github.com/0xsline/OpenChatCut.git
cd OpenChatCut
docker compose up -d --build
```

然后在同一台机器上打开 `http://localhost:5199`。首次构建需要下载依赖和运行时资源（MediaPipe 模型、whisper.cpp、Remotion 无头 Chromium），会花几分钟；之后的构建会复用缓存层。

常用命令：

```bash
docker compose logs -f          # 查看服务日志
docker compose down             # 停止；数据保留在卷中
docker compose up -d --build    # `git pull` 后重新构建并启动
```

**API Key 与设置。** 在编辑器的 **设置** 中填写 Key，它们会保存在数据卷中，重启或重新构建后依然有效。也可以 `cp .env.example .env.local` 后填写需要的 Key；该文件存在时 Compose 会把它传给容器（在设置中保存的值优先）。不要在其中设置 `MEDIA_DIR`、`OPENCHATCUT_DATA_DIR` 等宿主机路径：容器内并不存在这些路径。

**数据。** 项目、版本、导入的素材、生成任务、已保存的设置、MCP token 和自定义技能都保存在 `openchatcut-data` 卷中，挂载于 `/home/node/.openchatcut`。`docker compose down` 会保留它，`docker compose down -v` 会删除它。备份方式：

```bash
docker run --rm -v openchatcut_openchatcut-data:/data -v "$PWD":/backup busybox tar czf /backup/openchatcut-data.tgz -C /data .
```

**端口与网络访问。** 容器只在 `127.0.0.1:5199` 上发布编辑器。编辑器接口把到达的请求当作本机请求信任，并且编辑器需要浏览器[安全上下文](https://developer.mozilla.org/zh-CN/docs/Web/Security/Defenses/Secure_Contexts)，因此请在运行 Docker 的机器上打开。需要其他宿主机端口时，用 `OPENCHATCUT_HOST_PORT=8080 docker compose up -d` 启动并打开 `http://localhost:8080`。不要把端口映射改为 `0.0.0.0` 或局域网地址。

**Agent 本地素材导入。** 浏览器版编辑器中，Agent 的本地路径工具需要白名单。要让 Agent 访问宿主机目录，在 [`docker-compose.yml`](docker-compose.yml) 中取消 `./media-import:/import:ro` 卷和 `AGENT_IMPORT_ROOTS: /import` 的注释，然后执行 `docker compose up -d`。通过编辑器上传素材不需要这一步。

**外部 Agent（通过 MCP 使用 Claude Code / Codex）。** MCP 端点同样是 `http://localhost:5199/api/external-mcp/mcp`。需要固定 token 时，在 `docker-compose.yml` 或 `.env.local` 中设置 `OPENCHATCUT_MCP_TOKEN`；否则自动生成的 token 会保存在数据卷中。依赖本机 CLI 的内置 Agent 后端（OpenAI · Codex、Claude Code、GitHub Copilot）未安装在镜像中；容器内请使用 API Key 方式的模型服务商，或改用桌面版 / 源码运行来使用这些后端。

**说明。**

- 容器使用 CPU 渲染和编码（没有 VideoToolbox/NVENC）；如果导出与其他任务争抢资源，可调整 `OPENCHATCUT_RENDER_CONCURRENCY`。
- 中国大陆可使用 npm 镜像构建：`docker compose build --build-arg NPM_REGISTRY=https://registry.npmmirror.com/`。

### 内置 Agent 登录方式

- **API Key**：打开**设置 → Agent 模型**，选择厂商并保存 API Key 与模型；密钥始终留在服务端。
- **Infron**：选择 **Infron**，保存[推理密钥](https://infron.ai/dashboard/apiKeys)，模型 ID 需保留供应商前缀（如 `openai/gpt-4o-mini`）。由于模型列表是公开的，默认配置会单独[验证密钥](https://infron.ai/docs/billing-apis)。调用模型可能产生费用。
- **ChatGPT 订阅**：先安装官方 Codex CLI 0.146.0 或更高版本，再进入**设置 → Agent 模型 → OpenAI · Codex**。可使用浏览器或设备代码登录、读取账号可用模型，并按模型选择推理强度（或保留模型默认值），再在聊天区的模型选择器中切换到 Codex。OpenChatCut 使用独立的 Codex 配置目录；凭据存储、令牌续期与退出均由官方 CLI 负责，OAuth 令牌不会暴露给浏览器。
- **Claude 订阅**：OpenChatCut 不接收 Claude OAuth 凭据；请通过下文的本机 MCP 连接使用 Claude Code。内置 Agent 仍可通过 Anthropic API Key 使用 Claude。

**模型目录**　打开厂商设置页或聊天选模器时，应用会从已配置的 API 接口读取模型。窗口重新获得焦点或列表持续显示满一分钟时会刷新，也可以点击「刷新目录」。修改地址或密钥后，点击「测试并读取模型」可在保存前试用。读取失败时优先保留上次成功的结果，没有可用记录时显示 Pi AI 和项目内置的候选模型。可手填模型 ID，聊天中切换模型会保留厂商设置里的默认值。

内置 Agent 的模型循环始终在本机服务端运行。聊天、草稿和提案可跨页面刷新和本地服务重启保留。时间线修改仍通过活动编辑器中经过校验且可撤销的命令完成。

API 或 Codex 任务异常停止后，可以直接发送下一条消息，继续**同一个 run**。新一次执行保留原任务、草稿、结构化模型历史和已确认的工具结果，再加入你的补充要求，例如“继续，字幕改成英文”。暂停的任务在刷新页面或服务重启后仍等待你的消息，不会自动重复失败的执行。每次执行分别记录错误和继续指令的身份，响应丢失后重发同一指令不会重复启动。

已确认的操作保留在任务历史中。工具是否生效仍无法确认时，先核对结果，再允许继续。聊天中可选择“重新核对”或“结束任务”；要开始另一项任务，先结束当前未完成任务。任务正常完成或被明确结束后关闭，后续消息创建新 run。服务重启时仍在执行中的任务，也可以从持久化断点恢复。

接续需要保留服务端数据及浏览器中的本地任务记录。恢复和执行记录保存在 profile 下的 `run-recovery-v1.sqlite3`，不包含在工程导出中。任务完成或结束后清除重放输入，删除工程或清空聊天会话时清理对应恢复记录。此前已经清除断点的旧任务无法恢复。

### 自动分工审阅时间线

在 Agent 模式直接说「帮我检查标题错字、字号和配乐音量，修改前让我逐项勾选」。主 Agent 会判断是否需要分工。只写文案或单项任务由主 Agent 直接处理。只要点评时，建议在聊天中回复。需要确认修改时，方案会自动弹出，默认不勾选，应用后可一次撤销。

也可以直接问「店招写了什么，开场说了什么？」同一批片段的音画问题优先合并为一次只读分析。明确要求不同助手独立复核时拆成两路。听原声需要模型和运行环境支持音频。[查看取样和复用范围](STUDIO-TOOLS.md#中文操作速查)。待确认的清单只在当前编辑器里保留。工程或选区变化后，请重新发起审阅。

### 可选的决策模型

打开 **设置 → 决策模型 → 决策服务**，在「当前决策服务」中指定一家，填写凭据并选择模型，再按需启用下面的功能。六项开关默认关闭，切换服务时共用。未配置时仍可正常剪辑。各家分别保存凭据和模型，调用失败不会自动换到另一家。「检查配置」只检查本地设置。服务可能按用量计费，仅发送相关文字，不上传音视频。

也可以在 `.env.local` 中填写 `DECISION_PROVIDER`，把需要的开关设为 `1` 后重启。服务留空兼容原有 Jev 设置，填 `off` 可停用所有决策请求。

| 服务 | DECISION_PROVIDER | 凭据 |
| --- | --- | --- |
| TypeSafe Jev | `typesafe` | `TYPESAFE_API_KEY` |
| Liquid AI | `liquid` | `LIQUID_DECISION_API_KEY` |
| Cloudflare Workers AI | `cloudflare` | `CLOUDFLARE_DECISION_ACCOUNT_ID` 和 `CLOUDFLARE_DECISION_TOKEN` |
| OpenRouter | `openrouter` | `OPENROUTER_DECISION_API_KEY` |

各服务的模型变量见 [.env.example](.env.example)。应用内置的 [OpenRouter 目录](https://openrouter.ai/api/v1/models?output_modalities=decisions) 仅收录支持决策接口的条目。免费档和别名可能调整，实际可用性以账号权限为准。

- **智能高光筛选**（`JEV_HIGHLIGHTS`）在 `find_highlights` 中发送候选文字稿、主题和筛选要求。先转写，再试试“从这期播客里挑三段关于定价的内容”。最多抽取 240 个候选，结果包含候选总数和实际评估数。主题不匹配、置信度不足或服务异常时不会强行生成短片。
- **口播精剪建议**（`JEV_CLEANUP`）在文字稿面板选一个片段，点「口播精剪」发送该片段的可见文字稿。超过 240 段请先拆分。逐条勾选要剪掉的重复或重说内容，确认后可一步撤销。
- **Agent 工具补选**（`JEV_ROUTING`）在本地路由不明确或工具搜索无结果时，发送本次请求或工具查询、候选工具名和简短用途。最多补选四个工具，不扩大问答模式权限。服务不可用时保留本地结果。
- **素材与口播检索**（`DECISION_SEARCH`）按查询对 `browse_library` 和 `search_stock_media` 当页最多 24 条有效说明排序。只发送查询与说明，保留素材 ID 和下载地址。仅当 `search_media` 未找到口播原话时，抽取最多 24 段原始文字稿做语义匹配，并注明抽样数量。命中结果使用源素材时间，语义命中不能当作逐字引用。
- **字幕翻译复查**（`DECISION_TRANSLATION`）对照字幕原译文，提示需要核对的行号。文字稿翻译变体按短句检查，返回原始时间范围和词范围。不会替换译文。超过 240 对、返回不全或服务异常时保留翻译结果。
- **发布文案复查**（`DECISION_PUBLISH`）只在新发布预览中检查标题和简介是否残留占位符、内部备注或明显矛盾。不会向决策服务发送视频、文件路径或发布账号，也不替用户确认发布。确认和查状态时不再次检查。

`npm run verify:jev` 使用合成数据离线验证，不需要 Key。

### Agent 本地路径访问（高级）

桌面端 Agent 默认可以访问操作系统允许读取的任意本地目录，包括外接素材盘。`browse_local_media` 可浏览文件夹，按文件名、相对路径和媒体类型搜索，并分页返回结果，不会自动导入。Agent 选好素材后，可用 `import_assets` 批量导入最多 100 个路径，也可用 `import_asset` 导入单个路径、`import_folder` 导入整个文件夹。导入复用媒体探测和源文件引用流程，保留原文件，并跳过媒体池及同一批次中的重复内容。TXT、Markdown、DOCX、PDF 等文稿请作为对话附件添加。桌面端默认启用这些工具；在浏览器中使用时，只有 `AGENT_IMPORT_ROOTS` 中列出的目录可用，且浏览器需与运行 OpenChatCut 的机器相同（本机访问）。

需要限制目录范围时，可在 `.env.local` 中填写英文逗号分隔的绝对路径，例如 `AGENT_IMPORT_ROOTS=/Volumes/Media,D:\Projects`；留空表示桌面端默认放行；浏览器端必须设置该白名单，留空时会拒绝这些工具。手动设置的范围同时适用于浏览和导入。源码运行会读取仓库根目录的文件；桌面安装包会从 Electron 用户数据目录读取：macOS 为 `~/Library/Application Support/OpenChatCut/`，Windows 为 `%APPDATA%\OpenChatCut\`，Linux 为 `$XDG_CONFIG_HOME/OpenChatCut/`（通常是 `~/.config/OpenChatCut/`）。修改后请重启应用。


本地 H.264 导出会在 macOS 上优先使用 VideoToolbox，在兼容的 Windows 设备上优先使用 NVENC，失败时自动回退软件编码。可用 `OPENCHATCUT_RENDER_CONCURRENCY` 和 `OPENCHATCUT_MAX_ACTIVE_EXPORTS` 调整渲染并发及重型导出上限，用 `OPENCHATCUT_DISABLE_HARDWARE_ENCODING` 关闭硬件编码，或用 `OPENCHATCUT_H264_ENCODER` 覆盖 FFmpeg 侧的编码器选择；详见 [`.env.example`](.env.example)。

### 桌面端开发

```bash
npm run desktop:dev
```

桌面端使用 Electron 壳层和同一套内嵌服务，Web 开发版与桌面版共享工程、Agent、生成和导出逻辑。

---

## 项目状态

OpenChatCut 目前处于积极开发阶段，编辑器、工程格式和 Agent 工具仍会持续迭代。预构建的 macOS、Windows 与 Linux 安装包已发布到 [GitHub Releases](https://github.com/0xsline/OpenChatCut/releases)；开发和排障时，从源码运行仍是最透明的方式。

基础时间线、本地工程、内置素材和手动编辑不依赖云服务。AI 模型、在线素材、生成、转写等联网能力只在你配置对应服务后启用。

---

## 在 Codex / Claude Code 中使用

安装单入口 OpenChatCut Agent Skill：

```bash
npx skills add 0xsline/OpenChatCut
```

然后对 Agent 说“设置 OpenChatCut”。安装的路由 Skill 会注册本地 MCP
连接，并按需加载编辑器内置的 26 个专项 Skill，避免技能列表出现大量入口。

自定义技能存放在用户可见目录，与 `~/.codex/skills` / `~/.claude/skills` 布局一致：

```text
~/.openchatcut/skills/<slug>/SKILL.md     （Windows: %USERPROFILE%\.openchatcut\skills\...）
```

让 Agent 执行 `manage_skill create`（或使用内置的“技能创作器”工作流），
它会把 SKILL.md 写到该目录——可直接编辑、复制分享。手动放入 SKILL.md 到
该目录即可被 Agent 使用；在聊天的 `/` 命令或创作模式选择器中选中某个
工作流，下一条消息就会按它执行。

OpenChatCut 暴露 Streamable HTTP MCP：

```text
http://localhost:5199/api/external-mcp/mcp
```

仓库根目录的 `.mcp.json` 已包含本地连接。使用时间线工具前，先运行 OpenChatCut 并打开目标工程；工程列表、创建和定位工具不要求编辑器保持打开。

Codex App/CLI 与 Claude Code 使用同一套会话流程：

1. 调用 `begin_edit_session`，保存返回的 `editSessionId`，并将 `approvalMode` 设为 `manual`（默认）或 `auto`。
2. 后续每个工程读取/编辑工具都传入该 id；所有修改只进入隔离草稿。
3. 草稿完成后调用 `review_edit_session`。
4. `manual` 模式下，在已打开的 OpenChatCut 工程内审阅、预览、勾选并应用或拒绝提案；`auto` 模式下，`review_edit_session` 会立即应用完整草稿。客户端可轮询 `get_edit_session` 获取 `applied`、`rejected` 或 `discarded` 状态。

Codex 或 Claude 内的授权决定客户端能否调用工具。只有 `manual` 会话需要 OpenChatCut 工程内审批；`auto` 会话会明确跳过该审批。两种模式应用的操作都会原子提交为一个撤销节点。
如果 `auto` 会话已过期，它会直接返回错误而不会降级为人工审批；请丢弃后重新创建会话。
会话只暴露可安全进入草稿的工程读取/编辑工具。生成、导出、删除工程及其他会立即产生副作用的工具不在会话中开放，因为拒绝提案时无法回滚这些副作用。

### Codex

在 Codex 配置中加入：

```toml
[mcp_servers.openchatcut]
url = "http://localhost:5199/api/external-mcp/mcp"
```

### Claude Code

```bash
claude mcp add --transport http openchatcut \
  http://localhost:5199/api/external-mcp/mcp
```

然后可以直接对 Agent 描述编辑任务：

```text
启动一个 OpenChatCut 编辑会话，读取草稿，在第二条音频轨的 8 秒处添加划盘音效，
并给相邻视频添加故障转场。提交草稿供审阅，等待我在 OpenChatCut 内应用后，
再报告修改已经生效。
```

外部 Agent 调用的仍是编辑器内部同一套工具和 `EditorCore` 命令，不存在两套互相漂移的工程格式；外部草稿准备期间不会修改正式时间线。

### Qoder

Qoder 同样支持一键接入：指南里的「连接」按钮会把端点和 Bearer 令牌写进 Qoder
自己的设置文件，已有的其它设置和 MCP 服务保持不变。

```text
~/.qoder/settings.json        （国际版）
~/.qoder-cn/settings.json     （国内版；已安装时一并写入）
```

```json
{
  "mcpServers": {
    "openchatcut": {
      "type": "http",
      "url": "http://localhost:5199/api/external-mcp/mcp",
      "headers": { "Authorization": "Bearer <令牌>" }
    }
  }
}
```

写入后重启 Qoder 生效。

### 千问办公

千问办公 的自定义 MCP 保存在应用内部的连接器里，没有可供写入的配置文件，
因此这一步无法一键完成：在指南中点「千问办公」卡片的「复制配置」，再到
千问办公 的 连接器 → 自定义 MCP → 添加 中粘贴并保存：

```json
{
  "mcpServers": {
    "openchatcut": {
      "type": "streamable-http",
      "url": "http://localhost:5199/api/external-mcp/mcp",
      "headers": { "Authorization": "Bearer <令牌>" }
    }
  }
}
```

### MCP 访问保护

自行暴露 MCP 入口时可配置：

```bash
OPENCHATCUT_MCP_TOKEN=your-token
OPENCHATCUT_EDITOR_URL=https://your-editor.example.com
```

客户端使用 `Authorization: Bearer <token>`。当前桥接面按单机单用户设计，不作为多租户服务。

---

## 架构

<p align="center">
  <img src="assets/readme-pic/openchatcut-runtime.svg" alt="OpenChatCut 运行时架构：Agent、MCP、EditorCore、本地存储、预览与渲染导出" />
</p>

<p align="center">
  <sub>同一套 Agent 工具和 EditorCore 命令连接内置 Agent、外部 MCP、真实时间线、本地数据与交付导出。</sub>
</p>

| 层 | 技术 |
|---|---|
| 前端 | React 19、TypeScript 6、Vite 8 |
| 编辑核心 | 不可变时间线状态、命令层、提案式应用 |
| Agent | Vercel AI SDK 7（Anthropic、OpenAI、Gemini、Kimi、Qwen、GLM、DeepSeek、MiniMax、小米 MiMo、Mistral、xAI Grok（API Key 或 SuperGrok/X Premium+ 订阅登录）、OpenRouter、OrcaRouter、OFox、Requesty、Cheaper Inference、Opper 与兼容接口）、Agent Skills、MCP SDK |
| 预览与视觉 | Remotion Player、WebGL / GLSL |
| Agent | Vercel AI SDK 7（Anthropic、OpenAI、Gemini、Kimi、Qwen、GLM、DeepSeek、MiniMax、小米 MiMo、Mistral、xAI Grok（API Key 或 SuperGrok/X Premium+ 订阅登录）、OpenRouter、OrcaRouter、OFox、Requesty、API Route 与兼容接口）、Agent Skills、MCP SDK |
| Agent | Vercel AI SDK 7（Anthropic、OpenAI、Gemini、Kimi、Qwen、GLM、DeepSeek、MiniMax、小米 MiMo、Mistral、xAI Grok（API Key 或 SuperGrok/X Premium+ 订阅登录）、OpenRouter、OrcaRouter、OFox、Requesty、Cheaper Inference、Runcrate 与兼容接口）、Agent Skills、MCP SDK || 预览与视觉 | Remotion Player、WebGL / GLSL || 服务端 | Vite / Electron 双宿主插件、服务端密钥仓 |
| 持久化 | `~/.openchatcut` 下的本机共享工程库、IndexedDB 缓存、可配置本地素材目录、可选 Cloudflare R2 |
| 桌面端 | Electron 43 |
| 导出 | Remotion、FFmpeg、FCPXML、SRT |

### 目录速览

| 目录 | 职责 |
|---|---|
| `src/editor/` | 时间线状态与命令，保持 UI 和 LLM 无关 |
| `src/agent/` | Agent 装配、工具、技能、进度和设置 |
| `src/library/` | MG、音效、转场、特效、LUT 等资源库 UI |
| `src/transcript/` | 转写、词级编辑和文字稿 UI |
| `src/captions/` | 字幕模型、样式、控制和预览层 |
| `src/gl/` | WebGL 特效、转场与 shader runtime |
| `src/generate/` | 图片、视频、语音、音乐和音效生成客户端 |
| `src/persist/` | 工程、聊天、版本和媒体持久化 |
| `server/plugins/` | 生成、转写、素材、导出和存储服务 |
| `desktop/` | Electron 主进程与内嵌服务 |
| `remotion/` | 无头渲染和导出管线 |

---

## 数据与隐私

- 工程、聊天记录和版本数据保存在 `~/.openchatcut` 下的本机共享工程库中；IndexedDB 用于浏览器端缓存和旧数据迁移。
- 用户媒体保存在本地素材目录，可自行备份和迁移。
- AI 请求是否离开本机，取决于你配置的模型、生成或素材服务。
- 未配置的云端能力不会影响本地时间线和已有素材编辑。
- 对外开放 MCP 时，应配置 Bearer Token，并限制编辑器入口的网络范围。

---

## 安全模型

- 密钥只进入服务端配置；浏览器端禁止使用 `VITE_` 暴露供应商密钥。
- LLM 输出、插件包、模板代码和用户输入都在信任边界处校验。
- MG 与 shader 代码进入受限沙箱，恶意模板由专门检查脚本拦截。
- Agent 只经 `EditorCore` 命令改工程，编辑可追踪、可撤销。
- MCP 默认绑定本机；公网入口支持 Bearer Token。
- 本地素材目录和 R2 凭据由服务端管理，不写入工程 JSON。

---

### Fal.ai 图像与视频生成

Fal.ai 是可选的生成服务，提供明确的图像与视频模型目录。
在 **设置 → AI 生成 → 生图或生视频 → Fal.ai** 中配置。
支持的模型、服务端密钥配置、免费验证和扩展方式见 [Fal.ai 使用指南](FAL.md)。

## 开发与验证

```bash
# 类型检查与生产构建
npm run build

# 核心回归检查
npm test

# 静态检查
npm run lint

```

修改 Agent、时间线、预览或导出后，至少运行：

```bash
npx tsc -b --force
npm test
npm run build
```

---

## 技术基础

OpenChatCut 基于以下核心项目与规范构建：

| 项目 / 规范 | 在 OpenChatCut 中的作用 |
|---|---|
| [ChatCut-Inc/agent-plugin](https://github.com/ChatCut-Inc/agent-plugin) | Agent Skills 的改造基础。OpenChatCut 基于该插件的技能结构与工作流，针对本地编辑器、存储、MCP 和工具架构进行了适配。详见 [Agent Skills 来源说明](src/agent/skills/NOTICE.md)。 |
| [Remotion](https://www.remotion.dev/) | React 视频预览、合成与服务端渲染的核心基础。 |
| [Model Context Protocol](https://modelcontextprotocol.io/) | Codex、Claude Code 等外部 Agent 访问工程与时间线工具的协议基础。 |
| [Vercel AI SDK](https://ai-sdk.dev/) | 内置 Agent 的多厂商模型流式响应与工具调用基础。 |
| [tt-a1i/archify](https://github.com/tt-a1i/archify) | README 运行时架构图的定义、校验与 SVG 生成工具。 |

剪映 / CapCut 草稿导出由 [capcut-cli](https://github.com/renezander030/capcut-cli) 提供支持。

这里列出的是项目的主要技术基础，不替代各依赖、字体和内置二进制随附的许可证。完整 JavaScript 依赖版本见 `package-lock.json`，字体授权见 [`assets/fonts/LICENSES.md`](assets/fonts/LICENSES.md)。

---

## 更新日志

重要变更见中英双语的 [`CHANGELOG.md`](CHANGELOG.md)，所有已发布安装包与源码包见 [GitHub Releases](https://github.com/0xsline/OpenChatCut/releases)。

---

## Star 趋势

<p align="center">
  <a href="https://www.star-history.com/?type=date&repos=0xsline%2FOpenChatCut">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=0xsline/OpenChatCut&type=date&theme=dark&legend=top-left&sealed_token=KKfeYtGGCjyG1QN9_Ev6Tvyyrcp5LW6bzOT8ZKED1EE0qNRqM3KrThzzbXWdcP6K-sr3vKbmoFZYDviSMtf8SI5UqAPYQf9v8qXCpM04S2C4LQTAKPbexT66SI3Q8pcHJJoMT7VCZnGp93LqIXZchAyYfTMmKy_y_LFOJ-_ruEq8GP1kVESXshaFzJfC" />
      <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=0xsline/OpenChatCut&type=date&legend=top-left&sealed_token=KKfeYtGGCjyG1QN9_Ev6Tvyyrcp5LW6bzOT8ZKED1EE0qNRqM3KrThzzbXWdcP6K-sr3vKbmoFZYDviSMtf8SI5UqAPYQf9v8qXCpM04S2C4LQTAKPbexT66SI3Q8pcHJJoMT7VCZnGp93LqIXZchAyYfTMmKy_y_LFOJ-_ruEq8GP1kVESXshaFzJfC" />
      <img alt="OpenChatCut Star 增长趋势图" src="https://api.star-history.com/chart?repos=0xsline/OpenChatCut&type=date&legend=top-left&sealed_token=KKfeYtGGCjyG1QN9_Ev6Tvyyrcp5LW6bzOT8ZKED1EE0qNRqM3KrThzzbXWdcP6K-sr3vKbmoFZYDviSMtf8SI5UqAPYQf9v8qXCpM04S2C4LQTAKPbexT66SI3Q8pcHJJoMT7VCZnGp93LqIXZchAyYfTMmKy_y_LFOJ-_ruEq8GP1kVESXshaFzJfC" />
    </picture>
  </a>
</p>

---

## 许可证

OpenChatCut 采用 [GNU Affero General Public License v3.0 或更高版本](LICENSE)。
第三方组件与资产仍分别受其自身许可证约束。

---

## 内置 Agent 的网页检索

`web_search` 和基础 `web_browser` 阅读默认使用 Firecrawl，需要 `FIRECRAWL_API_KEY`。
如需改用无需账号和 API Key 的服务商，在 `.env.local` 中设置 `WEB_SEARCH_PROVIDER` 并重启：
`parallel` 使用 [Parallel Search MCP](https://docs.parallel.ai/integrations/mcp/search-mcp)，
`keenable` 使用 [Keenable](https://docs.keenable.ai)。Keenable 搜索返回来源 URL、标题和
Markdown 摘要，网页阅读返回 Markdown 正文；Parallel 搜索返回来源 URL、标题和相关摘录，
网页阅读返回 Markdown 摘录。查询和目标 URL 会发送给选定的服务商。匿名服务有按 IP 的配额限制，
服务商报错时不会自动切换到其他服务商。可选填 `KEENABLE_API_KEY` 仅用于提升 Keenable 的匿名限流，
不填也能使用。

如需为视频脚本查找指定发布者的资料，可在网页搜索设置中选择 **Context.dev**，或设置
`WEB_SEARCH_PROVIDER=contextdev` 和独立的 `CONTEXT_DEV_API_KEY`。可选设置
`CONTEXT_DEV_DOMAINS=example.org,example.com`，将结果限定在[最多 100 个域名](https://docs.context.dev/search/filters.md)
及其子域名内。仅在搜索时向 Context.dev 发送查询（最多 500 字符）、数量和可选域名列表。
返回标题、链接、摘要和可用的发布日期，不包含全文。本地配置检查只确认是否已填写密钥。
工具不能覆盖此搜索选择。阅读网页需显式使用 `provider: "firecrawl"` 和它自己的密钥。

`WEB_SEARCH_PROVIDER` 留空或设为 `firecrawl` 时使用 Firecrawl，设为 `disabled` 会关闭基础搜索与网页阅读。
工具调用可以显式选择 `provider: "firecrawl"`；只有启用对应服务商后才能选择 `"parallel"` / `"keenable"`。
搜索地区/语言/时间过滤、截图、浏览器动作、结构化提取、完整页面格式、站点映射、爬取和批量抓取
始终需要 Firecrawl Key。Parallel 和 Keenable 的相关搜索与网页阅读共用不透明的会话 ID；清空聊天后生成新 ID，
不会使用工程 ID 或聊天文本作为会话 ID。

## 贡献

1. 从 `main` 创建分支。
2. 非平凡逻辑附带一个可运行检查。
3. 提交前运行 `npm test`、`npm run lint` 和 `npm run build`。
4. 发起 Pull Request，并附上涉及 UI 或视频行为的截图/验收证据。

问题与功能建议请使用 [GitHub Issues](https://github.com/0xsline/OpenChatCut/issues)。
