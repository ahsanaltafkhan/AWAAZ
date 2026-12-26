// Writes the action catalogue and its JSON Schema to docs/action-catalogue.json, for the report.
// Run: npm run export:catalogue
import fs from 'node:fs';
import path from 'node:path';
import { CATALOGUE, intentJsonSchema } from '../src/modules/voice/catalogue';

const file = path.resolve(__dirname, '../../docs/action-catalogue.json');
fs.writeFileSync(file, `${JSON.stringify({ catalogue: CATALOGUE, jsonSchema: intentJsonSchema() }, null, 2)}\n`);
console.log(`${Object.keys(CATALOGUE).length} actions -> ${file}`);
