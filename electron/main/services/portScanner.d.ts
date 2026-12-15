export declare class PortScanner {
    private usedPorts;
    checkPort(port: number): Promise<boolean>;
    findAvailablePort(min?: number, max?: number): Promise<number>;
    releasePort(port: number): void;
    killProcessOnPort(port: number): Promise<boolean>;
    getPortInfo(port: number): {
        port: number;
        inUse: boolean;
        process?: string;
    };
}
export declare const portScanner: PortScanner;
//# sourceMappingURL=portScanner.d.ts.map