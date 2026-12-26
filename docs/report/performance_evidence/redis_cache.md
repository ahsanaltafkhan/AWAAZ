# Dashboard cache HIT/MISS (vitest run 2026-12-26T09:30:28.905Z)

Times are measured inside the API (Server-Timing header), local Redis and MongoDB.

| Request | X-Cache | Sales tile ms | Dues tile ms |
|---|---|---|---|
| first request | sales=MISS, dues=MISS | 14.81 | 15.13 |
| second request | sales=HIT, dues=HIT | 2.08 | 1.87 |
| after payment.recorded event | sales=MISS, dues=MISS | 7.53 | 7.82 |
| repeat | sales=HIT, dues=HIT | 1.33 | 1.1 |
| Redis unavailable | sales=BYPASS, dues=BYPASS | 4.9 | 4.52 |
