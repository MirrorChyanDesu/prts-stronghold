import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { META_COMPS } from '../../src/data/strongholdData';
import { metaCompGuideToWorkshopLineup } from '../../src/desktop/lineupWorkshopModel';
import { sanitizeLegacyReferenceImageUrl, validLineup } from '../../src/shared/lineupValidator.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const API_BASE = (process.env.PRTS_API_BASE || 'https://api.arknightsprts.ggff.net').replace(/\/+$/, '');
const TOKEN_PATH = process.env.PRTS_ADMIN_TOKEN_FILE || path.join(REPO_ROOT, 'work/secrets/cloudflare-admin-token.txt');

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const items = META_COMPS.map((comp) => {
    const converted = metaCompGuideToWorkshopLineup(comp);
    const cleaned = {
      ...converted,
      id: comp.id,
      origin: 'builtin' as const,
      summary: {
        ...converted.summary,
        referenceImageUrl: sanitizeLegacyReferenceImageUrl(converted.summary.referenceImageUrl),
      },
    };
    if (!validLineup(cleaned)) {
      throw new Error(`Converted builtin comp failed validLineup: ${comp.id} (${comp.title})`);
    }
    return cleaned;
  });

  console.log(`Prepared ${items.length} built-in comps (all validLineup=true).`);
  if (dryRun) {
    console.log('Dry-run mode: skipping remote upload.');
    return;
  }

  const adminToken = (process.env.PRTS_ADMIN_TOKEN || fs.readFileSync(TOKEN_PATH, 'utf8')).trim();
  if (!adminToken) {
    throw new Error(`Missing admin token at ${TOKEN_PATH}`);
  }

  const resp = await fetch(`${API_BASE}/v1/admin/comps/seed`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ items }),
  });

  const body = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(`Seed failed: HTTP ${resp.status} ${JSON.stringify(body)}`);
  }
  console.log('Seed response:', JSON.stringify(body));

  const syncResp = await fetch(`${API_BASE}/v1/comps/sync`);
  const syncData = await syncResp.json();
  console.log(`Live /v1/comps/sync -> ok=${syncData.ok}, total items=${syncData.items?.length ?? 0}`);
  const sample = (syncData.items || []).slice(0, 3).map((x: { id: string; title: string; sourceKind: string }) => `${x.id}(${x.sourceKind})`);
  console.log('Sample seeded items:', sample.join(', '));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
