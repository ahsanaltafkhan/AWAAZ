# Dashboard cache HIT/MISS (vitest run 2026-12-16T13:41:13.360Z)

Times are measured inside the API (Server-Timing header), local Redis 7.4 and MongoDB 8 in Docker.

| Request | X-Cache | Sales tile ms | Dues tile ms |
|---|---|---|---|
| first request | sales=MISS, dues=MISS | 11.99 | 12.32 |
| second request | sales=HIT, dues=HIT | 1.64 | 1.44 |
| after payment.recorded event | sales=MISS, dues=MISS | 9.96 | 10.14 |
| repeat | sales=HIT, dues=HIT | 1.81 | 1.66 |
| Redis unavailable | sales=BYPASS, dues=BYPASS | 6.53 | 6.02 |
