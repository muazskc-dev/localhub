declare function checkPort(port: number): Promise<boolean>;
declare function findAvailablePort(min?: number, max?: number): Promise<number>;
declare function releasePort(port: number): void;
declare function killProcessOnPort(port: number): Promise<boolean>;
declare function getPortInfo(port: number): {
    port: number;
    inUse: boolean;
};
export declare const portScanner: {
    findAvailablePort: typeof findAvailablePort;
    checkPort: typeof checkPort;
    releasePort: typeof releasePort;
    killProcessOnPort: typeof killProcessOnPort;
    getPortInfo: typeof getPortInfo;
};
export { findAvailablePort, checkPort, releasePort };
//# sourceMappingURL=portScanner.d.ts.map