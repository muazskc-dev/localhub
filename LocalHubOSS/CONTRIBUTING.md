# Contributing to LocalHub

Thank you for your interest in contributing to LocalHub! This document provides guidelines and instructions for contributing.

---

## Table of Contents

1. [Getting Started](#getting-started)
2. [Development Setup](#development-setup)
3. [Code Standards](#code-standards)
4. [Git Workflow](#git-workflow)
5. [Pull Request Process](#pull-request-process)
6. [Testing](#testing)

---

## Getting Started

### Prerequisites

- Node.js 20.x or higher
- pnpm 9.x
- Git 2.x
- A code editor (VS Code recommended)

### Repository Structure

```
localhub/
├── apps/
│   └── desktop/           # Electron application
├── docs/                  # Documentation
├── packages/              # Shared packages
├── scripts/               # Build scripts
└── ...
```

---

## Development Setup

### 1. Fork and Clone

```bash
# Fork on GitHub, then clone your fork
git clone https://github.com/YOUR_USERNAME/localhub.git
cd localhub
```

### 2. Install Dependencies

```bash
# Install pnpm if not already
npm install -g pnpm@9

# Install all dependencies
pnpm install
```

### 3. Start Development

```bash
# Start the application in development mode
pnpm dev
```

### 4. Verify Installation

If everything is set up correctly, you should see the LocalHub window launch with the development server running.

---

## Code Standards

### TypeScript

We use TypeScript for type safety:

```typescript
// ✅ Good: Explicit types
function getProject(id: string): Promise<Project | null> {
    return projectStore.get(id);
}

// ❌ Bad: Implicit any
function getProject(id) {
    return projectStore.get(id);
}
```

### Naming Conventions

| Type | Convention | Example |
|------|------------|---------|
| Variables | camelCase | `projectPath`, `isRunning` |
| Functions | camelCase | `startProcess()` |
| Classes | PascalCase | `ProcessManager` |
| Interfaces | PascalCase | `Project`, `ProcessState` |
| Constants | UPPER_SNAKE | `MAX_LOG_ENTRIES` |
| Files | kebab-case | `process-manager.ts` |

### Component Structure

```typescript
// components/Button.tsx
import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
    variant?: 'primary' | 'secondary' | 'ghost';
    size?: 'sm' | 'md' | 'lg';
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
    ({ className, variant = 'primary', size = 'md', ...props }, ref) => {
        return (
            <button
                ref={ref}
                className={cn(
                    'inline-flex items-center justify-center font-medium',
                    'transition-colors duration-150',
                    variantStyles[variant],
                    sizeStyles[size],
                    className
                )}
                {...props}
            />
        );
    }
);

Button.displayName = 'Button';
```

---

## Git Workflow

### Branch Naming

```
feature/description      # New features
fix/description         # Bug fixes
docs/description        # Documentation
refactor/description    # Code refactoring
test/description        # Tests
chore/description       # Maintenance
```

### Commit Messages

We follow [Conventional Commits](https://www.conventionalcommits.org/):

```
feat: add Focus Mode toggle
fix: resolve port conflict detection
docs: update README installation steps
refactor: extract process manager to separate module
test: add framework detection unit tests
chore: update dependencies
```

### Commit Message Format

```
<type>(<scope>): <description>

[optional body]

[optional footer]
```

**Types:**
- `feat` - New feature
- `fix` - Bug fix
- `docs` - Documentation
- `style` - Formatting (no code change)
- `refactor` - Code refactoring
- `test` - Adding tests
- `chore` - Maintenance

**Examples:**

```bash
# Feature
git commit -m "feat(process): add automatic port detection"

# Bug fix
git commit -m "fix(ui): correct project status indicator color"

# With body
git commit -m "feat(preview): add embedded browser preview

- Add iframe component for localhost URLs
- Support automatic URL detection from logs
- Add open in external browser option"
```

---

## Pull Request Process

### 1. Create a Branch

```bash
git checkout -b feature/my-feature
```

### 2. Make Your Changes

- Write code following our standards
- Add tests for new functionality
- Update documentation as needed

### 3. Commit Your Changes

```bash
git add .
git commit -m "feat: add new feature"
```

### 4. Push to Your Fork

```bash
git push origin feature/my-feature
```

### 5. Open a Pull Request

1. Go to the [LocalHub repository](https://github.com/localhub/localhub)
2. Click "New Pull Request"
3. Select your branch
4. Fill in the PR template:

```markdown
## Description
Brief description of changes

## Type of Change
- [ ] Bug fix
- [ ] New feature
- [ ] Breaking change
- [ ] Documentation update

## Testing
How was this tested?

## Checklist
- [ ] Code follows style guidelines
- [ ] Self-review completed
- [ ] Comments added for complex code
- [ ] Documentation updated
- [ ] Tests added/updated
- [ ] No new warnings or errors
```

### PR Review Process

1. Automated checks must pass (lint, tests, build)
2. At least one maintainer review required
3. Address review feedback
4. Squash commits if requested

---

## Testing

### Run Tests

```bash
# Run all tests
pnpm test

# Run with coverage
pnpm test:coverage

# Run specific package
pnpm --filter desktop test

# Watch mode
pnpm test:watch
```

### Write Tests

```typescript
// services/framework-detector/detector.test.ts
import { describe, it, expect, vi } from 'vitest';
import { FrameworkDetector } from './detector';
import fs from 'fs/promises';

vi.mock('fs/promises');

describe('FrameworkDetector', () => {
    const detector = new FrameworkDetector();

    describe('detectFramework', () => {
        it('should detect Next.js from next.config.js', async () => {
            vi.mocked(fs.access).mockResolvedValue(undefined);

            const result = await detector.detectFramework('/path/to/project');

            expect(result.framework).toBe('Next.js');
            expect(result.defaultPort).toBe(3000);
        });
    });
});
```

### Test Coverage Requirements

| Type | Minimum |
|------|---------|
| Unit tests | 80% |
| Integration tests | 60% |
| Critical paths | 100% |

---

## Questions?

- Open an [issue](https://github.com/localhub/localhub/issues)
- Join our [Discord](https://discord.gg/localhub)

Thank you for contributing! 🎉
