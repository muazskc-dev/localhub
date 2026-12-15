# LocalHub TypeScript Migration Plan

## Why TypeScript?

- Compile-time error detection
- Better IDE support (IntelliSense)
- Refactoring safety
- Self-documenting code
- Reduced runtime errors

## Migration Strategy

**Kademeli geçiş** - Tam rewrite yerine yavaş yavaş dönüşüm

### Phase 1: JSDoc Annotations (1 gün)
TypeScript'e geçmeden önce mevcut JS dosyalarına JSDoc ekle:

```javascript
/**
 * @typedef {Object} Project
 * @property {string} id
 * @property {string} name
 * @property {string} path
 * @property {string} framework
 * @property {'running'|'stopped'} status
 */

/**
 * @param {string} id
 * @returns {Project|undefined}
 */
function getProject(id) {
  return projects.find(p => p.id === id);
}
```

### Phase 2: TypeScript Config (1 saat)
```json
{
  "compilerOptions": {
    "target": "ES2020",
    "module": "commonjs",
    "strict": false,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "outDir": "./dist",
    "rootDir": "./"
  },
  "include": ["server/**/*"],
  "exclude": ["node_modules", "dist"]
}
```

### Phase 3: Rename Files (1 gün)
```bash
# .js → .ts
mv server.js server.ts
mv server/routes/api.js server/routes/api.ts
mv server/services/*.js server/services/*.ts
```

### Phase 4: Type Definitions (2 gün)

Create `types/index.ts`:
```typescript
export interface Project {
  id: string;
  name: string;
  path: string;
  framework: string;
  customCommand?: string;
  previewCommand?: string;
  packageManager: string;
  defaultPort?: number;
  preferredPort?: number;
  gitBranch?: string;
  favorite: boolean;
  hasWebSupport: boolean;
  last?: string;
  lastOpened?: number;
  status: 'running' | 'stopped';
  pid?: number;
  port?: number;
}

export interface ProcessInfo {
  id: string;
  pid: number;
  port: number;
  status: 'starting' | 'running' | 'stopped';
  startTime: number;
}

export interface LogEntry {
  type: string;
  data: string;
  timestamp: number;
}
```

### Phase 5: Gradual Typing (1 hafta)

Her dosyayı sırayla dönüştür:
1. `server/utils/` - Yardımcı fonksiyonlar
2. `server/services/` - Servis sınıfları
3. `server/routes/` - API rotaları
4. `server.js` - Ana dosya

## Files to Change

```
server/
  server.ts          (rename .js → .ts)
  routes/
    api.ts          (rename .js → .ts)
  services/
    projectStore.ts (rename .js → .ts)
    processManager.ts
    portManager.ts
    frameworkDetector.ts
    logManager.ts
  utils/
    i18n.ts
    logger.ts
  types/
    index.ts        (NEW)
```

## Rollback Plan

1. Git branch: `feature/typescript-migration`
2. Feature flag: `USE_TYPESCRIPT=false`
3. Easy revert: git checkout main

## Estimated Time

- Phase 1 (JSDoc): 1 gün
- Phase 2 (Config): 1 saat
- Phase 3 (Rename): 1 gün
- Phase 4 (Types): 2 gün
- Phase 5 (Gradual): 1 hafta

**Total: ~2 hafta**

## Benefits

| Metric | Before | After |
|--------|--------|-------|
| Type errors caught | Runtime | Compile-time |
| Refactoring safety | Low | High |
| IDE support | Basic | Full IntelliSense |
| Documentation | Comments | Self-documenting |

## Risks & Mitigations

| Risk | Mitigation |
|------|-----------|
| Breaking changes | Feature flag + gradual |
| Learning curve | TypeScript for new files first |
| Build complexity | Incremental compilation |
| Debugging | Source maps enabled |
