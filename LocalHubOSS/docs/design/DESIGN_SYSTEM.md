# LocalHub Design System

> **Comprehensive UI/UX design specifications for LocalHub v1.0.0**

---

## Table of Contents

1. [Design Philosophy](#design-philosophy)
2. [Color System](#color-system)
3. [Typography](#typography)
4. [Spacing & Layout](#spacing--layout)
5. [Components](#components)
6. [Animations](#animations)
7. [Icons](#icons)
8. [Responsive Design](#responsive-design)

---

## Design Philosophy

LocalHub's design is built on three core principles:

### 1. Focus Over Feature

The interface exists to serve one purpose: managing local development projects. Every element either contributes to that goal or is removed.

### 2. Calm Technology

Inspired by Mark Weiser's concept, LocalHub stays out of your way. It doesn't demand attention unless action is needed.

### 3. Developer-First Aesthetics

Dark mode by default. High contrast for readability. Information density without clutter. Like VS Code meets Spotify.

### Visual Identity

```
┌─────────────────────────────────────────────────────────────┐
│  LOCALHUB VISUAL DNA                                         │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  Primary Background    ████████   #000000  AMOLED Black    │
│  Secondary Background  ████████   #0A0A0A  Elevated Surfaces │
│  Tertiary Background  ████████   #141414  Cards, Panels   │
│  Border               ████████   #1F1F1F  Subtle Dividers │
│  Text Primary         ████████   #FFFFFF  Headlines        │
│  Text Secondary       ████████   #A1A1A6  Body Text        │
│  Text Muted           ████████   #52525B  Captions         │
│  Accent Primary       ████████   #6366F1  Indigo-500      │
│  Accent Hover         ████████   #818CF8  Indigo-400       │
│  Success              ████████   #22C55E  Green-500        │
│  Warning              ████████   #F59E0B  Amber-500        │
│  Error                ████████   #EF4444  Red-500          │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

---

## Color System

### Color Palette

```css
/* ============================================
   LOCALHUB COLOR TOKENS
   ============================================ */

/* === Background Colors === */
/* Primary - AMOLED Black */
--color-bg-primary: #000000;
--color-bg-primary-rgb: 0, 0, 0;

/* Secondary - Elevated surfaces */
--color-bg-secondary: #0A0A0A;
--color-bg-secondary-rgb: 10, 10, 10;

/* Tertiary - Cards, panels */
--color-bg-tertiary: #141414;
--color-bg-tertiary-rgb: 20, 20, 20;

/* Quaternary - Hover states */
--color-bg-quaternary: #1F1F1F;
--color-bg-quaternary-rgb: 31, 31, 31;

/* === Border Colors === */
--color-border: #1F1F1F;
--color-border-hover: #2E2E2E;
--color-border-focus: #6366F1;

/* === Text Colors === */
--color-text-primary: #FFFFFF;
--color-text-secondary: #A1A1A6;
--color-text-muted: #52525B;
--color-text-disabled: #3F3F46;

/* === Accent Colors === */
--color-accent: #6366F1;
--color-accent-hover: #818CF8;
--color-accent-active: #4F46E5;
--color-accent-muted: rgba(99, 102, 241, 0.15);

/* === Semantic Colors === */
--color-success: #22C55E;
--color-success-muted: rgba(34, 197, 94, 0.15);
--color-warning: #F59E0B;
--color-warning-muted: rgba(245, 158, 11, 0.15);
--color-error: #EF4444;
--color-error-muted: rgba(239, 68, 68, 0.15);
--color-info: #3B82F6;
--color-info-muted: rgba(59, 130, 246, 0.15);

/* === Framework Colors === */
--color-react: #61DAFB;
--color-nextjs: #FFFFFF;
--color-vue: #4FC08D;
--color-vite: #646CFF;
--color-flutter: #02569B;
--color-node: #339933;
```

### Glassmorphism Effects

```css
/* ============================================
   GLASSMORPHISM TOKENS
   ============================================ */

/* === Glass Surface === */
.glass {
    background: rgba(20, 20, 20, 0.8);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    border: 1px solid rgba(255, 255, 255, 0.05);
}

/* === Glass Variants === */
.glass-hover:hover {
    background: rgba(31, 31, 31, 0.9);
    border-color: rgba(255, 255, 255, 0.08);
}

.glass-active {
    background: rgba(99, 102, 241, 0.1);
    border-color: rgba(99, 102, 241, 0.3);
}

/* === Glow Effects === */
.glow-accent {
    box-shadow: 0 0 20px rgba(99, 102, 241, 0.3);
}

.glow-success {
    box-shadow: 0 0 20px rgba(34, 197, 94, 0.3);
}

.glow-error {
    box-shadow: 0 0 20px rgba(239, 68, 68, 0.3);
}

/* === Gradients === */
.gradient-surface {
    background: linear-gradient(
        135deg,
        rgba(99, 102, 241, 0.05) 0%,
        rgba(20, 20, 20, 1) 50%,
        rgba(139, 92, 246, 0.05) 100%
    );
}

.gradient-accent {
    background: linear-gradient(135deg, #6366F1, #8B5CF6);
}
```

### Dark Theme Implementation

```css
/* ============================================
   THEME IMPLEMENTATION
   ============================================ */

:root {
    /* Background */
    --background: var(--color-bg-primary);
    --background-secondary: var(--color-bg-secondary);
    --background-tertiary: var(--color-bg-tertiary);

    /* Foreground */
    --foreground: var(--color-text-primary);

    /* Card */
    --card: var(--color-bg-tertiary);
    --card-hover: var(--color-bg-quaternary);

    /* Border */
    --border: var(--color-border);
    --border-hover: var(--color-border-hover);

    /* Input */
    --input: var(--color-bg-tertiary);
    --input-border: var(--color-border);

    /* Primary */
    --primary: var(--color-accent);
    --primary-foreground: #FFFFFF;

    /* Secondary */
    --secondary: var(--color-bg-quaternary);
    --secondary-foreground: var(--color-text-primary);

    /* Muted */
    --muted: var(--color-bg-secondary);
    --muted-foreground: var(--color-text-muted);

    /* Accent */
    --accent: var(--color-bg-quaternary);
    --accent-foreground: var(--color-text-primary);

    /* Destructive */
    --destructive: var(--color-error);
    --destructive-foreground: #FFFFFF;

    /* Ring */
    --ring: var(--color-accent);

    /* Radius */
    --radius: 0.5rem;
}
```

---

## Typography

### Font Stack

```css
/* ============================================
   TYPOGRAPHY SYSTEM
   ============================================ */

/* === Font Families === */
--font-sans: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
--font-mono: 'JetBrains Mono', 'Fira Code', 'SF Mono', Consolas, monospace;

/* === Font Weights === */
--font-thin: 100;
--font-light: 300;
--font-normal: 400;
--font-medium: 500;
--font-semibold: 600;
--font-bold: 700;
--font-extrabold: 800;

/* === Font Sizes (Tailwind Scale) === */
--text-xs: 0.75rem;      /* 12px - Labels, timestamps */
--text-sm: 0.875rem;     /* 14px - Secondary text */
--text-base: 1rem;       /* 16px - Body text */
--text-lg: 1.125rem;     /* 18px - Subheadings */
--text-xl: 1.25rem;      /* 20px - Section titles */
--text-2xl: 1.5rem;      /* 24px - Page titles */
--text-3xl: 1.875rem;    /* 30px - Hero headlines */

/* === Line Heights === */
--leading-none: 1;
--leading-tight: 1.25;
--leading-snug: 1.375;
--leading-normal: 1.5;
--leading-relaxed: 1.625;

/* === Letter Spacing === */
--tracking-tighter: -0.05em;
--tracking-tight: -0.025em;
--tracking-normal: 0em;
--tracking-wide: 0.025em;
--tracking-wider: 0.05em;
```

### Type Scale

```css
/* ============================================
   TYPE SCALE SPECIFICATIONS
   ============================================ */

/* === Display - Hero sections === */
.text-display {
    font-family: var(--font-sans);
    font-size: var(--text-3xl);
    font-weight: var(--font-bold);
    line-height: var(--leading-none);
    letter-spacing: var(--tracking-tight);
}

/* === Title - Page headings === */
.text-title {
    font-family: var(--font-sans);
    font-size: var(--text-2xl);
    font-weight: var(--font-semibold);
    line-height: var(--leading-tight);
    letter-spacing: var(--tracking-tight);
}

/* === Heading - Section titles === */
.text-heading {
    font-family: var(--font-sans);
    font-size: var(--text-xl);
    font-weight: var(--font-semibold);
    line-height: var(--leading-snug);
}

/* === Subheading === */
.text-subheading {
    font-family: var(--font-sans);
    font-size: var(--text-lg);
    font-weight: var(--font-medium);
    line-height: var(--leading-snug);
}

/* === Body - Paragraphs === */
.text-body {
    font-family: var(--font-sans);
    font-size: var(--text-base);
    font-weight: var(--font-normal);
    line-height: var(--leading-normal);
}

/* === Small - Supporting text === */
.text-small {
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    font-weight: var(--font-normal);
    line-height: var(--leading-normal);
}

/* === Caption - Labels, metadata === */
.text-caption {
    font-family: var(--font-sans);
    font-size: var(--text-xs);
    font-weight: var(--font-medium);
    line-height: var(--leading-normal);
    letter-spacing: var(--tracking-wide);
    text-transform: uppercase;
}

/* === Code - Terminal, logs === */
.text-code {
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    font-weight: var(--font-normal);
    line-height: var(--leading-relaxed);
}
```

### Text Color Utility Classes

```css
/* Primary text - Main content */
.text-primary {
    color: var(--color-text-primary);
}

/* Secondary text - Body copy */
.text-secondary {
    color: var(--color-text-secondary);
}

/* Muted text - Timestamps, hints */
.text-muted {
    color: var(--color-text-muted);
}

/* Accent text - Links, highlights */
.text-accent {
    color: var(--color-accent);
}

/* Semantic colors */
.text-success {
    color: var(--color-success);
}

.text-warning {
    color: var(--color-warning);
}

.text-error {
    color: var(--color-error);
}
```

---

## Spacing & Layout

### Spacing Scale

```css
/* ============================================
   SPACING SYSTEM
   Base unit: 4px
   ============================================ */

--space-0: 0;
--space-1: 0.25rem;   /* 4px */
--space-2: 0.5rem;    /* 8px */
--space-3: 0.75rem;   /* 12px */
--space-4: 1rem;      /* 16px */
--space-5: 1.25rem;   /* 20px */
--space-6: 1.5rem;    /* 24px */
--space-8: 2rem;      /* 32px */
--space-10: 2.5rem;   /* 40px */
--space-12: 3rem;     /* 48px */
--space-16: 4rem;     /* 64px */
--space-20: 5rem;     /* 80px */
--space-24: 6rem;     /* 96px */

/* === Layout Constants === */
--sidebar-width: 280px;
--sidebar-collapsed-width: 64px;
--header-height: 48px;
--statusbar-height: 32px;
--card-min-height: 72px;
--preview-min-height: 400px;
```

### Border Radius

```css
/* ============================================
   BORDER RADIUS SYSTEM
   ============================================ */

/* === Radius Scale === */
--radius-none: 0;
--radius-sm: 0.25rem;    /* 4px - Buttons, inputs */
--radius-md: 0.5rem;     /* 8px - Cards */
--radius-lg: 0.75rem;    /* 12px - Panels */
--radius-xl: 1rem;       /* 16px - Modals */
--radius-2xl: 1.5rem;    /* 24px - Large containers */
--radius-full: 9999px;    /* Pills, avatars */

/* === Component-Specific === */
--radius-button: var(--radius-sm);
--radius-input: var(--radius-sm);
--radius-card: var(--radius-md);
--radius-panel: var(--radius-lg);
--radius-modal: var(--radius-xl);
--radius-badge: var(--radius-full);
--radius-avatar: var(--radius-full);
```

### Layout Structure

```
┌─────────────────────────────────────────────────────────────┐
│  APPLICATION LAYOUT                                          │
├───────────────┬─────────────────────────────────────────────┤
│               │                                              │
│   SIDEBAR     │              MAIN CONTENT                    │
│               │                                              │
│   Width: 280px│   ┌─────────────────────────────────────┐   │
│               │   │  PROJECT DETAILS                    │   │
│   ┌─────────┐ │   │  - Project name, framework icon     │   │
│   │ Logo    │ │   │  - Status indicator                │   │
│   └─────────┘ │   │  - Port, URL info                  │   │
│               │   └─────────────────────────────────────┘   │
│   ┌─────────┐ │   ┌─────────────────────────────────────┐   │
│   │ Search  │ │   │  PREVIEW PANE                       │   │
│   └─────────┘ │   │  - Embedded iframe                  │   │
│               │   │  - Open in browser button           │   │
│   ┌─────────┐ │   └─────────────────────────────────────┘   │
│   │ Projects│ │   ┌─────────────────────────────────────┐   │
│   │ List    │ │   │  TERMINAL LOGS                      │   │
│   │         │ │   │  - Live stdout/stderr               │   │
│   │         │ │   │  - Colored output                   │   │
│   └─────────┘ │   └─────────────────────────────────────┘   │
│               │                                              │
├───────────────┴─────────────────────────────────────────────┤
│  STATUS BAR - Height: 32px                                   │
│  Focus Mode: ON  │  Auto-Stop: ON  │  v1.0.0-beta           │
└─────────────────────────────────────────────────────────────┘
```

### Grid System

```css
/* ============================================
   GRID SYSTEM
   ============================================ */

/* === Flex Utilities === */
.flex { display: flex; }
.flex-col { flex-direction: column; }
.flex-wrap { flex-wrap: wrap; }
.items-center { align-items: center; }
.items-start { align-items: flex-start; }
.items-end { align-items: flex-end; }
.justify-center { justify-content: center; }
.justify-between { justify-content: space-between; }
.justify-end { justify-content: flex-end; }
.gap-1 { gap: var(--space-1); }
.gap-2 { gap: var(--space-2); }
.gap-3 { gap: var(--space-3); }
.gap-4 { gap: var(--space-4); }
.gap-6 { gap: var(--space-6); }
.gap-8 { gap: var(--space-8); }

/* === FlexGrow === */
.flex-1 { flex: 1 1 0%; }
.flex-auto { flex: 1 1 auto; }
.flex-none { flex: none; }
.flex-shrink-0 { flex-shrink: 0; }

/* === Grid === */
.grid { display: grid; }
.grid-cols-1 { grid-template-columns: repeat(1, minmax(0, 1fr)); }
.grid-cols-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.grid-cols-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.grid-cols-4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
```

---

## Components

### Button

```tsx
// components/ui/button.tsx
import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';
import { Loader2 } from 'lucide-react';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
    variant?: 'primary' | 'secondary' | 'ghost' | 'destructive' | 'outline';
    size?: 'sm' | 'md' | 'lg' | 'icon';
    isLoading?: boolean;
}

const variants = {
    primary: `
        bg-[var(--color-accent)] text-white
        hover:bg-[var(--color-accent-hover)]
        active:bg-[var(--color-accent-active)]
        disabled:opacity-50 disabled:cursor-not-allowed
    `,
    secondary: `
        bg-[var(--color-bg-tertiary)] text-[var(--color-text-primary)]
        hover:bg-[var(--color-bg-quaternary)]
        border border-[var(--color-border)]
    `,
    ghost: `
        bg-transparent text-[var(--color-text-secondary)]
        hover:bg-[var(--color-bg-tertiary)] hover:text-[var(--color-text-primary)]
    `,
    destructive: `
        bg-[var(--color-error)] text-white
        hover:bg-[var(--color-error)]/90
    `,
    outline: `
        bg-transparent border border-[var(--color-border)]
        text-[var(--color-text-primary)]
        hover:bg-[var(--color-bg-tertiary)]
    `,
};

const sizes = {
    sm: 'h-8 px-3 text-xs rounded-[var(--radius-sm)]',
    md: 'h-10 px-4 text-sm rounded-[var(--radius-sm)]',
    lg: 'h-12 px-6 text-base rounded-[var(--radius-md)]',
    icon: 'h-10 w-10 rounded-[var(--radius-sm)]',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
    ({ className, variant = 'primary', size = 'md', isLoading, disabled, children, ...props }, ref) => {
        return (
            <button
                ref={ref}
                className={cn(
                    'inline-flex items-center justify-center font-medium',
                    'transition-colors duration-150',
                    'focus-visible:outline-none focus-visible:ring-2',
                    'focus-visible:ring-[var(--ring)] focus-visible:ring-offset-2',
                    'focus-visible:ring-offset-[var(--color-bg-primary)]',
                    variants[variant],
                    sizes[size],
                    className
                )}
                disabled={disabled || isLoading}
                {...props}
            >
                {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {children}
            </button>
        );
    }
);

Button.displayName = 'Button';
```

### Project Card

```tsx
// components/projects/ProjectCard.tsx
import { motion } from 'framer-motion';
import { Play, Square, ExternalLink, MoreVertical } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';

interface ProjectCardProps {
    project: {
        id: string;
        name: string;
        framework: string;
        status: 'running' | 'stopped' | 'starting';
        port?: number;
    };
    onRun: () => void;
    onStop: () => void;
    onOpen: () => void;
    isSelected: boolean;
}

const frameworkIcons: Record<string, string> = {
    'React': '⚛️',
    'Next.js': '▲',
    'Vue': '💚',
    'Vite': '⚡',
    'Flutter': '🔥',
    'Node.js': '🟢',
};

export function ProjectCard({ project, onRun, onStop, onOpen, isSelected }: ProjectCardProps) {
    return (
        <motion.div
            layout
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className={cn(
                'group relative rounded-[var(--radius-md)] p-4',
                'bg-[var(--color-bg-tertiary)]',
                'border border-[var(--color-border)]',
                'transition-all duration-150',
                'hover:border-[var(--color-border-hover)]',
                isSelected && 'border-[var(--color-accent)] bg-[var(--color-accent-muted)]'
            )}
        >
            {/* Status indicator */}
            <div className="absolute top-4 right-4">
                <Badge
                    variant={project.status === 'running' ? 'success' : 'secondary'}
                    className="flex items-center gap-1"
                >
                    <span
                        className={cn(
                            'h-2 w-2 rounded-full',
                            project.status === 'running' ? 'bg-[var(--color-success)]' : 'bg-[var(--color-text-muted)]'
                        )}
                    />
                    {project.status === 'running' ? 'Running' : 'Stopped'}
                </Badge>
            </div>

            {/* Framework icon */}
            <div className="mb-3 flex items-center gap-2">
                <span className="text-xl">{frameworkIcons[project.framework] || '📁'}</span>
                <span className="text-sm text-[var(--color-text-muted)]">{project.framework}</span>
            </div>

            {/* Project name */}
            <h3 className="mb-2 text-lg font-semibold text-[var(--color-text-primary)]">
                {project.name}
            </h3>

            {/* Port info */}
            {project.port && (
                <p className="mb-4 font-mono text-sm text-[var(--color-text-muted)]">
                    localhost:{project.port}
                </p>
            )}

            {/* Action buttons */}
            <div className="flex items-center gap-2">
                {project.status === 'running' ? (
                    <>
                        <Button size="sm" variant="secondary" onClick={onStop}>
                            <Square className="mr-1 h-4 w-4" />
                            Stop
                        </Button>
                        <Button size="sm" variant="ghost" onClick={onOpen}>
                            <ExternalLink className="h-4 w-4" />
                        </Button>
                    </>
                ) : (
                    <Button size="sm" variant="primary" onClick={onRun}>
                        <Play className="mr-1 h-4 w-4" />
                        Run
                    </Button>
                )}
            </div>
        </motion.div>
    );
}
```

### Terminal Log

```tsx
// components/terminal/Terminal.tsx
import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Trash2, Search, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { LogEntry } from '@/types';

interface TerminalProps {
    logs: LogEntry[];
    onClear: () => void;
    className?: string;
}

const logColors: Record<string, string> = {
    info: 'text-[var(--color-text-primary)]',
    warn: 'text-[var(--color-warning)]',
    error: 'text-[var(--color-error)]',
    debug: 'text-[var(--color-text-muted)]',
    system: 'text-[var(--color-accent)]',
};

export function Terminal({ logs, onClear, className }: TerminalProps) {
    const containerRef = useRef<HTMLDivElement>(null);
    const [autoScroll, setAutoScroll] = useState(true);

    // Auto-scroll to bottom
    useEffect(() => {
        if (autoScroll && containerRef.current) {
            containerRef.current.scrollTop = containerRef.current.scrollHeight;
        }
    }, [logs, autoScroll]);

    return (
        <div className={cn('flex flex-col rounded-[var(--radius-lg)] bg-[var(--color-bg-secondary)] border border-[var(--color-border)]', className)}>
            {/* Terminal header */}
            <div className="flex items-center justify-between border-b border-[var(--color-border)] px-4 py-2">
                <span className="text-sm font-medium text-[var(--color-text-secondary)]">
                    Terminal
                </span>
                <div className="flex items-center gap-2">
                    <button
                        onClick={() => setAutoScroll(!autoScroll)}
                        className={cn(
                            'rounded p-1 text-[var(--color-text-muted)]',
                            'hover:bg-[var(--color-bg-tertiary)] hover:text-[var(--color-text-primary)]',
                            autoScroll && 'text-[var(--color-accent)]'
                        )}
                    >
                        <ChevronDown className="h-4 w-4" />
                    </button>
                    <button
                        onClick={onClear}
                        className="rounded p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-bg-tertiary)] hover:text-[var(--color-text-primary)]"
                    >
                        <Trash2 className="h-4 w-4" />
                    </button>
                </div>
            </div>

            {/* Log entries */}
            <div
                ref={containerRef}
                className="flex-1 overflow-y-auto p-4 font-mono text-sm"
                onScroll={(e) => {
                    const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
                    setAutoScroll(scrollHeight - scrollTop - clientHeight < 50);
                }}
            >
                <AnimatePresence initial={false}>
                    {logs.map((log) => (
                        <motion.div
                            key={log.id}
                            initial={{ opacity: 0, x: -10 }}
                            animate={{ opacity: 1, x: 0 }}
                            className={cn('mb-1 flex gap-3', logColors[log.level])}
                        >
                            <span className="shrink-0 text-[var(--color-text-muted)]">
                                {new Date(log.timestamp).toLocaleTimeString()}
                            </span>
                            <span className="flex-1 whitespace-pre-wrap break-all">
                                {log.content}
                            </span>
                        </motion.div>
                    ))}
                </AnimatePresence>
            </div>
        </div>
    );
}
```

### Input Component

```tsx
// components/ui/input.tsx
import { forwardRef, type InputHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
    icon?: React.ReactNode;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
    ({ className, icon, type = 'text', ...props }, ref) => {
        return (
            <div className="relative">
                {icon && (
                    <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                        <span className="text-[var(--color-text-muted)]">{icon}</span>
                    </div>
                )}
                <input
                    type={type}
                    className={cn(
                        'flex h-10 w-full rounded-[var(--radius-sm)]',
                        'bg-[var(--color-bg-tertiary)]',
                        'border border-[var(--color-border)]',
                        'px-3 py-2 text-sm',
                        'text-[var(--color-text-primary)]',
                        'placeholder:text-[var(--color-text-muted)]',
                        'transition-colors duration-150',
                        'focus:outline-none focus:ring-2 focus:ring-[var(--ring)] focus:ring-offset-2',
                        'focus:ring-offset-[var(--color-bg-primary)]',
                        'focus:border-[var(--color-accent)]',
                        'disabled:cursor-not-allowed disabled:opacity-50',
                        'hover:border-[var(--color-border-hover)]',
                        icon && 'pl-10',
                        className
                    )}
                    ref={ref}
                    {...props}
                />
            </div>
        );
    }
);

Input.displayName = 'Input';
```

---

## Animations

### Animation Tokens

```css
/* ============================================
   ANIMATION TOKENS
   ============================================ */

/* === Duration === */
--duration-instant: 50ms;
--duration-fast: 150ms;
--duration-normal: 250ms;
--duration-slow: 400ms;
--duration-slower: 600ms;

/* === Easing === */
--ease-out: cubic-bezier(0.16, 1, 0.3, 1);
--ease-in: cubic-bezier(0.7, 0, 0.84, 0);
--ease-in-out: cubic-bezier(0.87, 0, 0.13, 1);
--ease-spring: cubic-bezier(0.34, 1.56, 0.64, 1);

/* === Motion Principles === */
/*
 * 1. Purposeful - Every animation has meaning
 * 2. Quick - No animation blocks user flow
 * 3. Subtle - Enhance, don't distract
 * 4. Consistent - Same actions, same responses
 */
```

### Framer Motion Variants

```typescript
// lib/animations.ts
import { type Variants } from 'framer-motion';

// === Entrance Animations ===
export const fadeIn: Variants = {
    hidden: { opacity: 0 },
    visible: {
        opacity: 1,
        transition: { duration: 0.2, ease: 'easeOut' }
    },
    exit: {
        opacity: 0,
        transition: { duration: 0.15, ease: 'easeIn' }
    }
};

export const slideInFromLeft: Variants = {
    hidden: { opacity: 0, x: -20 },
    visible: {
        opacity: 1,
        x: 0,
        transition: { duration: 0.25, ease: 'easeOut' }
    },
    exit: {
        opacity: 0,
        x: -20,
        transition: { duration: 0.15, ease: 'easeIn' }
    }
};

export const slideInFromBottom: Variants = {
    hidden: { opacity: 0, y: 20 },
    visible: {
        opacity: 1,
        y: 0,
        transition: { duration: 0.25, ease: 'easeOut' }
    },
    exit: {
        opacity: 0,
        y: 20,
        transition: { duration: 0.15, ease: 'easeIn' }
    }
};

export const scaleIn: Variants = {
    hidden: { opacity: 0, scale: 0.95 },
    visible: {
        opacity: 1,
        scale: 1,
        transition: { duration: 0.2, ease: 'easeSpring' }
    },
    exit: {
        opacity: 0,
        scale: 0.95,
        transition: { duration: 0.15, ease: 'easeIn' }
    }
};

// === Stagger Container ===
export const staggerContainer: Variants = {
    hidden: { opacity: 0 },
    visible: {
        opacity: 1,
        transition: {
            staggerChildren: 0.05,
            delayChildren: 0.1
        }
    }
};

// === Hover Animations ===
export const hoverScale = {
    scale: 1.02,
    transition: { duration: 0.15, ease: 'easeOut' }
};

export const hoverGlow = {
    boxShadow: '0 0 20px rgba(99, 102, 241, 0.3)',
    transition: { duration: 0.2 }
};
```

### Animation Usage Examples

```tsx
// Example: Project Card with animations
import { motion } from 'framer-motion';
import { fadeIn, slideInFromLeft, staggerContainer } from '@/lib/animations';

function ProjectList({ projects }: { projects: Project[] }) {
    return (
        <motion.div
            variants={staggerContainer}
            initial="hidden"
            animate="visible"
            className="grid gap-4"
        >
            {projects.map((project) => (
                <motion.div
                    key={project.id}
                    variants={slideInFromLeft}
                    whileHover={{ scale: 1.01 }}
                    whileTap={{ scale: 0.99 }}
                >
                    <ProjectCard project={project} />
                </motion.div>
            ))}
        </motion.div>
    );
}

// Example: Modal with scale animation
function Modal({ isOpen, onClose, children }: ModalProps) {
    return (
        <AnimatePresence>
            {isOpen && (
                <>
                    <motion.div
                        variants={fadeIn}
                        initial="hidden"
                        animate="visible"
                        exit="exit"
                        className="fixed inset-0 bg-black/80"
                        onClick={onClose}
                    />
                    <motion.div
                        variants={scaleIn}
                        initial="hidden"
                        animate="visible"
                        exit="exit"
                        className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
                    >
                        {children}
                    </motion.div>
                </>
            )}
        </AnimatePresence>
    );
}
```

---

## Icons

### Icon Library: Lucide React

We use [Lucide React](https://lucide.dev/) for consistent, developer-friendly icons.

### Core Icons

```tsx
// Icon usage patterns
import {
    // Navigation
    Home,
    ChevronLeft,
    ChevronRight,
    Search,
    Settings,

    // Actions
    Plus,
    Play,
    Square,        // Stop
    RotateCcw,     // Restart
    Trash2,
    Edit,
    Copy,
    ExternalLink,
    FolderOpen,

    // Status
    Circle,        // Status dot
    CheckCircle,
    AlertCircle,
    XCircle,

    // Framework
    Atom,          // React
    Triangle,      // Next.js
    Hexagon,       // Vue
    Zap,           // Vite
    Code,          // General

    // UI
    Sun,
    Moon,
    Maximize,
    Minimize,
    X,
    Menu,

    // Terminal
    Terminal,
    TerminalSquare,
    ScrollText,
} from 'lucide-react';
```

### Icon Sizes

```css
/* ============================================
   ICON SIZE TOKENS
   ============================================ */

.icon-xs { width: 12px; height: 12px; }
.icon-sm { width: 16px; height: 16px; }
.icon-md { width: 20px; height: 20px; }
.icon-lg { width: 24px; height: 24px; }
.icon-xl { width: 32px; height: 32px; }
.icon-2xl { width: 48px; height: 48px; }
```

### Icon Usage Guidelines

```tsx
// ✅ Do: Use consistent sizing
<Button size="sm">
    <Play className="mr-2 h-4 w-4" />
    Run
</Button>

// ✅ Do: Use semantic colors
<span className="text-[var(--color-success)]">
    <CheckCircle className="h-5 w-5" />
</span>

// ✅ Do: Match icon to action
<Button variant="ghost" size="icon">
    <Settings className="h-5 w-5" />
</Button>

// ❌ Don't: Mix icon styles
// (Lucide is consistent, so this is mainly for future custom icons)
```

---

## Responsive Design

### Breakpoints

```css
/* ============================================
   RESPONSIVE BREAKPOINTS
   ============================================ */

@layer utilities {
    /* Mobile - < 640px */
    @media (max-width: 639px) {
        .sidebar-hidden-mobile { display: none; }
        .content-full-mobile { width: 100%; }
    }

    /* Tablet - 640px - 1023px */
    @media (min-width: 640px) and (max-width: 1023px) {
        .sidebar-collapsed { width: 64px; }
    }

    /* Desktop - 1024px+ */
    @media (min-width: 1024px) {
        .sidebar-expanded { width: 280px; }
        .content-with-sidebar { margin-left: 280px; }
    }

    /* Large Desktop - 1440px+ */
    @media (min-width: 1440px) {
        .content-max-width { max-width: 1400px; }
    }
}
```

### Layout Adaptations

```tsx
// Responsive layout component
function AppLayout() {
    const [sidebarOpen, setSidebarOpen] = useState(true);
    const { isMobile, isTablet, isDesktop } = useResponsive();

    return (
        <div className="flex h-screen bg-[var(--color-bg-primary)]">
            {/* Sidebar */}
            <aside
                className={cn(
                    'fixed inset-y-0 left-0 z-50',
                    'bg-[var(--color-bg-secondary)]',
                    'transition-all duration-300',
                    // Mobile: Full overlay
                    isMobile && sidebarOpen && 'w-full',
                    isMobile && !sidebarOpen && '-translate-x-full',
                    // Tablet: Collapsed by default
                    isTablet && 'w-64',
                    // Desktop: Expanded
                    isDesktop && 'w-[280px]'
                )}
            >
                <Sidebar />
            </aside>

            {/* Mobile overlay */}
            {isMobile && sidebarOpen && (
                <div
                    className="fixed inset-0 z-40 bg-black/50"
                    onClick={() => setSidebarOpen(false)}
                />
            )}

            {/* Main content */}
            <main
                className={cn(
                    'flex-1 transition-all duration-300',
                    // With sidebar offset
                    (isTablet || isDesktop) && 'ml-64',
                    isMobile && 'w-full'
                )}
            >
                <MainContent />
            </main>
        </div>
    );
}
```

### Component Responsiveness

```tsx
// Project grid - responsive columns
function ProjectGrid({ projects }: { projects: Project[] }) {
    return (
        <div className={cn(
            'grid gap-4',
            // Mobile: 1 column
            'grid-cols-1',
            // Tablet: 2 columns
            'sm:grid-cols-2',
            // Desktop: 3 columns
            'lg:grid-cols-3',
            // Large: 4 columns
            'xl:grid-cols-4'
        )}>
            {projects.map((project) => (
                <ProjectCard key={project.id} project={project} />
            ))}
        </div>
    );
}

// Preview pane - responsive height
function PreviewPane() {
    return (
        <div
            className={cn(
                'w-full rounded-[var(--radius-lg)]',
                'bg-[var(--color-bg-secondary)]',
                'border border-[var(--color-border)]',
                // Mobile: Fixed height
                'h-[300px]',
                // Tablet+: Flexible
                'md:h-[400px]',
                'lg:h-[500px]',
                'xl:h-[600px]'
            )}
        >
            <iframe className="h-full w-full rounded-[var(--radius-lg)]" />
        </div>
    );
}
```

---

## Next Steps

- [API Reference](../api/API_REFERENCE.md) - IPC and plugin APIs
- [ARCHITECTURE.md](../architecture/ARCHITECTURE.md) - System architecture
- [CONTRIBUTING.md](../../CONTRIBUTING.md) - Contribution guidelines
