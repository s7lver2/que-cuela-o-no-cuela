#!/usr/bin/env node
/**
 * merge-data.mjs — fusiona src/data/*.json en src/statements.json solo si el
 * conjunto completo es válido.
 *
 * Uso:
 *   node scripts/merge-data.mjs
 *   node scripts/merge-data.mjs --data-dir <dir> --output <file>
 *
 * Validaciones (todas obligatorias antes de escribir):
 *   - existen y son JSON válidos los cinco bloques: programacion, ia, diseno,
 *     actualidad, economia
 *   - 100 registros, 50 true / 50 false
 *   - reparto por tema: programacion 30 (15/15), ia 25 (13/12), diseno 15 (7/8),
 *     actualidad 15 (8/7), economia 15 (7/8)
 *   - esquema por registro (ids, topics, booleans, longitudes, source.title/url https)
 *   - IDs únicos y statements únicos (comparando también una versión normalizada)
 *   - ausencia de "</script>" en los JSON crudos y en los datos
 *
 * Si algo falla: no escribe nada, imprime un reporte detallado y sale 1.
 * Si todo pasa: escribe de forma atómica (temporal + rename) y es idempotente
 * (si el contenido ya es idéntico, no reescribe).
 */

import { mkdir, readdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCRIPT_CLOSE, TOPIC_NAMES, TOPICS, summarize, validateRecord } from './check-block.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_DATA_DIR = join(ROOT, 'src', 'data');
const DEFAULT_OUTPUT = join(ROOT, 'src', 'statements.json');
const EXPECTED_TOTAL = 100;
const EXPECTED_TRUE = 50;
const EXPECTED_FALSE = 50;

const PREFIX_TO_TOPIC = Object.fromEntries(
  Object.entries(TOPICS).map(([topic, config]) => [config.prefix, topic]),
);

function parseArgs(argv) {
  const options = { dataDir: DEFAULT_DATA_DIR, output: DEFAULT_OUTPUT, help: false };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else if (arg === '--data-dir') {
      options.dataDir = resolve(argv[++i] ?? '');
    } else if (arg === '--output') {
      options.output = resolve(argv[++i] ?? '');
    } else {
      throw new Error(`argumento no reconocido: ${arg}`);
    }
  }

  if (!options.dataDir || !options.output) {
    throw new Error('--data-dir y --output requieren un valor');
  }

  return options;
}

function displayPath(path) {
  const relativePath = relative(ROOT, path);
  return relativePath.startsWith('..') ? path : relativePath;
}

function normalizeStatement(value) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function shorten(value, max = 80) {
  const text = String(value);
  return text.length <= max ? text : `${text.slice(0, max)}…`;
}

async function collectDataset(dataDir) {
  const errors = [];
  const warnings = [];
  const entries = [];

  let directoryEntries;
  try {
    directoryEntries = await readdir(dataDir, { withFileTypes: true });
  } catch (error) {
    return {
      entries,
      errors: [`No se puede leer el directorio de datos ${dataDir}: ${error.message}`],
      warnings,
    };
  }

  const expectedFiles = TOPIC_NAMES.map((topic) => `${topic}.json`);
  const jsonFiles = directoryEntries
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.json'))
    .map((entry) => entry.name)
    .sort();

  for (const extra of jsonFiles.filter((name) => !expectedFiles.includes(name))) {
    errors.push(`Archivo no esperado en ${dataDir}: ${extra} (se esperaban solo: ${expectedFiles.join(', ')})`);
  }

  for (const topic of TOPIC_NAMES) {
    const file = join(dataDir, `${topic}.json`);
    const name = `${topic}.json`;

    let raw;
    try {
      raw = await readFile(file, 'utf8');
    } catch {
      errors.push(`Falta el archivo obligatorio: ${displayPath(file)}`);
      continue;
    }

    if (SCRIPT_CLOSE.test(raw)) {
      errors.push(`${name}: contiene "</script>" en el JSON crudo`);
    }

    let data;
    try {
      data = JSON.parse(raw);
    } catch (error) {
      errors.push(`${name}: JSON inválido: ${error.message}`);
      continue;
    }

    if (!Array.isArray(data)) {
      errors.push(`${name}: debe ser un array JSON`);
      continue;
    }

    data.forEach((record, index) => {
      const result = validateRecord(record, index, { prefix: `${name}: `, warnSoft: true });
      errors.push(...result.errors);
      warnings.push(...result.warnings);

      if (typeof record === 'object' && record !== null && !Array.isArray(record) && record.topic !== topic) {
        errors.push(`${name}: records[${index}].topic es "${record.topic}", pero este archivo es para "${topic}"`);
      }
    });

    for (const [index, record] of data.entries()) {
      if (record && typeof record === 'object' && !Array.isArray(record)) {
        entries.push({ record, file: name, index });
      }
    }
  }

  // IDs únicos.
  const seenIds = new Map();
  for (const entry of entries) {
    const id = entry.record.id;
    if (typeof id !== 'string') continue;
    if (seenIds.has(id)) {
      const previous = seenIds.get(id);
      errors.push(`ID duplicado: "${id}" (${previous.file}[${previous.index}] y ${entry.file}[${entry.index}])`);
    } else {
      seenIds.set(id, entry);
    }
  }

  // Statements únicos (exactos y normalizados).
  const seenStatements = new Map();
  const seenNormalized = new Map();
  for (const entry of entries) {
    const statement = entry.record.statement;
    if (typeof statement !== 'string') continue;

    if (seenStatements.has(statement)) {
      const previous = seenStatements.get(statement);
      errors.push(`Afirmación duplicada exacta: "${shorten(statement, 70)}" (${previous.file}[${previous.index}] y ${entry.file}[${entry.index}])`);
    } else {
      seenStatements.set(statement, entry);
    }

    const key = normalizeStatement(statement);
    if (seenNormalized.has(key)) {
      const previous = seenNormalized.get(key);
      errors.push(`Afirmación duplicada (normalizada): "${shorten(statement, 70)}" (${previous.file}[${previous.index}] y ${entry.file}[${entry.index}])`);
    } else {
      seenNormalized.set(key, entry);
    }
  }

  // Aviso si un ID usa el prefijo de otro tema (no bloquea: puede ser intencionado).
  for (const entry of entries) {
    const match = /^([a-z]+)-(\d+)$/i.exec(entry.record.id ?? '');
    if (!match) continue;
    const idTopic = PREFIX_TO_TOPIC[match[1].toLowerCase()];
    if (idTopic && idTopic !== entry.record.topic) {
      warnings.push(`${entry.file}[${entry.index}]: ${entry.record.id} usa el prefijo de "${idTopic}" pero el topic es "${entry.record.topic}"`);
    }
  }

  return { entries, errors, warnings };
}

function datasetReport(entries) {
  const records = entries.map((entry) => entry.record);
  const counts = summarize(records);
  const lines = [];
  lines.push(`  Esperado: ${EXPECTED_TOTAL} registros (${EXPECTED_TRUE} true / ${EXPECTED_FALSE} false)`);
  lines.push(`  Encontrado: ${counts.total} registros (${counts.true} true / ${counts.false} false)`);
  lines.push('');
  lines.push('  Tema          Encontrado   Esperado   V/M encontrados   V/M esperados');
  lines.push('  -------------- ---------- ---------- ----------------- ---------------');

  for (const topic of TOPIC_NAMES) {
    const expected = TOPICS[topic];
    const found = counts.byTopic.get(topic) ?? { total: 0, true: 0, false: 0 };
    const foundLabel = `${found.total}`.padStart(10);
    const expectedLabel = String(expected.total).padStart(10);
    const foundVM = `${found.true}/${found.false}`.padStart(17);
    const expectedVM = `${expected.true}/${expected.false}`.padStart(15);
    lines.push(`  ${topic.padEnd(14)} ${foundLabel} ${expectedLabel} ${foundVM} ${expectedVM}`);
  }

  return lines.join('\n');
}

function printReport(entries, errors, warnings, output) {
  console.error(`FALLO: el dataset no es válido; NO se ha escrito ${displayPath(output)}`);
  console.error('');
  console.error(datasetReport(entries));
  console.error('');
  console.error(`Errores (${errors.length}):`);
  for (const error of errors) console.error(`  - ${error}`);
  if (warnings.length > 0) {
    console.error('');
    console.error(`Advertencias (${warnings.length}):`);
    for (const warning of warnings) console.error(`  - ${warning}`);
  }
}

function printSuccess(entries, output, { changed }) {
  const records = entries.map((entry) => entry.record);
  const counts = summarize(records);

  console.log(`OK: ${counts.total} statements (${counts.true} true / ${counts.false} false)`);
  for (const topic of TOPIC_NAMES) {
    const found = counts.byTopic.get(topic) ?? { total: 0, true: 0, false: 0 };
    console.log(`  ${topic.padEnd(14)} ${String(found.total).padStart(3)}  (${found.true} true / ${found.false} false)`);
  }
  console.log(
    `${changed ? 'Escrito' : 'Sin cambios'}: ${displayPath(output)} (${counts.total} registros, ${(Buffer.byteLength(JSON.stringify(records, null, 2)) / 1024).toFixed(1)} KB)`,
  );
}

export async function mergeData({ dataDir = DEFAULT_DATA_DIR, output = DEFAULT_OUTPUT } = {}) {
  const { entries, errors, warnings } = await collectDataset(dataDir);
  const records = entries.map((entry) => entry.record);
  const counts = summarize(records);

  if (counts.total !== EXPECTED_TOTAL) {
    errors.push(`Total incorrecto: se esperaban ${EXPECTED_TOTAL} registros y hay ${counts.total}`);
  }
  if (counts.true !== EXPECTED_TRUE || counts.false !== EXPECTED_FALSE) {
    errors.push(`Reparto true/false incorrecto: se esperaban ${EXPECTED_TRUE}/${EXPECTED_FALSE} y hay ${counts.true}/${counts.false}`);
  }

  for (const topic of TOPIC_NAMES) {
    const expected = TOPICS[topic];
    const found = counts.byTopic.get(topic) ?? { total: 0, true: 0, false: 0 };
    if (found.total !== expected.total) {
      errors.push(`${topic}: se esperaban ${expected.total} registros, hay ${found.total}`);
    }
    if (found.true !== expected.true || found.false !== expected.false) {
      errors.push(`${topic}: se esperaban ${expected.true} true / ${expected.false} false, hay ${found.true} / ${found.false}`);
    }
  }

  if (errors.length > 0) {
    printReport(entries, errors, warnings, output);
    return { ok: false, errors, warnings, counts, output };
  }

  const topicOrder = new Map(TOPIC_NAMES.map((topic, index) => [topic, index]));
  const numericId = (id) => Number(/(\d+)\s*$/.exec(id)?.[1] ?? 0);

  const sorted = [...entries].sort((a, b) => {
    const topicDiff = (topicOrder.get(a.record.topic) ?? 99) - (topicOrder.get(b.record.topic) ?? 99);
    if (topicDiff !== 0) return topicDiff;
    const idDiff = numericId(a.record.id) - numericId(b.record.id);
    if (idDiff !== 0) return idDiff;
    return a.record.id.localeCompare(b.record.id);
  });

  const payload = sorted.map((entry) => entry.record);
  const json = `${JSON.stringify(payload, null, 2)}\n`;

  let existing = null;
  try {
    existing = await readFile(output, 'utf8');
  } catch {
    existing = null;
  }

  if (existing === json) {
    printSuccess(entries, output, { changed: false });
    return { ok: true, changed: false, errors, warnings, counts, output, payload };
  }

  await mkdir(dirname(output), { recursive: true });

  const temp = join(dirname(output), `.${basename(output)}.${process.pid}.${Date.now()}.tmp`);
  try {
    await writeFile(temp, json, 'utf8');
    await rename(temp, output);
  } catch (error) {
    await unlink(temp).catch(() => {});
    console.error(`FALLO: no se pudo escribir ${displayPath(output)}: ${error.message}`);
    return { ok: false, errors: [...errors, `Error de escritura: ${error.message}`], warnings, counts, output };
  }

  printSuccess(entries, output, { changed: true });
  return { ok: true, changed: true, errors, warnings, counts, output, payload };
}

function printUsage() {
  console.log(`Uso: node scripts/merge-data.mjs [--data-dir <dir>] [--output <file>]

Lee los cinco bloques de <dir> (por defecto src/data), valida el conjunto
completo (100 registros, 50/50, reparto por tema, esquema, IDs/statements
únicos y URLs https) y, solo si todo pasa, escribe <file>
(by defecto src/statements.json) de forma atómica y con reemplazo seguro.

Si algo falla, no escribe y sale con código 1 y un reporte detallado.`);
}

async function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`Error: ${error.message}`);
    printUsage();
    return 1;
  }

  if (options.help) {
    printUsage();
    return 0;
  }

  const result = await mergeData(options);
  return result.ok ? 0 : 1;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  process.exitCode = await main();
}