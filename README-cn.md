[English](README.md) | 简体中文

# Arona Chat — Windows 桌面客户端（.exe）

![License](https://img.shields.io/badge/License-AGPL--3.0-blue.svg)
![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11%20x64-0078D6.svg)
![Electron](https://img.shields.io/badge/Electron-Desktop-47848F.svg?logo=electron&logoColor=white)
![React](https://img.shields.io/badge/React-18-61DAFB.svg?logo=react&logoColor=111827)
![TypeScript](https://img.shields.io/badge/TypeScript-5.6-3178C6.svg?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-6-646CFF.svg?logo=vite&logoColor=white)

**Arona Chat** 是一款灵感源自《蔚蓝档案》「什亭之匣」界面的 **Windows 原生桌面客户端（`.exe`）**。下载后双击即可运行——**无需部署网页服务器、无需 Cloudflare / Clerk 账号、无需打开浏览器**。

所有聊天记录、工作区、附件资料库、Token 用量统计与 API 密钥均保存在本机，API 密钥默认通过 **Windows DPAPI（`safeStorage`）** 加密落盘。

---

## ✨ 核心特性

- **🖥️ 独立 Windows `.exe` 桌面发布版（安装版 + 绿色便携版）**
  - 内置本地多协议大模型引擎，开箱即用，告别任何登录墙与云端部署步骤。
  - 同时提供标准 Windows 安装程序（`Arona-Chat-*-win-x64-setup.exe`）与免安装单文件便携版（`Arona-Chat-*-win-x64-portable.exe`）。
  - 所有本地数据集中存放于 `%APPDATA%\Arona Chat\`，可在设置中一键打开目录备份。
- **💙 大互动版阿罗娜 & 普拉娜动态舞台 + 趣味随机闲置动作**
  - 顶栏精简为 **阿罗娜 / 普拉娜** 双人设随时切换，仅作用于后续回复，不篡改或破坏旧会话/历史中性消息；内置老师手绘涂鸦风默认头像（仍支持在设置中上传自定义头像）。
  - 在 **设置 → 界面外观** 支持随时无感切换 **大互动版**（两位放大动态小人常驻对话主体区，发言气泡自然从当前角色引出）与 **原版**（顶部紧凑小窗 + 静态头像），不中断会话与流式状态。
  - 真实请求生命周期优先驱动角色神态与光环（待机 → 等待/思考 → 回复 → 完成短动作 → 待机，取消与异常独立反馈；保留阿罗娜罕用可见角色扮演/主动预览生气光环）。
  - 空闲时按权重、冷却与互斥自然触发原创同人动画：对话区上方安全来回跑动、阿罗娜趴课桌打盹（点击或按回车即可惊醒！）、喝草莓牛奶、普拉娜静坐发呆、阿罗娜与普拉娜双人互动，以及几何碎片粒子（`△` / `○` / `＋` / 菱形）瞬移；输入或发送立即打断，完整支持系统减弱动态、设置开关与后台零耗电。
  - 全面屏蔽闭源与开源模型的内部思考过程（同时保护 Markdown 行内与围栏中的字面 `<think>` 示例），模型切换与 Token 用量统计统一收纳至 **设置**。
- **🌿 实用聊天进阶功能（Fork 分支、BTW 侧边聊、编辑重发与会话内搜索）**
  - **Fork 分支对话**：从任意消息向后分叉，仅复制此前上下文与附件引用生成独立新对话，原会话完全不受影响，支持来源横幅提示与一键返回原会话。
  - **BTW 侧边聊天**：桌面右侧并排停靠、窄屏自适应弹层的独立侧聊区，可勾选继承主线锚点只读快照，拥有独立流式/停止/重试/草稿，不污染主线，支持引用回复回主输入框或一键转正保存为独立对话。
  - **全面聊天打磨**：用户消息原地编辑并重发、当前会话关键词检索、多版本重新生成切换、中文输入法选词防误发、发送失败草稿恢复、流式随时中止、代码块一键复制、`Ctrl + K` 新建对话及本地图片/PDF/文本附件直传。
- **🔑 15 家主流大模型一键预设 & 全协议兼容**
  - 内置 **一键填入预设 + 连通性测速 + 在线拉取模型列表**：
    - **云端主流 API**：OpenRouter、OpenAI（Chat Completions & Responses API）、Anthropic Claude（原生 `x-api-key`）、Google Gemini（原生 `x-goog-api-key`）、DeepSeek（V3 / R1）、通义千问（DashScope）、智谱 GLM、Moonshot（Kimi）、火山方舟（豆包）、硅基流动（SiliconFlow）、xAI（Grok）、Groq、Azure OpenAI，以及任意兼容中转站。
    - **本机离线模型**：支持桌面直连免密 **Ollama**（`127.0.0.1:11434/v1`）与 **LM Studio**（`127.0.0.1:1234/v1`）。
  - 自动补全 `/v1` 根地址路径、自动清理误粘贴的 `Bearer ` 前缀、自动隔离跨厂商不兼容字段，彻底避免 400 报错。
- **🎨 什亭之匣双模式桌面界面与原生质感细节**
  - 通栏贴边底栏配备 6 枚舒展排布的半悬空蓝白分层图标（`会话`、`新对话`、`日常`、`侧聊`、`资料库`、`附件`）与最右侧动态本地 `HH:mm` 时钟；左侧栏为独立悬浮半透明磨砂玻璃面板，与底部通栏严格保持安全间隙绝不相交。
  - 主页居中保留简洁就绪卡片，快捷任务卡独立收纳至底栏 **日常** 页面；内置沉稳启动屏与 WebGL2/2D 什亭之匣转场动画、浅天蓝几何网格与什亭夜航深蓝双主题、左侧固定右侧滚动的原生 `<dialog>` 设置弹窗，以及清脆柔和的点击反馈特效。

---

## 🖼️ 界面预览

### 大互动版主界面与居中就绪卡
![Arona Chat 大互动版主界面](assets/screenshots/ba-next-home.png)

### 大互动版对话工作区与角色引出气泡
![Arona Chat 对话界面](assets/screenshots/ba-next-chat.png)

### 独立「日常」快捷任务页
![Arona Chat 日常任务页](assets/screenshots/ba-next-daily.png)

### 主流大模型 API 密钥一键预设与连通测试
![Arona Chat API 厂商设置](assets/screenshots/ba-next-providers.png)

### 什亭夜航深蓝模式（普拉娜主位）
![Arona Chat 夜航深蓝主题](assets/screenshots/ba-next-night.png)

---

## 📥 下载与使用（Windows `.exe`）

1. 前往 [GitHub Releases](../../releases) 下载 Windows 发布包（或本地执行打包命令生成于 `release/` 目录）：
   - **`Arona-Chat-1.0.0-win-x64-setup.exe`** — 标准 Windows 安装包（支持自定义安装路径、桌面与开始菜单快捷方式及完整卸载）。
   - **`Arona-Chat-1.0.0-win-x64-portable.exe`** — 单文件绿色便携版，双击即用。
2. 启动 **Arona Chat** 后将直接进入主对话界面，无需登录。
3. 打开 **设置 → API 与厂商**：
   - 点选任意主流厂商预设（如 DeepSeek、OpenAI、Anthropic、Google Gemini、OpenRouter、通义千问或本机 Ollama）。
   - 粘贴 API 密钥（本机 Ollama / LM Studio 可留空），点击 **测试连接** 验证连通性。
   - 点击 **保存提供商**，再点击 **拉取该厂商模型** 或下方常用模型快捷标签添加到模型列表。
4. 返回主界面，选择 **阿罗娜** 或 **普拉娜** 即可开始对话！

> **本地数据目录**：`%APPDATA%\Arona Chat\`（可随时在 **设置 → 高级与数据 → 打开本地数据目录** 中查看或备份）。

---

## 🛠️ 从源码自行打包 Windows `.exe`

### 环境要求
- Windows 10 / 11（64 位）
- Node.js 20+（推荐 Node 22 / 24）与 npm

### 构建命令

```powershell
# 1. 安装依赖
npm ci

# 2. 开发模式直接启动桌面窗口
npm run dev:desktop

# 3. 一键打包 Windows 安装版 (.exe) 与绿色便携版 (.exe) 到 release/
npm run build:win
```

打包完成后可在 `release/` 目录获取：
- `release/Arona-Chat-1.0.0-win-x64-setup.exe`
- `release/Arona-Chat-1.0.0-win-x64-portable.exe`
- `release/SHA256SUMS.txt`

仓库已内置 GitHub Actions 自动发版流水线 [`.github/workflows/release-windows.yml`](.github/workflows/release-windows.yml)：推送 `v*` 标签（如 `git tag v1.0.0 && git push origin v1.0.0`）即可在云端自动构建并发布 Windows `.exe` Release。

---

## 🧪 测试与人设评测工具

- **单元测试与桌面服务端集成测试**：覆盖阿罗娜/普拉娜提示词回归、多厂商 API 协议与 SSE 流解析、桌面本地后端持久化与附件流转（`tests/unit/*.test.ts`）。
- **Persona Lab 人设评测**：12 组多轮场景 A/B 对比与报告生成（见 [`tools/persona-eval/README.md`](tools/persona-eval/README.md)）：

```bash
node tools/persona-eval/run.mjs --mock --out tmp/persona-demo
node --test tools/persona-eval/evaluate.test.mjs
```

---

## 📁 目录结构

```text
arona-chat-open/
├── desktop/        # Electron 主进程、Windows DPAPI 本地后端、图标生成与 exe 打包配置
├── frontend/       # React 18 + TypeScript + Vite 6 + Zustand 桌面前端
├── backend/        # 阿罗娜/普拉娜提示词、多协议大模型适配层（兼保留可选 Cloudflare Worker 代码）
├── shared/         # 前后端共享 TypeScript 类型定义
├── tests/          # 单元测试、桌面本地后端集成测试与 Playwright 多视口验证
└── tools/          # Arona Persona Lab 人设评测工具
```

## 开源协议与声明

- 本项目采用 **GNU Affero General Public License v3** 许可协议，详见 [LICENSE](LICENSE)。
- 基于 [zhaozhuoran/arona-chat-open](https://github.com/zhaozhuoran/arona-chat-open) 独立开发与桌面化重构。
- 资源与同人动画版权声明见 [docs/RESOURCE_COPYRIGHT.md](docs/RESOURCE_COPYRIGHT.md)（阿罗娜与普拉娜双套角色动画均为原创同人绘制，并非官方原图，角色与相关知识产权归原权利方所有）。
- 本项目为粉丝向作品，与《蔚蓝档案》（Blue Archive）、NEXON、Nexon Games 或 Yostar 无任何官方关联。
