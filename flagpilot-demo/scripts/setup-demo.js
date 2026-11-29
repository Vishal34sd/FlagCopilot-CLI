import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const demoRoot = path.resolve(__dirname, '..');

function loadJson(relPath) {
  const filePath = path.join(demoRoot, relPath);
  return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
}

function main() {
  console.log('\nShopSphere (flagpilot-demo) — Setup & Seed Checklist (Read-Only)\n');

  const dev = loadJson('fixtures/development.json');
  const prod = loadJson('fixtures/production.json');
  const expected = loadJson('fixtures/expected-findings.json');
  const uiSchema = loadJson('schemas/ui-settings.schema.json');
  const checkoutSchema = loadJson('schemas/checkout.schema.json');

  console.log('Validated local fixtures & schemas:');
  console.log(`  - Project:              ${dev.project}`);
  console.log(`  - Development flags:    ${dev.flags.length}`);
  console.log(`  - Production flags:     ${prod.flags.length}`);
  console.log(`  - Expected scan files:  ${expected.scan.expectedFiles.length}`);
  console.log(`  - UI schema required:   ${uiSchema.required.join(', ')}`);
  console.log(`  - Checkout required:    ${checkoutSchema.required.join(', ')}\n`);

  console.log('To mirror ShopSphere in a real Flagsmith project (read-only CLI):');
  console.log('1. Create two environments in Flagsmith: "Development" and "Production".');
  console.log('2. Seed Development flags from fixtures/development.json.');
  console.log('3. Seed Production flags from fixtures/production.json.');
  console.log('4. Do NOT create "missing_loyalty_rewards" (intentionally missing remotely).');
  console.log('5. Keep "unused_promo_banner" in Flagsmith without referencing it in src/.\n');
  console.log('Commands to run:');
  console.log('  flagpilot scan --dir ./flagpilot-demo/src');
  console.log('  flagpilot risk --project <ID> --dir ./flagpilot-demo/src');
  console.log('  flagpilot clean --project <ID> --dir ./flagpilot-demo/src');
  console.log('  flagpilot report --project <ID> --dir ./flagpilot-demo/src --format json');
  console.log('  flagpilot drift --from Development --to Production --project <ID>');
  console.log('  flagpilot guard --env Development --project <ID> --dir ./flagpilot-demo/src');
  console.log('  flagpilot ci --guard --env Development --project <ID> --dir ./flagpilot-demo/src\n');
}

main();
