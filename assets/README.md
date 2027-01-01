# Product assets (内置静态资源)

产品自带、随版本发布的静态文件。**不是**用户上传或 AI 生成的工程素材。

| 目录 / 文件 | URL 前缀 | 用途 |
|---|---|---|
| `fonts/` | `/fonts/` | 内置 CJK / 展示字体 woff2 |
| `thumbnails/` | `/thumbnails/` | MG 模板库缩略图 |
| `sound-effects/` | `/sound-effects/` | 音效库 |
| `audio/` | `/audio/` | 内置音频轨样例 |
| `media/` | `/media/` | 产品样例媒体（如 speech-sample；**不含** uploads） |
| `luts/` | `/luts/` | .cube LUT |
| `library-previews/` | `/library-previews/` | 资源库预览图 |
| `plugins/` | `/plugins/` | 内置插件索引/示例 |
| `templates/` | `/templates/` | MG / 口播模板 JSON（源码编译期 import） |
| `vendor-icons/` | `/vendor-icons/` | 设置页使用的厂商 SVG（源码编译期 import） |
| `favicon.svg` / `icons.svg` | `/` | 站点图标 |

旧工程中的 `/voice-samples/*.mp3` 仅用作音色选择器标识。试听由用户确认后通过所选服务生成，
安装包不再分发第三方试听录音。授权材料位于 [legal/](legal/NOTICE.md)。

## 与 `public/` 的分工

- **`assets/`**（本目录）→ 产品内置，进 git。
- **`public/media/uploads/`** → 仅用户上传 / AI 生成 / 导出中间产物；默认 gitignore。

开发与构建由 `server/product-assets.ts`（Vite 插件）把本目录挂到站点根路径；Remotion 导出同样 overlay 本目录。URL 与迁出 `public/` 之前保持一致。

## 内置素材维护

动效库的 211 个条目在 [模板目录](templates/openchatcut-templates.json) 中声明。画面由
[StudioMotion](../src/mg/studio/StudioMotion.tsx) 按帧计算。预览图来自这些组件的实际渲染。
新增模板时分配独立的 `occ-` 标识和固定的 `variant`，不要把数组下标作为运行时标识。
旧工程兼容表按 UUID 的完整数值做无损进制转换，只在匹配历史条目时使用。
保留工程内已有的用户代码、定制参数和素材 ID。调换目录顺序时要保持原有的 `variant`。

[音效生成器](../scripts/sound-library.verify.mjs) 以合成器、时长和混音目标生成 39 条音效，
并从编码后音频计算预览波形。相机 LUT 由[色彩转换脚本](../scripts/camera-luts.verify.mjs)
计算。两份脚本默认只检查，加 `--write` 会重新生成对应资源。转场的 GLSL 源文件在
[着色器目录](../src/gl/shaders/)，与生成的 TypeScript 一并维护。

在仓库根目录执行下列检查。桌面分发另见[分发检查清单](../REDISTRIBUTION.md)。

```sh
npx tsx --tsconfig tsconfig.app.json src/mg/studio/studio.verify.tsx
node scripts/sound-library.verify.mjs
node scripts/camera-luts.verify.mjs
node scripts/sync-shader-sources.mjs --check
npm run verify:skills
npm run verify:template-production
```
