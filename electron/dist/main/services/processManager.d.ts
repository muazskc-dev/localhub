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
export interface LogEntry {
    type: 'stdout' | 'stderr' | 'exit';
    data: string;
    timestamp: number;
}
export declare class ProcessManager extends EventEmitter {
    private processes;
    private wss;
    private logBuffers;
    private readonly MAX_BUFFER_SIZE;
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
        port?: number | null;
        packageManager?: string;
    }): Promise<{
        pid: number;
        port: number;
    }>;
    private waitForServer;
    stop(projectId: string): boolean;
    sendInput(projectId: string, data: string): void;
    resizeTerminal(projectId: string, cols: number, rows: number): void;
    runScript(project: {
        id: string;
        path: string;
        framework: string;
        packageManager?: string;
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