# Dashboard cache HIT/MISS (vitest run 2026-12-26T10:03:18.559Z)

Times are measured inside the API (Server-Timing header), local Redis and MongoDB.

| Request | X-Cache | Sales tile ms | Dues tile ms |
|---|---|---|---|
| first request | sales=MISS, dues=MISS | 12.58 | 12.54 |
| second request | sales=HIT, dues=HIT | 1.95 | 1.79 |
| after payment.recorded event | sales=MISS, dues=MISS | 9.39 | 9.25 |
| repeat | sales=HIT, dues=HIT | 1.86 | 1.73 |
| Redis unavailable | sales=BYPASS, dues=BYPASS | 5.33 | 5.47 |
