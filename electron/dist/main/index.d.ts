declare class LocalHubApp {
    private mainWindow;
    private expressApp;
    private httpServer;
    private wss;
    private projectScanner;
    private processManager;
    private settingsManager;
    private projectStore;
    private store;
    private projectWatchers;
    constructor();
    private setupExpress;
    private setupWebSocket;
    private handleWebSocketMessage;
    private broadcastToProject;
    private addProject;
    private removeProject;
    private watchProject;
    private unwatchProject;
    private startProject;
    private stopProject;
    private restartProject;
    private openTerminal;
    private openInEditor;
    private broadcastProjectsUpdate;
    private setupIpc;
    private applySettings;
    createWindow(): Promise<void>;
    private waitForDevServer;
    start(): Promise<void>;
    stop(): Promise<void>;
}
export { LocalHubApp };
//# sourceMappingURL=index.d.ts.map