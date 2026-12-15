"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createProjectScanner = exports.ProjectScanner = void 0;
const fs_1 = require("fs");
const path_1 = require("path");
const execa_1 = require("execa");
const FRAMEWORKS = [
    {
        name: 'next',
        detect: (pkg) => pkg.dependencies?.next || pkg.devDependencies?.next,
        devCommand: 'npm run dev',
        previewCommand: 'npm run start',
        port: 3000,
        hasWebSupport: true
    },
    {
        name: 'vite',
        detect: (pkg) => pkg.devDependencies?.vite,
        devCommand: 'npm run dev',
        previewCommand: 'npm run preview',
        port: 5173,
        hasWebSupport: true
    },
    {
        name: 'react',
        detect: (pkg) => pkg.dependencies?.react || pkg.devDependencies?.react,
        devCommand: 'npm run dev',
        previewCommand: 'npm run preview',
        port: 5173,
        hasWebSupport: true
    },
    {
        name: 'vue',
        detect: (pkg) => pkg.dependencies?.vue || pkg.devDependencies?.vue,
        devCommand: 'npm run dev',
        previewCommand: 'npm run preview',
        port: 5173,
        hasWebSupport: true
    },
    {
        name: 'svelte',
        detect: (pkg) => pkg.dependencies?.svelte || pkg.devDependencies?.svelte,
        devCommand: 'npm run dev',
        previewCommand: 'npm run preview',
        port: 5173,
        hasWebSupport: true
    },
    {
        name: 'nuxt',
        detect: (pkg) => pkg.dependencies?.nuxt || pkg.devDependencies?.nuxt,
        devCommand: 'npm run dev',
        previewCommand: 'npm run preview',
        port: 3000,
        hasWebSupport: true
    },
    {
        name: 'remix',
        detect: (pkg) => pkg.dependencies?.['@remix-run/node'] || pkg.devDependencies?.['@remix-run/node'],
        devCommand: 'npm run dev',
        previewCommand: 'npm run build && npm run start',
        port: 3000,
        hasWebSupport: true
    },
    {
        name: 'astro',
        detect: (pkg) => pkg.dependencies?.astro || pkg.devDependencies?.astro,
        devCommand: 'npm run dev',
        previewCommand: 'npm run preview',
        port: 4321,
        hasWebSupport: true
    }
];
class ProjectScanner {
    async detect(projectPath) {
        const pkgPath = (0, path_1.join)(projectPath, 'package.json');
        let pkg = { name: '', scripts: {}, dependencies: {}, devDependencies: {} };
        if ((0, fs_1.existsSync)(pkgPath)) {
            try {
                pkg = JSON.parse((0, fs_1.readFileSync)(pkgPath, 'utf-8'));
            }
            catch { }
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
    detectPackageManager(projectPath) {
        if ((0, fs_1.existsSync)((0, path_1.join)(projectPath, 'pnpm-lock.yaml')))
            return 'pnpm';
        if ((0, fs_1.existsSync)((0, path_1.join)(projectPath, 'yarn.lock')))
            return 'yarn';
        if ((0, fs_1.existsSync)((0, path_1.join)(projectPath, 'bun.lockb')))
            return 'bun';
        if ((0, fs_1.existsSync)((0, path_1.join)(projectPath, 'package-lock.json')))
            return 'npm';
        return 'npm';
    }
    async getGitBranch(projectPath) {
        try {
            const { stdout } = await (0, execa_1.execa)('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: projectPath });
            return stdout.trim();
        }
        catch {
            return null;
        }
    }
    async getPackageScripts(projectPath) {
        const pkgPath = (0, path_1.join)(projectPath, 'package.json');
        if (!(0, fs_1.existsSync)(pkgPath))
            return {};
        try {
            const pkg = JSON.parse((0, fs_1.readFileSync)(pkgPath, 'utf-8'));
            return pkg.scripts || {};
        }
        catch {
            return {};
        }
    }
    async readEnvFile(projectPath) {
        const envPath = (0, path_1.join)(projectPath, '.env');
        if (!(0, fs_1.existsSync)(envPath))
            return {};
        try {
            const content = (0, fs_1.readFileSync)(envPath, 'utf-8');
            const env = {};
            for (const line of content.split('\n')) {
                const match = line.match(/^([^#=]+)=(.*)$/);
                if (match)
                    env[match[1].trim()] = match[2].trim();
            }
            return env;
        }
        catch {
            return {};
        }
    }
    async writeEnvFile(projectPath, env) {
        const envPath = (0, path_1.join)(projectPath, '.env');
        const content = Object.entries(env).map(([k, v]) => `${k}=${v}`).join('\n') + '\n';
        writeFileSync(envPath, content);
    }
}
exports.ProjectScanner = ProjectScanner;
const createProjectScanner = () => new ProjectScanner();
exports.createProjectScanner = createProjectScanner;
//# sourceMappingURL=projectScanner.js.map