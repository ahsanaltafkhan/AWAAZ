# Dashboard cache HIT/MISS (vitest run 2026-12-26T07:55:50.154Z)

Times are measured inside the API (Server-Timing header), local Redis and MongoDB.

| Request | X-Cache | Sales tile ms | Dues tile ms |
|---|---|---|---|
| first request | sales=MISS, dues=MISS | 14.25 | 14.66 |
| second request | sales=HIT, dues=HIT | 1.89 | 1.68 |
| after payment.recorded event | sales=MISS, dues=MISS | 7.89 | 7.96 |
| repeat | sales=HIT, dues=HIT | 1.39 | 1.26 |
| Redis unavailable | sales=BYPASS, dues=BYPASS | 5.36 | 4.72 |
