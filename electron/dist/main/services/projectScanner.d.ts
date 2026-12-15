export interface ProjectDetection {
    name: string;
    framework: string;
    packageManager: 'npm' | 'yarn' | 'pnpm' | 'bun';
    devCommand: string;
    previewCommand?: string;
    port: number;
    hasWebSupport: boolean;
}
export declare class ProjectScanner {
    detect(projectPath: string): Promise<ProjectDetection>;
    private detectPackageManager;
    getGitBranch(projectPath: string): Promise<string | null>;
    getPackageScripts(projectPath: string): Promise<Record<string, string>>;
    readEnvFile(projectPath: string): Promise<Record<string, string>>;
    writeEnvFile(projectPath: string, env: Record<string, string>): Promise<void>;
}
export declare const createProjectScanner: () => ProjectScanner;
//# sourceMappingURL=projectScanner.d.ts.map