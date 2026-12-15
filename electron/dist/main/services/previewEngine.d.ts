export interface PreviewConfig {
    port: number;
    targetPort: number;
    projectPath: string;
    projectId: string;
}
export declare class PreviewEngine {
    private servers;
    startPreview(config: PreviewConfig): Promise<{
        previewUrl: string;
    }>;
    stopPreview(projectId: string): void;
    getPreviewUrl(projectId: string): string | null;
    broadcastHMR(projectId: string, message: any): void;
    getAllPreviews(): Map<string, string>;
    cleanup(): void;
}
export declare const previewEngine: PreviewEngine;
//# sourceMappingURL=previewEngine.d.ts.map