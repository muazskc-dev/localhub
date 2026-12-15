import { ChildProcess } from 'child_process';
import { EventEmitter } from 'events';
import { WebSocketServer } from 'ws';
export interface ProcessInfo {
    projectId: string;
    child: ChildProcess;
    pid: number;
    port: number;
    status: 'starting' | 'running' | 'stopped' | 'error';
    startTime: number;
}
export declare class ProcessManager extends EventEmitter {
    private processes;
    private wss;
    private logBuffers;
    constructor(wss: WebSocketServer);
    private setupWebSocket;
    private sendBufferedLogs;
    private addLog;
    private removeLogBuffer;
    start(project: {
        id: string;
        path: string;
        devCommand: string;
        framework: string;
        port?: number;
    }): Promise<{
        pid: number;
        port: number;
    }>;
    stop(projectId: string): boolean;
    sendInput(projectId: string, data: string): void;
    resizeTerminal(projectId: string, cols: number, rows: number): void;
    runScript(project: {
        id: string;
        path: string;
        framework: string;
        packageManager: string;
    }, script: string): Promise<{
        pid: number;
        port: number;
    }>;
    getProcess(projectId: string): ProcessInfo | undefined;
    getAllProcesses(): ProcessInfo[];
    isRunning(projectId: string): boolean;
    cleanup(): void;
}
export declare const createProcessManager: (wss: WebSocketServer) => ProcessManager;
//# sourceMappingURL=processManager.d.ts.map