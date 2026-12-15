# LocalHub Roadmap

> **Planned features and version timeline**

---

## Overview

LocalHub follows a phased development approach, starting with a minimal viable product and iterating based on user feedback.

---

## Version Timeline

```
2024
├── v1.0.0 - MVP (Q3)
├── v1.1.0 - Focus Mode+ (Q4)
└── v1.2.0 - Multi-Project (Q4)

2025
├── v1.3.0 - Enhanced UI (Q1)
├── v2.0.0 - Plugin System (Q2)
├── v2.1.0 - Git Integration (Q3)
└── v2.2.0 - Themes & Customization (Q4)

2026+
├── v3.0.0 - Remote Projects (Q1)
└── ...
```

---

## v1.0.0 - MVP

**Target:** Q3 2024

### Core Features

- [x] Project registration (add/remove)
- [x] Framework auto-detection
- [x] One-click project launch
- [x] Process start/stop/restart
- [x] Automatic port detection
- [x] Live log streaming
- [x] Embedded preview (iframe)
- [x] Focus Mode (single project)
- [x] Dark theme UI
- [x] Settings persistence

### Framework Support

- [x] React
- [x] Next.js
- [x] Vue
- [x] Vite
- [x] Flutter Web
- [x] Node.js (Express/Fastify)

---

## v1.1.0 - Focus Mode+

**Target:** Q4 2024

### Enhanced Features

- [ ] **Log Search** - Search within terminal logs
- [ ] **Log Filtering** - Filter by level (info, warn, error)
- [ ] **Log Export** - Export logs to file
- [ ] **Auto-scroll Toggle** - Manual control over log scrolling
- [ ] **Port Memory** - Remember port per project
- [ ] **Quick Actions** - Keyboard shortcuts

### UI Improvements

- [ ] Better empty states
- [ ] Loading skeletons
- [ ] Status notifications
- [ ] Keyboard navigation

### Bug Fixes

- Process crash detection
- Port conflict resolution edge cases
- Memory leak prevention

---

## v1.2.0 - Multi-Project Mode

**Target:** Q4 2024

### New Feature

- [ ] **Multi-Project Mode** - Run multiple projects simultaneously
- [ ] Project tabs
- [ ] Independent log panels
- [ ] Parallel preview windows
- [ ] Mode toggle (Focus/Multi)

### Improvements

- [ ] Project groups/folders
- [ ] Drag-and-drop reordering
- [ ] Batch operations (start all, stop all)

---

## v2.0.0 - Plugin System

**Target:** Q2 2025

### Core Plugin Infrastructure

- [ ] Plugin manifest schema
- [ ] Plugin API surface
- [ ] Sandbox execution
- [ ] Plugin manager UI

### Plugin Types

- [ ] **Framework Plugins** - Add support for Django, Rails, Laravel
- [ ] **Integration Plugins** - Docker, Kubernetes
- [ ] **Tool Plugins** - Custom linters, formatters

### Developer Experience

- [ ] Plugin SDK documentation
- [ ] Plugin templates
- [ ] Local plugin testing

---

## v2.1.0 - Git Integration

**Target:** Q3 2025

### Git Features

- [ ] **Branch Indicator** - Show current branch in project card
- [ ] **Git Status** - Dirty/clean indicator
- [ ] **Quick Actions** - Git fetch, pull, checkout
- [ ] **Commit Notifications** - Uncommitted changes warning

### Integration

- [ ] VS Code launcher
- [ ] Terminal launcher
- [ ] Git GUI launcher integration

---

## v2.2.0 - Themes & Customization

**Target:** Q4 2025

### Theme System

- [ ] Light theme
- [ ] System theme sync
- [ ] Custom accent colors
- [ ] Theme import/export

### Customization

- [ ] Layout customization
- [ ] Font size adjustment
- [ ] Panel resize/move
- [ ] Keyboard shortcut customization

---

## v3.0.0 - Remote Projects

**Target:** Q1 2026

### Remote Features

- [ ] **SSH Project Support** - Connect to remote servers
- [ ] **Project Sync** - Keep local project list in sync
- [ ] **Remote Preview** - Tunnel local URLs
- [ ] **Remote Process Control** - Start/stop remote servers

### Cloud Integration

- [ ] SSH key management
- [ ] Cloud provider presets
- [ ] Connection profiles

---

## Future Ideas

These are ideas we're considering for future versions:

- **Project Templates** - Create projects from templates
- **Team Sharing** - Share project configs with team
- **Cloud Sync** - Sync settings across devices
- **Mobile Companion** - Control projects from phone
- **AI Assistance** - Smart suggestions (opt-in)

---

## Backlog

Lower priority items not yet scheduled:

- Custom dev server commands
- Environment variable management
- Project dependencies visualization
- Performance profiling integration
- Debugger integration

---

## Feedback

We'd love to hear your thoughts! 

- [Feature Requests](https://github.com/localhub/localhub/discussions)
- [Issue Tracker](https://github.com/localhub/localhub/issues)
- [Discord Community](https://discord.gg/localhub)

---

*Last updated: 2024*
