import { contextBridge } from 'electron';
declare global {
    interface Window {
        electronAPI: ReturnType<typeof contextBridge.exposeInMainWorld>;
    }
}
//# sourceMappingURL=index.d.ts.map