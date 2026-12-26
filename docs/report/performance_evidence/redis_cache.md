# Dashboard cache HIT/MISS (vitest run 2026-12-26T08:30:51.817Z)

Times are measured inside the API (Server-Timing header), local Redis and MongoDB.

| Request | X-Cache | Sales tile ms | Dues tile ms |
|---|---|---|---|
| first request | sales=MISS, dues=MISS | 46.35 | 44.09 |
| second request | sales=HIT, dues=HIT | 3.85 | 3.36 |
| after payment.recorded event | sales=MISS, dues=MISS | 17.87 | 15.67 |
| repeat | sales=HIT, dues=HIT | 2.72 | 2.44 |
| Redis unavailable | sales=BYPASS, dues=BYPASS | 9.12 | 9.3 |
