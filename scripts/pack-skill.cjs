'use strict';
/**
 * Packs the "spinal-analysis-workflow" skill into dist/skill/spinal-analysis-workflow.zip: the file
 * to add to a Claude account's skills (or to share with an organisation), so that an assistant
 * working only in the browser — e.g. the Claude in Chrome side panel — knows the blocks of this
 * version of the module. Share it again with each release.
 *
 * Run by `npm run build`, after the block reference is generated. The zip holds the skill folder
 * itself (spinal-analysis-workflow/SKILL.md, …), stored without compression, entries sorted and
 * dated 1980-01-01: the same skill always gives the same bytes, so the file only changes in git
 * when the skill does.
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SKILL_NAME = 'spinal-analysis-workflow';
const SKILL_DIR = path.join(ROOT, '.claude', 'skills', SKILL_NAME);
const OUT = path.join(ROOT, 'dist', 'skill', `${SKILL_NAME}.zip`);

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Every file under `dir`, as paths relative to it with "/" separators, sorted. */
function listFiles(dir, prefix = '') {
  return fs.readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) => {
      const relative = `${prefix}${entry.name}`;
      if (entry.isDirectory()) return listFiles(path.join(dir, entry.name), `${relative}/`);
      return entry.isFile() ? [relative] : [];
    })
    .sort();
}

// MS-DOS date 1980-01-01 00:00, the earliest a zip can hold: no build time in the file.
const DOS_TIME = 0;
const DOS_DATE = (1 << 5) | 1;
const UTF8_NAMES = 0x0800;
const STORED = 0;

/** A zip archive of `files` ([{ name, data }]), each stored as is. */
function zip(files) {
  const records = [];
  const directory = [];
  let offset = 0;
  for (const { name, data } of files) {
    const nameBytes = Buffer.from(name, 'utf8');
    const crc = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(UTF8_NAMES, 6);
    local.writeUInt16LE(STORED, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(UTF8_NAMES, 8);
    central.writeUInt16LE(STORED, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    // extra field, comment, disk number, attributes: all empty
    central.writeUInt32LE(offset, 42);

    records.push(local, nameBytes, data);
    directory.push(central, nameBytes);
    offset += local.length + nameBytes.length + data.length;
  }
  const directorySize = directory.reduce((size, part) => size + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directorySize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...records, ...directory, end]);
}

if (require.main === module) {
  const files = listFiles(SKILL_DIR).map((relative) => ({
    name: `${SKILL_NAME}/${relative}`,
    data: fs.readFileSync(path.join(SKILL_DIR, ...relative.split('/'))),
  }));
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, zip(files));
  console.log(`skill package: ${files.length} files → ${path.relative(ROOT, OUT)}`);
}

module.exports = { SKILL_NAME, SKILL_DIR, OUT, crc32, listFiles };
