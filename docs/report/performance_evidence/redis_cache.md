# Dashboard cache HIT/MISS (vitest run 2026-12-26T09:53:59.644Z)

Times are measured inside the API (Server-Timing header), local Redis and MongoDB.

| Request | X-Cache | Sales tile ms | Dues tile ms |
|---|---|---|---|
| first request | sales=MISS, dues=MISS | 22.07 | 22.48 |
| second request | sales=HIT, dues=HIT | 3.23 | 2.93 |
| after payment.recorded event | sales=MISS, dues=MISS | 14.45 | 14.32 |
| repeat | sales=HIT, dues=HIT | 3.15 | 2.92 |
| Redis unavailable | sales=BYPASS, dues=BYPASS | 12.67 | 12.82 |
