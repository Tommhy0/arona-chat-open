English | [简体中文](README-cn.md)

# 🌸 Arona Chat

![License](https://img.shields.io/badge/License-AGPL--3.0-blue.svg)

AronaChat is a modern, high-performance AI chat application inspired by the Blue Archive “Shittim Chest” UI. It is built on a cloud-native serverless architecture, focusing on efficiency, scalability, and maintainability while keeping infrastructure complexity and operational costs low.

Unlike traditional applications that rely on manually managed servers, AronaChat leverages the Cloudflare serverless ecosystem, including Workers, D1, R2, and Durable Objects, to provide serverless compute, persistent data storage, object storage, and stateful services. This architecture enables a lightweight yet flexible platform that can efficiently handle AI-powered conversations.

Built as a monorepo, AronaChat integrates frontend, backend, and infrastructure components into a unified development workflow. The project is designed with production-oriented principles, including extensibility, reliability, and cost efficiency.

While currently serving personal use and demo testers, AronaChat’s architecture is designed to support future growth into a larger-scale production service with minimal architectural changes.

## What's new in this fork

- **Persona switching:** select Arona, Plana, or the server default directly in the workspace. [Plana and local UI preview](docs/PLANA_PERSONA.md).

For a local UI trial after installing dependencies, run `npm run preview:local`. Preview replies are fixed examples, not model calls.

- **BA Next frontend:** unified chat workspace, model switcher, session archive, persistent composer, fixed settings navigation, geometric decoration and reduced-motion support. [Design and testing guide](docs/BA_NEXT_FRONTEND.md).
- **Dynamic Arona persona:** expanded identity, emotional transitions, multilingual behavior and task boundaries. [Persona guide](docs/ARONA_PERSONA.md).
- **Persona Lab:** 12 synthetic multi-turn scenarios, multiple models, paired legacy/new prompts, blinded judging and an interactive HTML report. [Evaluation instructions](tools/persona-eval/README.md).

```bash
node tools/persona-eval/run.mjs --mock --out tmp/persona-demo
node --test tools/persona-eval/evaluate.test.mjs
```

Open `tmp/persona-demo/report.html` for an offline demonstration. Fixture scores are not real model measurements; actual evaluation requires explicitly configured models and `--live`.

## 🧠 System Architecture

```mermaid
graph TD
    Client[Browser/Client] <-->|API Requests & SSE Streams| Worker[Cloudflare Worker]

    Worker <-->|Auth/Config/Library| D1[(Cloudflare D1)]
    Worker <-->|Attachment Storage/Proxy| R2[(Cloudflare R2)]
    Worker <-->|Management/Orchestration| DO[Durable Objects]

    DO <-->|SSE Event Stream/Persistence| Client
    DO <-->|Session Metadata/History| D1
    DO <-->|Call AI Inference| API[OpenRouter API]
```

## 🧠 Highlights

- 💰 **Real-time cost tracking** (tokens + USD usage)
- 🧠 **Multi-model orchestration** via OpenRouter
- 📡 **Stateful SSE streaming** with Durable Objects
- 🧷 **Resilient connection layer** (auto recovery on disconnect)

## 🖼️ Historical upstream screenshots

> Arona Chat Interface | Ethereal Light Theme

![Arona Chat Interface | Ethereal Light Theme](assets/screenshots/screenshot-1.png)

> Arona Chat Interface | Blue Archive Theme

![Arona Chat Interface | Blue Archive Theme](assets/screenshots/screenshot-2.png)

## 🚀 Quick Start

```bash
npm install
```

```bash
cp backend/.dev.vars.example backend/.dev.vars
```

```bash
npm run dev
```

## 📁 Repository Status

This is an independently developed public fork of [zhaozhuoran/arona-chat-open](https://github.com/zhaozhuoran/arona-chat-open), retaining the upstream license and backend architecture. This fork does not provide a newly deployed online demo.

## 🤝 Contributions

Issues are welcome for bug reports and feedback.

## License

Licensed under **GNU Affero General Public License v3**.
See [LICENSE](LICENSE).

## Resource Notice

See [docs/RESOURCE_COPYRIGHT.md](docs/RESOURCE_COPYRIGHT.md)

This is a fan-made project and is not affiliated with Blue Archive, NEXON, Nexon Games, or Yostar.
