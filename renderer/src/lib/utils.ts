import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  if (ms < 3600000) return `${Math.floor(ms / 60000)}m ${Math.floor((ms % 60000) / 1000)}s`;
  return `${Math.floor(ms / 3600000)}h ${Math.floor((ms % 3600000) / 60000)}m`;
}

export function formatRelativeTime(timestamp: number): string {
  const now = Date.now();
  const diff = now - timestamp;
  if (diff < 60000) return 'Just now';
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
  return `${Math.floor(diff / 86400000)}d ago`;
}

export function getFrameworkColor(framework: string): string {
  const colors: Record<string, string> = {
    nextjs: '#000000',
    react: '#61DAFB',
    vue: '#42B883',
    svelte: '#FF3E00',
    vite: '#646CFF',
    nuxt: '#00DC82',
    remix: '#EF2D5E',
    astro: '#FF5D01',
    flutter: '#02569B',
    expo: '#000020',
    node: '#339933',
    static: '#6B7280',
    unknown: '#6B7280'
  };
  return colors[framework] || colors.unknown;
}

export function getFrameworkIcon(framework: string): string {
  const icons: Record<string, string> = {
    nextjs: '▲',
    react: '⚛',
    vue: 'V',
    svelte: 'S',
    vite: '⚡',
    nuxt: 'N',
    remix: 'R',
    astro: 'A',
    flutter: 'F',
    expo: 'E',
    node: 'N',
    static: '📄',
    unknown: '?'
  };
  return icons[framework] || icons.unknown;
}

export function debounce<T extends (...args: any[]) => any>(fn: T, ms: number): (...args: Parameters<T>) => void {
  let timeoutId: ReturnType<typeof setTimeout>;
  return (...args: Parameters<T>) => {
    clearTimeout(timeoutId);
    timeoutId = setTimeout(() => fn(...args), ms);
  };
}

export function throttle<T extends (...args: any[]) => any>(fn: T, ms: number): (...args: Parameters<T>) => void {
  let lastCall = 0;
  return (...args: Parameters<T>) => {
    const now = Date.now();
    if (now - lastCall >= ms) {
      lastCall = now;
      fn(...args);
    }
  };
}