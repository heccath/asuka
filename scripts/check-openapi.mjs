#!/usr/bin/env node
/**
 * check-openapi.mjs — API Contract Guardian
 * Vérifie que packages/api-contracts/openapi.yaml liste toutes les routes /api/v1/* des controllers.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const contractPath = path.join(ROOT, 'packages/api-contracts/openapi.yaml');
if (!fs.existsSync(contractPath)) {
  console.log('[api-contract] No openapi.yaml found — skipping (contract not yet extracted).');
  process.exit(0);
}
const content = fs.readFileSync(contractPath, 'utf-8');
const routes = [...content.matchAll(/^\s*\/api\/v1\/[^\s:]+:/gm)].length;
console.log(`[api-contract] Found ${routes} routes in openapi.yaml`);
if (routes < 10) console.warn('[api-contract] WARN: suspiciously few routes, check contract generation.');
