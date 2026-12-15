# LocalHub Redis WebSocket Pub/Sub Plan

## Overview

Enable horizontal scaling by adding Redis Pub/Sub for WebSocket message distribution across multiple server instances.

## Architecture

```
┌─────────────────┐     ┌─────────────────┐
│   Client A       │     │   Client B       │
│   (Browser)     │     │   (Browser)      │
└────────┬─────────┘     └────────┬─────────┘
         │                       │
         │ WebSocket              │ WebSocket
         ▼                       ▼
┌─────────────────────────────────────────┐
│           Load Balancer                   │
│         (nginx/haproxy)                  │
└───────────────┬───────────────────────────┘
               │
    ┌──────────┴──────────┐
    ▼                     ▼
┌─────────────┐     ┌─────────────┐
│  Server 1   │     │  Server 2   │
│  (Node.js)  │     │  (Node.js)  │
└──────┬──────┘     └──────┬──────┘
       │                   │
       └────────┬──────────┘
                │
                ▼
        ┌───────────────┐
        │    Redis     │
        │   Pub/Sub    │
        └───────────────┘
```

## Implementation

### Dependencies

```json
{
  "dependencies": {
    "ioredis": "^5.3.0",
    "ws": "^8.14.0"
  }
}
```

### Redis Connection

```typescript
// server/utils/redis.js
import Redis from 'ioredis';

const redis = new Redis({
  host: process.env.REDIS_HOST || 'localhost',
  port: process.env.REDIS_PORT || 6379,
  password: process.env.REDIS_PASSWORD,
  retryStrategy: (times) => Math.min(times * 50, 2000)
});

redis.on('error', (err) => console.error('[Redis]', err));
redis.on('connect', () => console.log('[Redis] Connected'));
```

### Pub/Sub Channels

```typescript
const CHANNELS = {
  PROJECTS: 'localhub:projects',
  LOGS: 'localhub:logs',
  PROCESS: 'localhub:process'
};
```

### Message Format

```typescript
interface WSMessage {
  type: 'projects_update' | 'log' | 'process_status';
  payload: any;
  timestamp: number;
  senderId: string; // Server instance ID
}
```

### Server Code

```typescript
// Broadcast to Redis for other servers
async function broadcastToRedis(message: WSMessage) {
  await redis.publish(CHANNELS.PROJECTS, JSON.stringify(message));
}

// Subscribe to Redis
async function subscribeToRedis() {
  const subscriber = redis.duplicate();
  
  subscriber.subscribe(CHANNELS.PROJECTS, (err) => {
    if (err) console.error('[Redis] Subscribe error:', err);
  });

  subscriber.on('message', (channel, message) => {
    const data = JSON.parse(message);
    
    // Broadcast to local WebSocket clients
    wss.clients.forEach(client => {
      if (client.readyState === 1) {
        client.send(JSON.stringify(data));
      }
    });
  });
}
```

## Files to Modify

```
server/
  utils/
    redis.ts          (NEW)
    pubsub.ts         (NEW)
  server.js
  routes/
    api.js
```

## Configuration

### Environment Variables

```env
REDIS_HOST=localhost
REDIS_PORT=6379
REDIS_PASSWORD=
REDIS_DB=0
SERVER_ID=server-1  # Unique per instance
```

### Docker Compose

```yaml
version: '3.8'
services:
  redis:
    image: redis:7-alpine
    ports:
      - "6379:6379"
    volumes:
      - redis_data:/data
    command: redis-server --appendonly yes

volumes:
  redis_data:
```

## Scalability

| Clients | Servers | Notes |
|---------|---------|-------|
| 1-100 | 1 | Single server, no Redis needed |
| 100-1000 | 2-4 | Redis Pub/Sub required |
| 1000-10000 | 4-16 | Redis Cluster recommended |
| 10000+ | 16+ | Sharding + Redis Cluster |

## Fallback

If Redis is unavailable:
1. Log warning
2. Continue with local WebSocket only
3. No horizontal scaling for that instance

## Monitoring

Key metrics to track:
- Redis connection status
- Message latency
- Subscription count
- Channel throughput

## Estimated Time

- Setup: 1 hour
- Implementation: 2 hours
- Testing: 1 hour

**Total: ~4 hours**

## Benefits

1. **Horizontal Scaling**: Multiple server instances
2. **Real-time Sync**: All clients see same state
3. **Fault Tolerance**: If one server dies, others continue
4. **Load Distribution**: Distribute WebSocket connections
