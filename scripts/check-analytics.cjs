#!/usr/bin/env node
'use strict';
/**
 * Migration check from the command line: which analytics a save would refuse with THIS module
 * (its dist/ build), and the fixes proposed — before a BOS is upgraded to it, or after.
 *
 *   node scripts/check-analytics.cjs <source> [--token T] [--locale fr|en] [--json] [--out DIR]
 *
 * <source> is either
 *   - an API base URL (http://localhost:10106): its analytics are read with
 *     GET /api/v1/analysis/contexts and GET /api/v1/analysis/contexts/:id/analytics — read only;
 *   - a JSON file: a list of analysis configs, or a GET /contexts/:id/analytics answer ({ data: [...] }).
 *
 * --token   a bearer token, for an API that asks for one (or env SPINAL_API_TOKEN)
 * --locale  the language of the fix descriptions (default fr)
 * --json    prints the report as JSON instead of text
 * --out     writes each fixed config to DIR/<analysisId or name>.fixed.json, to review and save
 *           (PUT /api/v1/analysis/analytics/:id, or « Importer une analyse » in the builder)
 *
 * Exit code: 0 when every analytic passes, 1 when some would be refused, 2 when the source
 * could not be read. Nothing is written to the BOS.
 */
const fs = require('fs');
const path = require('path');

const mod = require(path.resolve(__dirname, '..', 'dist'));

function parseArgs(argv) {
  const args = { locale: 'fr', json: false, token: process.env.SPINAL_API_TOKEN };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--token') args.token = argv[++i];
    else if (arg === '--locale') args.locale = argv[++i];
    else if (arg === '--json') args.json = true;
    else if (arg === '--out') args.out = argv[++i];
    else if (arg === '-h' || arg === '--help') args.help = true;
    else rest.push(arg);
  }
  args.source = rest[0];
  return args;
}

async function getJSON(url, token) {
  const response = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!response.ok) throw new Error(`GET ${url}: HTTP ${response.status} ${await response.text().catch(() => '')}`.trim());
  return response.json();
}

/** The analytics of the source: [{ contextId?, config }]. */
async function readAnalytics(source, token) {
  if (/^https?:\/\//i.test(source)) {
    const base = source.replace(/\/+$/, '');
    const contexts = (await getJSON(`${base}/api/v1/analysis/contexts`, token)).data ?? [];
    const analytics = [];
    for (const context of contexts) {
      const configs = (await getJSON(`${base}/api/v1/analysis/contexts/${context.id}/analytics`, token)).data ?? [];
      for (const config of configs) analytics.push({ contextId: context.id, config });
    }
    return analytics;
  }
  const content = JSON.parse(fs.readFileSync(source, 'utf8'));
  const configs = Array.isArray(content) ? content : Array.isArray(content?.data) ? content.data : [content];
  return configs.map((config) => ({ config }));
}

const VERDICT_TEXT = {
  ok: 'OK',
  fixable: 'REFUSÉE — corrigeable',
  manual: 'REFUSÉE — à corriger à la main',
  unreadable: 'ILLISIBLE',
};

function printReport(report) {
  const { counts } = report;
  console.log(`Contrôle de migration — module ${report.moduleVersion} — ${report.analytics.length} analyse(s)`);
  console.log(`  ok ${counts.ok} · corrigeables ${counts.fixable} · à la main ${counts.manual} · illisibles ${counts.unreadable}`);
  for (const check of report.analytics) {
    if (check.verdict === 'ok') continue;
    console.log(`\n■ ${check.analysisName} (${check.contextName}${check.analysisId ? `, id ${check.analysisId}` : ''}) — ${VERDICT_TEXT[check.verdict]}`);
    for (const error of check.errors) console.log(`    refus : ${error}`);
    for (const fix of check.fixes) {
      console.log(`    correction${fix.effect === 'check' ? ' (à vérifier)' : ''} — ${fix.path} : ${fix.description}`);
    }
    for (const error of check.fixes.length ? check.remainingErrors : []) console.log(`    reste : ${error}`);
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.source) {
    const lines = fs.readFileSync(__filename, 'utf8').split('\n');
    const start = lines.indexOf('/**') + 1;
    console.log(lines.slice(start, lines.indexOf(' */', start)).map((line) => line.replace(/^ \*\s?/, '')).join('\n'));
    process.exit(args.source ? 0 : 2);
  }
  let analytics;
  try {
    analytics = await readAnalytics(args.source, args.token);
  } catch (error) {
    console.error(`Could not read the analytics: ${error.message}`);
    process.exit(2);
  }

  const checks = analytics.map(({ contextId, config }) => ({
    analysisId: config.analysisId,
    analysisName: config.analysisName,
    contextId,
    contextName: config.contextName,
    active: config.status === undefined ? undefined : config.status === 'Active',
    ...mod.spinalAnalysisMigrationService.checkConfig(config, { locale: args.locale }),
  }));
  const report = mod.buildMigrationReport(checks);

  if (args.out) {
    fs.mkdirSync(args.out, { recursive: true });
    for (const check of report.analytics) {
      if (!check.fixedConfig) continue;
      const name = String(check.analysisId ?? check.analysisName).replace(/[^\w.-]+/g, '_');
      fs.writeFileSync(path.join(args.out, `${name}.fixed.json`), JSON.stringify(check.fixedConfig, null, 2));
    }
  }

  if (args.json) console.log(JSON.stringify(report, null, 2));
  else printReport(report);
  process.exit(report.analytics.some((check) => check.verdict !== 'ok') ? 1 : 0);
}

main();
