# Dashboard cache HIT/MISS (vitest run 2026-12-26T07:39:32.175Z)

Times are measured inside the API (Server-Timing header), local Redis and MongoDB.

| Request | X-Cache | Sales tile ms | Dues tile ms |
|---|---|---|---|
| first request | sales=MISS, dues=MISS | 11.52 | 11.83 |
| second request | sales=HIT, dues=HIT | 1.68 | 1.47 |
| after payment.recorded event | sales=MISS, dues=MISS | 10.19 | 9.87 |
| repeat | sales=HIT, dues=HIT | 1.8 | 1.49 |
| Redis unavailable | sales=BYPASS, dues=BYPASS | 5.73 | 5.97 |
