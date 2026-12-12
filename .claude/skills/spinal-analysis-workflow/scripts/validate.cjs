#!/usr/bin/env node
'use strict';
/**
 * Checks an analytic config with the module itself — the same checks the builder runs on save —
 * plus a few warnings the module leaves to run time.
 *
 *   node validate.cjs <config.json> [more.json …] [--macros <macros.json>]
 *
 * A file can also be a macro ({ name, blocks }), a list of macros, or an export bundle
 * ({ format: "spinal-analysis-export", analysis, macros }). The MACRO blocks of an analytic are
 * checked against the macros given with --macros (a macro, a list of macros or a bundle) and
 * those of its own bundle; without them only their refs are checked — the BOS checks the rest on save.
 *
 * Exit code 0 when every file is valid (warnings allowed), 1 otherwise, 2 when the module cannot
 * be found. The module is looked up in $SPINAL_MODEL_ANALYSIS, then in the folders above this
 * script (the skill ships inside the module's repository), then from the current directory.
 */
const fs = require('node:fs');
const path = require('node:path');

function findModule() {
  const candidates = [];
  if (process.env.SPINAL_MODEL_ANALYSIS) candidates.push(path.resolve(process.env.SPINAL_MODEL_ANALYSIS));
  for (let dir = __dirname; dir !== path.dirname(dir); dir = path.dirname(dir)) {
    const manifest = path.join(dir, 'package.json');
    if (fs.existsSync(manifest) && JSON.parse(fs.readFileSync(manifest, 'utf8')).name === 'spinal-model-analysis') {
      candidates.push(dir);
      break;
    }
  }
  try {
    candidates.push(path.dirname(require.resolve('spinal-model-analysis/package.json', { paths: [process.cwd()] })));
  } catch {
    // not installed from the current directory
  }
  return candidates.find((dir) => fs.existsSync(path.join(dir, 'dist', 'index.js')));
}

const moduleDir = findModule();
if (!moduleDir) {
  console.error(
    'spinal-model-analysis (built) was not found: set SPINAL_MODEL_ANALYSIS to its folder, or run this from a ' +
    'project that depends on it. Without it, load the config in the builder and save: it lists the same errors.'
  );
  process.exit(2);
}

// The module logs while it loads and validates; keep the output to the verdict.
const log = console.log;
for (const level of ['log', 'warn', 'info']) console[level] = () => undefined;
const analysis = require(path.join(moduleDir, 'dist'));
const registry = analysis.ALGORITHM_REGISTRY;

const CONTAINERS = ['subWorkflow', 'thenWorkflow', 'elseWorkflow'];

/** Every block of a workflow, containers included, with its path. */
function* walk(blocks, at) {
  for (const block of Array.isArray(blocks) ? blocks : []) {
    const where = `${at}.${block.ref}`;
    yield [block, where];
    for (const key of CONTAINERS) if (block[key]) yield* walk(block[key].blocks, `${where}.${key}`);
  }
}

function warningsOf(config) {
  const warnings = [];
  // Registers, the input workflow and COV triggers (what they watch) are checked by the module itself.
  // A resolver with several last blocks and no "outputRef" is refused by the module itself.
  if (!config.triggers?.length) warnings.push('no trigger: the analytic only runs when it is executed by hand');
  if (!config.anchorNodeId) warnings.push('no "anchorNodeId": the entity the analytic starts from must be chosen in the builder before saving');
  return warnings;
}

const files = [];
const macroFiles = [];
const args = process.argv.slice(2);
for (let index = 0; index < args.length; index++) {
  if (args[index] === '--macros') macroFiles.push(args[++index]);
  else files.push(args[index]);
}
if (files.length === 0 || macroFiles.some((file) => !file)) {
  console.error('usage: node validate.cjs <config.json> [more.json …] [--macros <macros.json>]');
  process.exit(2);
}

const factory = analysis.spinalAnalysisFactoryService;
const isBundle = (value) => value && typeof value === 'object' && value.format === 'spinal-analysis-export';
const isMacro = (value) => value && typeof value === 'object' && !Array.isArray(value)
  && Array.isArray(value.blocks) && value.analysisName === undefined && !isBundle(value);
/** The macro configs a file holds: a macro, a list of macros, or a bundle's. */
const macrosOf = (value) => (Array.isArray(value) ? value : isBundle(value) ? value.macros ?? [] : isMacro(value) ? [value] : []);
const callsMacro = (config) => ['worknodeResolver', 'inputWorkflow', 'executionWorkflow']
  .some((workflow) => [...walk(config?.[workflow]?.blocks, workflow)].some(([block]) => block.algorithmName === 'MACRO'));

// The macros given with --macros: what the MACRO blocks of the files are checked against.
let known = new Map();
let failed = false;
for (const file of macroFiles) {
  try {
    const built = factory.macroCatalogOf(macrosOf(JSON.parse(fs.readFileSync(file, 'utf8'))), known);
    known = built.macros;
    for (const error of built.errors) {
      log(`✖ ${file}: ${error}`);
      failed = true;
    }
  } catch (error) {
    log(`✖ ${file}: not valid JSON — ${error.message}`);
    failed = true;
  }
}

for (const file of files) {
  let config;
  try {
    config = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    log(`✖ ${file}: not valid JSON — ${error.message}`);
    failed = true;
    continue;
  }
  let errors;
  let warnings = [];
  if (isMacro(config) || Array.isArray(config)) {
    // A macro, or a list of macros: each checked as the BOS checks it on save.
    errors = factory.macroCatalogOf(macrosOf(config), known).errors;
  } else {
    const own = factory.macroCatalogOf(macrosOf(config), known);
    const target = isBundle(config) ? config.analysis ?? {} : config;
    const macros = own.macros.size > 0 ? own.macros : undefined;
    errors = [...own.errors, ...factory.validateConfig(target, { macros })];
    warnings = warningsOf(target);
    if (!macros && callsMacro(target)) {
      warnings.push('it calls macros: only their refs are checked here — give the macros with --macros, or let the BOS check on save');
    }
  }
  log(`${errors.length ? '✖' : '✔'} ${file}: ${errors.length} error(s), ${warnings.length} warning(s)`);
  for (const error of errors) log(`  error   ${error}`);
  for (const warning of warnings) log(`  warning ${warning}`);
  if (errors.length) failed = true;
}
process.exit(failed ? 1 : 0);
