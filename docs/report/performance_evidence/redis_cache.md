# Dashboard cache HIT/MISS (vitest run 2026-12-22T20:49:51.758Z)

Times are measured inside the API (Server-Timing header), local Redis and MongoDB.

| Request | X-Cache | Sales tile ms | Dues tile ms |
|---|---|---|---|
| first request | sales=MISS, dues=MISS | 6.95 | 7.14 |
| second request | sales=HIT, dues=HIT | 1.16 | 1.07 |
| after payment.recorded event | sales=MISS, dues=MISS | 5.95 | 5.38 |
| repeat | sales=HIT, dues=HIT | 1.1 | 0.99 |
| Redis unavailable | sales=BYPASS, dues=BYPASS | 3.25 | 3.29 |
