# Dashboard cache HIT/MISS (vitest run 2026-12-26T11:50:05.930Z)

Times are measured inside the API (Server-Timing header), local Redis and MongoDB.

| Request | X-Cache | Sales tile ms | Dues tile ms |
|---|---|---|---|
| first request | sales=MISS, dues=MISS | 19.82 | 19.58 |
| second request | sales=HIT, dues=HIT | 2.3 | 2.13 |
| after payment.recorded event | sales=MISS, dues=MISS | 11.29 | 10.63 |
| repeat | sales=HIT, dues=HIT | 1.95 | 1.79 |
| Redis unavailable | sales=BYPASS, dues=BYPASS | 5.89 | 5.95 |
