# Dashboard cache HIT/MISS (vitest run 2026-12-26T12:08:48.353Z)

Times are measured inside the API (Server-Timing header), local Redis and MongoDB.

| Request | X-Cache | Sales tile ms | Dues tile ms |
|---|---|---|---|
| first request | sales=MISS, dues=MISS | 9.23 | 8.87 |
| second request | sales=HIT, dues=HIT | 1.11 | 1.01 |
| after payment.recorded event | sales=MISS, dues=MISS | 7.11 | 7.1 |
| repeat | sales=HIT, dues=HIT | 1.27 | 1.14 |
| Redis unavailable | sales=BYPASS, dues=BYPASS | 4.3 | 4.07 |
