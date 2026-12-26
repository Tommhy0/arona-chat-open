[English](README.md) | 简体中文

# 🌸 Arona Chat

![License](https://img.shields.io/badge/License-AGPL--3.0-blue.svg)

Arona Chat 是一个高性能 AI 聊天界面，灵感来自 _Blue Archive_ 中的 “Shittim Chest” UI。项目依托 Cloudflare 无服务器生态（Workers、D1、R2、Durable Objects），提供低成本且具备状态保持能力的聊天体验。

## 本分支的新增功能

- **双人设切换**：顶部直接切换阿罗娜、普拉娜或服务器默认人设。参见[普拉娜和本机试玩](docs/PLANA_PERSONA.md)。

本机体验：安装依赖后，在根目录运行 `npm run preview:local`。预览只使用示例回复，无真实模型调用。

- **BA Next 前端**：统一聊天工作区、模型切换、会话归档、持久输入区、固定设置侧栏、几何装饰及低动效模式。参见[前端设计与测试](docs/BA_NEXT_FRONTEND.md)。
- **动态阿罗娜人设**：细化角色身份、情绪转换、语言及任务边界。参见[人设说明](docs/ARONA_PERSONA.md)。
- **Persona Lab**：12 种合成多轮场景、多模型、新旧提示词配对、匿名评审与 HTML 报告。参见[评测工具使用说明](tools/persona-eval/README.md)。

```bash
node tools/persona-eval/run.mjs --mock --out tmp/persona-demo
node --test tools/persona-eval/evaluate.test.mjs
```

打开 `tmp/persona-demo/report.html` 查看离线演示。模拟分数不代表实际模型表现；真实评测须显式配置模型并使用 `--live`。

## 🧠 系统架构

```mermaid
graph TD
    Client[客户端] <-->|API 请求 & SSE 流| Worker[Cloudflare Worker]

    Worker <-->|鉴权/配置/数据| D1[(Cloudflare D1)]
    Worker <-->|附件存储/代理| R2[(Cloudflare R2)]
    Worker <-->|管理/编排| DO[Durable Objects]

    DO <-->|SSE 事件流/持久化| Client
    DO <-->|会话元数据/历史记录| D1
    DO <-->|调用 AI 推理| API[OpenRouter API]
```

## 🧠 亮点特性

- 💰 **实时成本追踪**（tokens + USD 用量统计）
- 🧠 **多模型编排**（基于 OpenRouter）
- 📡 **有状态 SSE 流式输出**（Durable Objects 支持）
- 🧷 **高可靠连接层**（断线自动恢复）

## 🖼️ 上游历史截图

![Arona Chat Ethereal Light 主题](assets/screenshots/screenshot-1.png)

![Arona Chat Blue Archive 主题](assets/screenshots/screenshot-2.png)


## 🚀 快速开始

```bash
npm install
```

```bash
cp backend/.dev.vars.example backend/.dev.vars
```

```bash
npm run dev
```

## 🌟 项目来源

本项目作为 Hack Club Stardance 的一部分开发。

项目页面：[https://stardance.hackclub.com/projects/17862](https://stardance.hackclub.com/projects/17862)

## 📁 仓库状态

这是 [zhaozhuoran/arona-chat-open](https://github.com/zhaozhuoran/arona-chat-open) 的独立公开 fork，保留上游授权与原有后端架构。此 fork 未部署新的在线演示。

## 🤝 贡献方式

欢迎通过 Issue 提交 bug 报告与反馈。
Pull Request 并不是本仓库的主要开发方式。

## 许可证

采用 **GNU Affero General Public License v3** 许可协议。
详见 [LICENSE](LICENSE)。

## 资源说明

详见 [docs/RESOURCE_COPYRIGHT.md](docs/RESOURCE_COPYRIGHT.md)

本项目为粉丝向作品，与 Blue Archive、NEXON、Nexon Games 或 Yostar 无任何官方关联。
