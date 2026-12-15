# LocalHub

<div align="center">

![LocalHub Logo](docs/assets/logo.svg)
[![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)
[![Electron](https://img.shields.io/badge/Electron-32.0.0-47848F?style=flat&logo=electron)](https://www.electronjs.org/)
[![React](https://img.shields.io/badge/React-18.3.1-61DAFB?style=flat&logo=react)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.5.0-3178C6?style=flat&logo=typescript)](https://www.typescriptlang.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind%20CSS-3.4.0-06B6D4?style=flat&logo=tailwindcss)](https://tailwindcss.com/)
[![pnpm](https://img.shields.io/badge/pnpm-9.0.0-F69220?style=flat&logo=pnpm)](https://pnpm.io/)
[![Stars](https://img.shields.io/github/stars/localhub/localhub?style=social)](https://github.com/localhub/localhub/stargazers)

**The simplest developer workspace for managing local development projects.**

Run your projects with one click. No terminals. No port management. No friction.

[Features](#features) • [Quick Start](#quick-start) • [Installation](#installation) • [Documentation](#documentation) • [Contributing](#contributing)

</div>

---

## Overview

LocalHub is an open-source desktop application designed for developers who work with multiple local projects daily. It's not an IDE, not a code editor, and not a replacement for VS Code. Instead, it's a focused tool that solves one problem exceptionally well:

> **Eliminate the friction between opening a project and starting development.**

Every developer knows the drill:

1. Open terminal
2. Navigate to project folder
3. Run `npm run dev` or `npm start`
4. Wait for the server to start
5. Find the port number in the output
6. Open browser
7. Manually manage multiple terminal windows

LocalHub automates all of this into a single click.

---

## Problem We Solve

Modern frontend development requires managing multiple projects simultaneously. React, Next.js, Vue, Vite, Flutter Web, Node.js — each with their own development servers, ports, and terminal windows.

**The pain points:**

- **Context Switching**: Juggling multiple terminal windows while coding
- **Port Conflicts**: Two projects trying to use the same port
- **Resource Drain**: Multiple dev servers running simultaneously consuming RAM and CPU
- **Repetitive Tasks**: Running the same commands multiple times a day
- **Discoverability**: Forgetting which port a project is running on

LocalHub addresses all of these with an elegant, minimal interface.

---

## Features

### 🎯 One-Click Project Launch

Add any project folder and LocalHub automatically detects the framework. Click once, and your dev server starts.

| Framework | Auto-Detected | Default Command |
|-----------|---------------|-----------------|
| React | `package.json` + `react` dependency | `npm run dev` |
| Next.js | `next.config.js` | `npm run dev` |
| Vue | `vue.config.js` | `npm run dev` |
| Vite | `vite.config.ts/js` | `npm run dev` |
| Flutter Web | `pubspec.yaml` | `flutter run -d chrome` |
| Node.js | `package.json` | `npm start` |

### 🔄 Focus Mode (Smart Process Management)

**One project at a time — by design.**

Focus Mode ensures maximum resource efficiency by automatically stopping the previous project when you switch.

```
Project A running (Port 3000) → Switch to Project B → Project A stopped → Project B starts
```

Benefits:
- **RAM Savings**: Only one dev server active at a time
- **CPU Efficiency**: Reduced background processes
- **Clean State**: No stale processes cluttering system resources

Enable Multi-Project Mode for parallel development when needed.

### 🖥️ Integrated Preview

View your running project directly in LocalHub with the embedded browser preview. No context-switching to external browsers.

Features:
- Embedded iframe preview
- Live reload detection
- Quick open in default browser option
- Multiple preview instances (Multi-Project Mode)

### 📊 Real-Time Log Streaming

See exactly what's happening with your dev server.

- Live stdout/stderr streaming
- Color-coded output (green for info, red for errors, yellow for warnings)
- Auto-scroll with manual override
- Log filtering by level
- Clear and copy functionality
- Search within logs

### 🔌 Intelligent Port Management

Never deal with port conflicts again.

- Automatic port detection from server output
- Conflict detection with one-click resolution
- Port memory: LocalHub remembers which port each project prefers
- Graceful fallback to available ports

### 🎨 Beautiful Dark Interface

Designed for developers who spend hours in front of screens.

- **AMOLED Black**: True black (#000000) for OLED displays
- **Glassmorphism**: Frosted glass effects with soft blur
- **Apple-like Simplicity**: Clean, focused, distraction-free
- **Minimal Animations**: Subtle transitions that feel responsive without being distracting

---

## Quick Start

### Prerequisites

- Node.js 20.x or higher
- pnpm 9.x (recommended) or npm 10.x
- Windows 10+, macOS 11+, or Linux

### Installation

#### From Source

```bash
# Clone the repository
git clone https://github.com/localhub/localhub.git
cd localhub

# Install dependencies
pnpm install

# Start development server
pnpm dev
```

#### From Release (Coming Soon)

Download the latest release for your platform from the [Releases](https://github.com/localhub/localhub/releases) page.

| Platform | File | Architecture |
|----------|------|--------------|
| Windows | `LocalHub-Setup-{version}.exe` | x64, ARM64 |
| macOS | `LocalHub-{version}.dmg` | Universal (x64 + ARM) |
| Linux | `LocalHub-{version}.AppImage` | x64 |

### First Launch

1. Launch LocalHub
2. Click **"Add Project"** in the sidebar
3. Select your project folder
4. LocalHub auto-detects the framework
5. Click **"Run"** on your project card
6. Preview opens automatically

That's it. No configuration. No setup wizards.

---

## Screenshots

> Screenshots will be available once the first beta is released.

```
┌─────────────────────────────────────────────────────────────┐
│  LocalHub                                                    │
├──────────────┬──────────────────────────────────────────────┤
│              │                                              │
│  🔍 Search   │   ┌─────────────────────────────────────┐   │
│              │   │  Project: MyApp                     │   │
│  + Add       │   │  Framework: Next.js 14              │   │
│              │   │  Status: ● Running                   │   │
│  Projects    │   │  Port: 3000                          │   │
│  ─────────   │   │  URL: http://localhost:3000         │   │
│  ▸ MyApp     │   └─────────────────────────────────────┘   │
│  ○ Blog      │                                              │
│  ○ Dashboard │   ┌─────────────────────────────────────┐   │
│              │   │  Preview                    [Open ↗] │   │
│              │   │  ┌───────────────────────────────┐   │   │
│              │   │  │                               │   │   │
│              │   │  │      [Embedded Preview]      │   │   │
│              │   │  │                               │   │   │
│              │   │  └───────────────────────────────┘   │   │
│              │   └─────────────────────────────────────┘   │
│              │                                              │
│              │   ┌─────────────────────────────────────┐   │
│              │   │  Terminal                     [Clear]│   │
│              │   │  ─────────────────────────────────  │   │
│              │   │  ▲ Starting dev server...           │   │
│              │   │  ✓ Ready on http://localhost:3000   │   │
│              │   │  ◉ Compiled successfully           │   │
│              │   └─────────────────────────────────────┘   │
├──────────────┴──────────────────────────────────────────────┤
│  Focus Mode: ON    │    Auto-Stop: ON    │    v1.0.0-beta  │
└─────────────────────────────────────────────────────────────┘
```

---

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────┐
│                      LocalHub Application                    │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  ┌─────────────────────┐    ┌─────────────────────────┐    │
│  │   Renderer Process  │◄──►│     Main Process        │    │
│  │   (React Frontend)  │    │   (Node.js + Electron)  │    │
│  │                     │    │                         │    │
│  │  ┌───────────────┐  │    │  ┌─────────────────┐   │    │
│  │  │   UI Layer    │  │    │  │ Process Manager │   │    │
│  │  │  (Tailwind)   │  │    │  │                 │   │    │
│  │  └───────────────┘  │    │  │ • spawn()       │   │    │
│  │  ┌───────────────┐  │    │  │ • kill()        │   │    │
│  │  │   Zustand     │  │    │  │ • restart()    │   │    │
│  │  │   Store       │  │    │  │ • monitor()    │   │    │
│  │  └───────────────┘  │    │  └─────────────────┘   │    │
│  │  ┌───────────────┐  │    │  ┌─────────────────┐   │    │
│  │  │   IPC Client │  │    │  │  Port Manager   │   │    │
│  │  └───────────────┘  │    │  │                 │   │    │
│  │                     │    │  │ • detect()      │   │    │
│  └─────────────────────┘    │  │ • reserve()     │   │    │
│                             │  │ • release()     │   │    │
│                             │  └─────────────────┘   │    │
│                             │  ┌─────────────────┐   │    │
│                             │  │ Framework       │   │    │
│                             │  │ Detector        │   │    │
│                             │  │                 │   │    │
│                             │  │ • parse()       │   │    │
│                             │  │ • infer()       │   │    │
│                             │  └─────────────────┘   │    │
│                             │  ┌─────────────────┐   │    │
│                             │  │ Log Streamer     │   │    │
│                             │  └─────────────────┘   │    │
│                             └─────────────────────────┘    │
│                                     │                       │
│                           IPC Bridge (contextBridge)         │
│                                     │                       │
└─────────────────────────────────────────────────────────────┘
```

For detailed architecture documentation, see [ARCHITECTURE.md](docs/architecture/ARCHITECTURE.md).

---

## Technology Stack

| Layer | Technology | Version | Purpose |
|-------|------------|---------|---------|
| **Desktop Runtime** | Electron | 32.x | Cross-platform desktop app |
| **Frontend Framework** | React | 18.x | UI rendering |
| **Language** | TypeScript | 5.5.x | Type-safe development |
| **Styling** | Tailwind CSS | 3.4.x | Utility-first CSS |
| **UI Components** | shadcn/ui | latest | Accessible components |
| **State Management** | Zustand | 5.x | Lightweight state |
| **Animation** | Framer Motion | 11.x | Smooth animations |
| **Icons** | Lucide React | latest | Consistent iconography |
| **Build Tool** | Vite | 6.x | Fast HMR and builds |
| **Package Manager** | pnpm | 9.x | Fast, disk-efficient |
| **Monorepo** | Turborepo | 2.x | Build orchestration |

---

## Project Structure

```
localhub/
├── apps/
│   └── desktop/                    # Electron desktop application
│       ├── src/
│       │   ├── main/              # Main process (Node.js)
│       │   │   ├── index.ts      # Entry point
│       │   │   ├── ipc/          # IPC handlers
│       │   │   ├── services/     # Business logic
│       │   │   │   ├── process-manager/
│       │   │   │   ├── framework-detector/
│       │   │   │   ├── port-manager/
│       │   │   │   └── log-streamer/
│       │   │   └── utils/
│       │   ├── preload/          # Preload scripts
│       │   │   └── index.ts      # Context bridge
│       │   └── renderer/         # React frontend
│       │       ├── components/   # UI components
│       │       ├── hooks/        # Custom React hooks
│       │       ├── stores/       # Zustand stores
│       │       ├── types/        # TypeScript types
│       │       ├── lib/           # Utilities
│       │       ├── App.tsx
│       │       └── main.tsx
│       ├── electron.vite.config.ts
│       ├── package.json
│       └── tsconfig.json
├── docs/                          # Documentation
│   ├── architecture/
│   ├── technical/
│   └── assets/
├── packages/                      # Shared packages (future)
├── pnpm-workspace.yaml
├── turbo.json
├── package.json
├── README.md
├── LICENSE
└── CONTRIBUTING.md
```

---

## Performance Targets

| Metric | Target | Current |
|--------|--------|---------|
| Cold Start | < 1 second | - |
| Project Switch | < 500ms | - |
| Memory (Idle) | < 150MB | - |
| Memory (1 Project) | < 300MB | - |
| Binary Size | < 120MB | - |

---

## Configuration

LocalHub is zero-config by default, but supports customization via `localhub.config.json`:

```json
{
  "theme": "dark",
  "focusMode": true,
  "autoStop": true,
  "defaultBrowser": "system",
  "projectsDirectory": "~/projects",
  "portRange": {
    "min": 3000,
    "max": 9999
  }
}
```

---

## Documentation

| Document | Description |
|----------|-------------|
| [README.md](README.md) | This file - project overview |
| [ARCHITECTURE.md](docs/architecture/ARCHITECTURE.md) | System architecture and design |
| [TECHNICAL_SPEC.md](docs/technical/TECHNICAL_SPECIFICATION.md) | Technical specifications |
| [DESIGN_SYSTEM.md](docs/design/DESIGN_SYSTEM.md) | UI/UX design system |
| [API_REFERENCE.md](docs/api/API_REFERENCE.md) | IPC and plugin API reference |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Contribution guidelines |
| [ROADMAP.md](docs/roadmap/ROADMAP.md) | Project roadmap |
| [VISION.md](docs/about/VISION.md) | Project vision and philosophy |
| [SECURITY.md](SECURITY.md) | Security considerations |

---

## Contributing

We welcome contributions! Please read our [Contributing Guide](CONTRIBUTING.md) before submitting PRs.

**Development Setup:**

```bash
# Fork and clone
git clone https://github.com/YOUR_USERNAME/localhub.git
cd localhub

# Install dependencies
pnpm install

# Start development
pnpm dev

# Build for production
pnpm build
```

**Guidelines:**

- Follow [Conventional Commits](https://www.conventionalcommits.org/)
- Write tests for new features
- Update documentation accordingly
- Ensure linting passes (`pnpm lint`)

---

## Roadmap

| Version | Target | Milestones |
|---------|--------|------------|
| **v1.0.0** | MVP | Basic project management, Focus Mode, embedded preview |
| **v1.1.0** | Focus Mode+ | Enhanced port management, log search |
| **v1.2.0** | Multi-Project | Parallel project execution |
| **v2.0.0** | Plugin System | Public plugin API, plugin marketplace |
| **v2.1.0** | Git Integration | Branch indicator, commit status |
| **v3.0.0** | Remote SSH | SSH project support, cloud sync |

See [ROADMAP.md](docs/roadmap/ROADMAP.md) for detailed timeline.

---

## Community

- 📖 [Documentation](https://localhub.dev/docs)
- 💬 [Discord](https://discord.gg/localhub)
- 🐦 [Twitter](https://twitter.com/localhub)
- 🐛 [Issue Tracker](https://github.com/localhub/localhub/issues)

---

## License

LocalHub is open-source software under the [MIT License](LICENSE).

```
MIT License

Copyright (c) 2024 LocalHub Contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

## Acknowledgments

Built with love for the developer community. Inspired by [Spotify](https://spotify.com), [Discord](https://discord.com), and [Linear](https://linear.app).

Special thanks to:
- [Electron](https://electronjs.org/) team
- [Vercel](https://vercel.com) for Next.js
- [shadcn](https://twitter.com/shadcn) for the UI components
- The open-source community

---

<div align="center">

**Made with ⚡ by developers, for developers**

[Back to top ↑](#localhub)

</div>
