# Dashboard cache HIT/MISS (vitest run 2026-12-19T16:42:00.282Z)

Times are measured inside the API (Server-Timing header), local Redis 7.4 and MongoDB 8 in Docker.

| Request | X-Cache | Sales tile ms | Dues tile ms |
|---|---|---|---|
| first request | sales=MISS, dues=MISS | 10.49 | 10.25 |
| second request | sales=HIT, dues=HIT | 1.51 | 1.38 |
| after payment.recorded event | sales=MISS, dues=MISS | 5.67 | 5.99 |
| repeat | sales=HIT, dues=HIT | 1.28 | 1.17 |
| Redis unavailable | sales=BYPASS, dues=BYPASS | 4.08 | 4.12 |
