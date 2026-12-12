'use strict';
/**
 * Generates the block reference of the "spinal-analysis-workflow" skill from the built module, so
 * what an assistant reads about the blocks is always what the module runs:
 *
 *   .claude/skills/spinal-analysis-workflow/reference/blocks.md         one line per block
 *   .claude/skills/spinal-analysis-workflow/reference/blocks/<CAT>.md   every block of a category, in full
 *
 * Run by `npm run build` (after tsc). Never edit the generated files by hand.
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, '.claude', 'skills', 'spinal-analysis-workflow', 'reference');
const { getAlgorithmCatalog, VERSION } = require(path.join(ROOT, 'dist'));

const english = getAlgorithmCatalog('en');
const french = getAlgorithmCatalog('fr');
const frenchLabel = new Map(Object.values(french.algorithms).flat().map((block) => [block.name, block.label]));

const GENERATED = '<!-- Generated from the module by scripts/build-skill-reference.cjs (npm run build). Do not edit. -->';

/** The first sentence of a description, as the one-line summary of the index. */
const summary = (description) => {
  const text = description.replace(/\s+/g, ' ').trim();
  const end = text.search(/[.!?](\s|$)/);
  const sentence = end === -1 ? text : text.slice(0, end + 1);
  return sentence.length > 200 ? `${sentence.slice(0, 197)}…` : sentence;
};

const inputSignature = (input) =>
  `${input.variadic ? '...' : ''}${input.name}${input.required === false ? '?' : ''}: ${input.types.join(' | ')}`;

const signature = (block) => `(${block.inputs.map(inputSignature).join(', ')}) → ${block.outputType}`;

const parameterNames = (block) =>
  block.parameters.map((parameter) => `${parameter.name}${parameter.required ? '*' : ''}`).join(', ');

/** What a parameter's text must be (IAlgorithmParameter.format): a wrong static value is refused on save. */
const FORMATS = {
  regex: 'a regular expression',
  regexFlags: 'regex flags',
  nodePath: 'a path, one step per line',
  serverId: 'the server id of a node of this BOS',
  contextName: 'the name of a context of this BOS',
};

const parameterDetail = (parameter) => {
  const facts = [parameter.type, parameter.required ? 'required' : 'optional'];
  if (FORMATS[parameter.format]) facts.push(FORMATS[parameter.format]);
  if (parameter.options) facts.push(`one of ${parameter.options.map((option) => JSON.stringify(option)).join(', ')}`);
  if (parameter.default !== undefined) facts.push(`default ${JSON.stringify(parameter.default)}`);
  return `- \`${parameter.name}\` (${facts.join(', ')}) — ${parameter.description}`;
};

/** What a block does when the analysis is replayed at past times (the builder's « Rejouer »). */
const REPLAY = {
  history: 'writes its point at the replayed run\'s time (a preview only lists it).',
  state: 'not run — it changes the present (a current value, an attribute, the graph or a file).',
  external: 'not run — it acts outside (mail, HTTP call, ticket, network check).',
  present: 'runs, but reads today\'s value for every past run — it has no history.',
  rewind: 'reads the value the endpoint had at the replayed run\'s time, from its timeseries.',
  depends: 'a GET or HEAD runs (today\'s answer, unless the URL holds the run\'s time); any other method is not run.',
};

/** A block that costs far more than its neighbours (AlgorithmCost): why, and what to use instead. */
const costDetail = (cost) =>
  `Costly: it ${cost.reason}.${cost.alternative ? ` Prefer ${cost.alternative.name} ${cost.alternative.when}.` : ''}`;

const blockDetail = (block) => [
  `## ${block.name}`,
  '',
  `${block.label} · French label in the builder: « ${frenchLabel.get(block.name) ?? block.label} »`,
  '',
  `\`${block.name}${signature(block)}\``,
  '',
  block.description,
  '',
  ...(block.cost ? [costDetail(block.cost), ''] : []),
  ...(block.inputs.length > 0
    ? [
      'Inputs, in this order:',
      ...block.inputs.map((input, index) =>
        `${index + 1}. \`${input.name}\` (${input.types.join(' | ')}${input.required === false ? ', optional' : ''}` +
        `${input.variadic ? ', one or more' : ''}) — ${input.description}`),
    ]
    : ['Inputs: none.']),
  '',
  ...(block.parameters.length > 0 ? ['Parameters:', ...block.parameters.map(parameterDetail)] : ['Parameters: none.']),
  '',
  ...(block.replay ? [`In a replay: ${REPLAY[block.replay]}`, ''] : []),
].join('\n');

const index = [
  GENERATED,
  '# Blocks — index',
  '',
  `${english.count} blocks, from spinal-model-analysis ${VERSION}. One line each: \`NAME(inputs) → output\` · parameters (\`*\` = required) — what it does.`,
  'An input marked `?` is optional, `...` takes one or more. Read `blocks/<CATEGORY>.md` for the full description,',
  'the parameter choices and defaults of the blocks you use — block and parameter names must match exactly.',
  '',
];
fs.rmSync(path.join(OUT, 'blocks'), { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'blocks'), { recursive: true });

for (const category of english.categories) {
  const blocks = english.algorithms[category.id];
  index.push(`## ${category.label} — \`blocks/${category.id}.md\``, '', category.description, '');
  for (const block of blocks) {
    const parameters = parameterNames(block);
    const costly = block.cost
      ? ` **Costly**${block.cost.alternative ? `: prefer ${block.cost.alternative.name} when it fits` : ''}.`
      : '';
    index.push(`- \`${block.name}${signature(block)}\`${parameters ? ` · ${parameters}` : ''} — ${summary(block.description)}${costly}`);
  }
  index.push('');
  fs.writeFileSync(
    path.join(OUT, 'blocks', `${category.id}.md`),
    [GENERATED, `# ${category.label} (${category.id})`, '', category.description, '', ...blocks.map(blockDetail)].join('\n')
  );
}
fs.writeFileSync(path.join(OUT, 'blocks.md'), index.join('\n'));
console.log(`skill reference: ${english.count} blocks in ${english.categories.length} categories → ${path.relative(ROOT, OUT)}`);

// The block list of docs/ARCHITECTURE.md, between its two markers: always the catalog of this build.
const ARCHITECTURE = path.join(ROOT, 'docs', 'ARCHITECTURE.md');
const CATALOG_START = '<!-- catalog:start — generated by scripts/build-skill-reference.cjs (npm run build). Do not edit. -->';
const CATALOG_END = '<!-- catalog:end -->';
const architecture = fs.existsSync(ARCHITECTURE) ? fs.readFileSync(ARCHITECTURE, 'utf8') : '';
const start = architecture.indexOf(CATALOG_START);
const end = architecture.indexOf(CATALOG_END);
if (start >= 0 && end > start) {
  const list = [
    `${english.count} blocks in ${english.categories.length} categories, spinal-model-analysis ${VERSION}:`,
    '',
    '| Category | Blocks |',
    '|---|---|',
    ...english.categories.map((category) =>
      `| ${category.label} (\`${category.id}\`) | ${english.algorithms[category.id].map((block) => `\`${block.name}\``).join(', ')} |`),
  ];
  fs.writeFileSync(ARCHITECTURE, `${architecture.slice(0, start + CATALOG_START.length)}\n${list.join('\n')}\n${architecture.slice(end)}`);
  console.log('architecture guide: block list updated → docs/ARCHITECTURE.md');
}
