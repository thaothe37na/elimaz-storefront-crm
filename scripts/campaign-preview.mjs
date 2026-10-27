// Local fixture-only preview; never copies environment/data from the original storefront.
import { spawn } from 'node:child_process';
import { scryptSync } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const salt = '0123456789abcdef0123456789abcdef';
const hash = scryptSync('CampaignPreview2026!', salt, 64).toString('hex');
const production = process.argv.includes('--production');
const child = spawn(process.execPath, [fileURLToPath(new URL('../node_modules/next/dist/bin/next', import.meta.url)), production ? 'start' : 'dev', ...(!production ? ['--webpack'] : []), '--hostname', '127.0.0.1', '--port', '4180'], {
 cwd: root, stdio: 'inherit', env: { ...process.env,
  COMMERCE_MODE: 'fixture', DEPLOYMENT_STAGE: 'staging', APP_ORIGIN: 'http://127.0.0.1:4180',
  FIXTURE_DATA_DIR: fileURLToPath(new URL('../.campaign-preview-data', import.meta.url)),
  ADMIN_ACCOUNTS: `preview:${salt}:${hash}`, ADMIN_SESSION_SECRET: 'campaign-preview-only-secret-never-production-2026',
  PROMO_CAMPAIGNS_ENABLED: '1', PROMO_FLASH_ENABLED: '0', PROMO_VOUCHER_ENABLED: '1', LOYALTY_ENABLED: '0',
 } });
console.log('Campaign fixture preview:4180 · preview / CampaignPreview2026! · NO LIVE DATA');
for (const signal of ['SIGINT','SIGTERM']) process.on(signal,()=>child.kill(signal));
child.on('exit',code=>{process.exitCode=code??0;});
