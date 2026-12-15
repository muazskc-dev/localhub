# LocalHub PostgreSQL Migration Plan

## Overview

Migrate from JSON file storage to PostgreSQL for:
- ACID compliance
- Concurrent access safety
- Transaction support
- Better query performance

## Schema Design

### Tables

```sql
-- Projects table
CREATE TABLE projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(255) NOT NULL,
  path TEXT NOT NULL UNIQUE,
  framework VARCHAR(50),
  custom_command TEXT,
  preview_command TEXT,
  package_manager VARCHAR(20) DEFAULT 'npm',
  default_port INTEGER,
  preferred_port INTEGER,
  git_branch VARCHAR(100),
  favorite BOOLEAN DEFAULT FALSE,
  has_web_support BOOLEAN DEFAULT TRUE,
  last_opened TIMESTAMP,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Process history
CREATE TABLE process_history (
  id SERIAL PRIMARY KEY,
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
  port INTEGER,
  pid INTEGER,
  started_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  stopped_at TIMESTAMP,
  exit_code INTEGER
);

-- Settings
CREATE TABLE settings (
  key VARCHAR(100) PRIMARY KEY,
  value JSONB,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Indexes
CREATE INDEX idx_projects_favorite ON projects(favorite);
CREATE INDEX idx_projects_last_opened ON projects(last_opened DESC);
CREATE INDEX idx_process_history_project ON process_history(project_id);
```

## Migration Steps

### Phase 1: Setup
1. Add Prisma/Knex to dependencies
2. Create schema.prisma
3. Set up connection pooling

### Phase 2: Data Migration
1. Read existing JSON files
2. Transform to SQL
3. Insert into PostgreSQL
4. Verify data integrity

### Phase 3: Code Updates
1. Update ProjectStore service
2. Update data access layer
3. Add transaction support

### Phase 4: Rollback Plan
1. Keep JSON files as backup
2. Feature flag for migration
3. Easy rollback script

## Files to Modify

- `package.json` - Add Prisma
- `prisma/schema.prisma` - New file
- `server/services/projectStore.js` - Update to SQL
- `server/services/processManager.js` - Update process history
- `server/utils/db.js` - New database utility

## Estimated Time

- Setup: 1 hour
- Migration: 2 hours
- Testing: 3 hours
- Documentation: 2 hours

**Total: ~8 hours**
