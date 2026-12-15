import { existsSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { execa } from 'execa';

export interface ProjectDetection {
  name: string;
  framework: string;
  packageManager: 'npm' | 'yarn' | 'pnpm' | 'bun';
  devCommand: string;
  previewCommand?: string;
  port: number;
  hasWebSupport: boolean;
}

const FRAMEWORKS = [
  {
    name: 'next',
    detect: (pkg: any) => pkg.dependencies?.next || pkg.devDependencies?.next,
    devCommand: 'npm run dev',
    previewCommand: 'npm run start',
    port: 3000,
    hasWebSupport: true
  },
  {
    name: 'vite',
    detect: (pkg: any) => pkg.devDependencies?.vite,
    devCommand: 'npm run dev',
    previewCommand: 'npm run preview',
    port: 5173,
    hasWebSupport: true
  },
  {
    name: 'react',
    detect: (pkg: any) => pkg.dependencies?.react || pkg.devDependencies?.react,
    devCommand: 'npm run dev',
    previewCommand: 'npm run preview',
    port: 5173,
    hasWebSupport: true
  },
  {
    name: 'vue',
    detect: (pkg: any) => pkg.dependencies?.vue || pkg.devDependencies?.vue,
    devCommand: 'npm run dev',
    previewCommand: 'npm run preview',
    port: 5173,
    hasWebSupport: true
  },
  {
    name: 'svelte',
    detect: (pkg: any) => pkg.dependencies?.svelte || pkg.devDependencies?.svelte,
    devCommand: 'npm run dev',
    previewCommand: 'npm run preview',
    port: 5173,
    hasWebSupport: true
  },
  {
    name: 'nuxt',
    detect: (pkg: any) => pkg.dependencies?.nuxt || pkg.devDependencies?.nuxt,
    devCommand: 'npm run dev',
    previewCommand: 'npm run preview',
    port: 3000,
    hasWebSupport: true
  },
  {
    name: 'remix',
    detect: (pkg: any) => pkg.dependencies?.['@remix-run/node'] || pkg.devDependencies?.['@remix-run/node'],
    devCommand: 'npm run dev',
    previewCommand: 'npm run build && npm run start',
    port: 3000,
    hasWebSupport: true
  },
  {
    name: 'astro',
    detect: (pkg: any) => pkg.dependencies?.astro || pkg.devDependencies?.astro,
    devCommand: 'npm run dev',
    previewCommand: 'npm run preview',
    port: 4321,
    hasWebSupport: true
  }
];

export class ProjectScanner {
  async detect(projectPath: string): Promise<ProjectDetection> {
    const pkgPath = join(projectPath, 'package.json');
    let pkg: {
      name?: string;
      scripts?: Record<string, string>;
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    } = {};

    if (existsSync(pkgPath)) {
      try {
        pkg = JSON.parse(readFileSync(pkgPath, 'utf-8'));
      } catch {}
    }

    let framework = 'static';
    let devCommand = '';
    let previewCommand = '';
    let port = 3000;
    let hasWebSupport = false;

    for (const fw of FRAMEWORKS) {
      if (fw.detect(pkg)) {
        framework = fw.name;
        devCommand = fw.devCommand;
        previewCommand = fw.previewCommand || '';
        port = fw.port;
        hasWebSupport = fw.hasWebSupport;
        break;
      }
    }

    if (!devCommand && pkg.scripts?.dev) {
      devCommand = 'npm run dev';
      framework = 'node';
      hasWebSupport = true;
    }

    if (!devCommand && pkg.scripts?.start) {
      devCommand = 'npm start';
      framework = 'node';
      hasWebSupport = true;
    }

    const packageManager = this.detectPackageManager(projectPath);

    return {
      name: pkg.name || projectPath.split(/[\\/]/).pop() || 'Unknown',
      framework,
      packageManager,
      devCommand: devCommand || 'npm start',
      previewCommand,
      port,
      hasWebSupport
    };
  }

  private detectPackageManager(projectPath: string): 'npm' | 'yarn' | 'pnpm' | 'bun' {
    if (existsSync(join(projectPath, 'pnpm-lock.yaml'))) return 'pnpm';
    if (existsSync(join(projectPath, 'yarn.lock'))) return 'yarn';
    if (existsSync(join(projectPath, 'bun.lockb'))) return 'bun';
    if (existsSync(join(projectPath, 'package-lock.json'))) return 'npm';
    return 'npm';
  }

  async getGitBranch(projectPath: string): Promise<string | null> {
    try {
      const { stdout } = await execa('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: projectPath });
      return stdout.trim();
    } catch {
      return null;
    }
  }

  async getPackageScripts(projectPath: string): Promise<Record<string, string>> {
    const pkgPath = join(projectPath, 'package.json');
    if (!existsSync(pkgPath)) return {};
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8'));
      return pkg.scripts || {};
    } catch {
      return {};
    }
  }

  async readEnvFile(projectPath: string): Promise<Record<string, string>> {
    const envPath = join(projectPath, '.env');
    if (!existsSync(envPath)) return {};
    try {
      const content = readFileSync(envPath, 'utf-8');
      const env: Record<string, string> = {};
      for (const line of content.split('\n')) {
        const match = line.match(/^([^#=]+)=(.*)$/);
        if (match) env[match[1].trim()] = match[2].trim();
      }
      return env;
    } catch {
      return {};
    }
  }

  async writeEnvFile(projectPath: string, env: Record<string, string>): Promise<void> {
    const envPath = join(projectPath, '.env');
    const content = Object.entries(env).map(([k, v]) => `${k}=${v}`).join('\n') + '\n';
    writeFileSync(envPath, content);
  }
}

export const createProjectScanner = () => new ProjectScanner();