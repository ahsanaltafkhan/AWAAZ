// Section 6.2: generated from docs/report/performance_evidence/explain.json (scripts/explain.ts).
const fs = require('fs');
const path = require('path');
const { h2, p, table, pending } = require('../lib');

module.exports = () => {
  const f = path.join(__dirname, '../../performance_evidence/explain.json');
  if (!fs.existsSync(f)) return [h2('MongoDB indexes and EXPLAIN'), pending('run apps/api/scripts/explain.ts')];
  const { meta, rows } = JSON.parse(fs.readFileSync(f, 'utf8'));
  return [
    h2('MongoDB indexes and EXPLAIN'),
    p('Every main query has a compound index that starts with tenantId, which matches how the tenant plugin filters. The customer portal index starts with customerPhone because portal reads cross businesses. To show the effect, apps/api/scripts/explain.ts generates a separate database and runs each query twice with explain("executionStats"): once forced to a collection scan with the hint {$natural: 1}, and once with the planner\'s choice.'),
    p(`Run at ${meta.generatedAt.replace('T', ' ').slice(0, 16)} UTC on MongoDB ${meta.mongo} with ${meta.invoices.toLocaleString('en')} invoices and ${meta.customers.toLocaleString('en')} customers in ${meta.tenants} businesses.`),
    ...table(['Query', 'Mode', 'Plan', 'Index', 'Keys', 'Docs', 'Ret.', 'ms'],
      rows.map((r) => [r.query, r.mode.replace(' (no index)', ''), r.stage, r.index, r.keysExamined, r.docsExamined, r.returned, r.ms]),
      [3, 1.6, 2.2, 3, 0.8, 0.8, 0.7, 0.6], 'EXPLAIN executionStats: collection scan versus index (from performance_evidence/explain.json)'),
    p('With the index, the documents examined equal the documents returned (or are close to it), instead of all 20,000 invoices. For the latest 50 invoices, the index also delivers the sort order, so the SORT stage disappears from the plan. On this data set the absolute times are small. The deciding difference is the work per query, which with a collection scan grows with every business added to the shared database.'),
  ];
};
