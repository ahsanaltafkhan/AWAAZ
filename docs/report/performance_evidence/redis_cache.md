# Dashboard cache HIT/MISS (vitest run 2026-12-26T08:09:09.927Z)

Times are measured inside the API (Server-Timing header), local Redis and MongoDB.

| Request | X-Cache | Sales tile ms | Dues tile ms |
|---|---|---|---|
| first request | sales=MISS, dues=MISS | 36.73 | 36.18 |
| second request | sales=HIT, dues=HIT | 3.75 | 3.26 |
| after payment.recorded event | sales=MISS, dues=MISS | 18.35 | 18.97 |
| repeat | sales=HIT, dues=HIT | 2.22 | 2.03 |
| Redis unavailable | sales=BYPASS, dues=BYPASS | 11.35 | 11.59 |
