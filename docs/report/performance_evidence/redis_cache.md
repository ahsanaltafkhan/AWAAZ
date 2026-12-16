# Dashboard cache HIT/MISS (vitest run 2026-12-16T14:49:37.790Z)

Times are measured inside the API (Server-Timing header), local Redis 7.4 and MongoDB 8 in Docker.

| Request | X-Cache | Sales tile ms | Dues tile ms |
|---|---|---|---|
| first request | sales=MISS, dues=MISS | 6.7 | 6.65 |
| second request | sales=HIT, dues=HIT | 1.01 | 0.87 |
| after payment.recorded event | sales=MISS, dues=MISS | 5.25 | 5.19 |
| repeat | sales=HIT, dues=HIT | 0.98 | 0.91 |
| Redis unavailable | sales=BYPASS, dues=BYPASS | 3.77 | 3.81 |
