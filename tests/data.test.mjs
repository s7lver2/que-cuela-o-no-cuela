import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TOPICS, validateRecord, summarize } from '../scripts/check-block.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DATA_PATH = resolve(ROOT, 'src', 'statements.json');

const EXPECTED = {
  programacion: { total: 30, true: 15, false: 15 },
  ia: { total: 25, true: 13, false: 12 },
  diseno: { total: 15, true: 7, false: 8 },
  actualidad: { total: 15, true: 8, false: 7 },
  economia: { total: 15, true: 7, false: 8 },
};

const MISSING = `No existe ${DATA_PATH} o no es JSON válido. Cuando los cinco bloques estén completos, ejecuta: node scripts/merge-data.mjs (debe producir 100 registros, 50/50).`;

function loadDataset() {
  if (!existsSync(DATA_PATH)) return null;
  try {
    return JSON.parse(readFileSync(DATA_PATH, 'utf8'));
  } catch {
    return null;
  }
}

const dataset = loadDataset();

function requireDataset() {
  assert.ok(dataset, MISSING);
  assert.ok(Array.isArray(dataset), 'src/statements.json debe ser un array JSON');
  return dataset;
}

function normalizeStatement(value) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

test('src/statements.json existe y es un array de 100 registros', () => {
  const data = requireDataset();
  assert.equal(data.length, 100, `Se esperaban 100 registros, hay ${data.length}`);
});

test('50 verdades y 50 mentiras', () => {
  const data = requireDataset();
  const counts = summarize(data);
  assert.equal(counts.true, 50, `Se esperaban 50 true, hay ${counts.true}`);
  assert.equal(counts.false, 50, `Se esperaban 50 false, hay ${counts.false}`);
});

test('distribución por tema exacta', () => {
  const data = requireDataset();
  const counts = summarize(data);

  assert.equal(counts.byTopic.size, 5, `Debe haber exactamente 5 temas, hay ${counts.byTopic.size}`);

  for (const [topic, expected] of Object.entries(EXPECTED)) {
    const found = counts.byTopic.get(topic) ?? { total: 0, true: 0, false: 0 };
    assert.equal(found.total, expected.total, `${topic}: se esperaban ${expected.total} registros, hay ${found.total}`);
    assert.equal(found.true, expected.true, `${topic}: se esperaban ${expected.true} true, hay ${found.true}`);
    assert.equal(found.false, expected.false, `${topic}: se esperaban ${expected.false} false, hay ${found.false}`);
  }

  for (const topic of counts.byTopic.keys()) {
    assert.ok(Object.hasOwn(EXPECTED, topic), `Tema no permitido en el dataset: ${topic}`);
  }
});

test('esquema de cada registro', () => {
  const data = requireDataset();
  const errors = [];

  data.forEach((record, index) => {
    const result = validateRecord(record, index, { warnSoft: false });
    errors.push(...result.errors);
  });

  assert.deepEqual(errors, [], `Errores de esquema:\n${errors.join('\n')}`);
});

test('IDs y statements únicos', () => {
  const data = requireDataset();

  const seenIds = new Map();
  const seenExact = new Map();
  const seenNormalized = new Map();
  const duplicates = [];

  data.forEach((record, index) => {
    assert.equal(typeof record.id, 'string', `records[${index}].id debe ser string`);
    assert.equal(typeof record.statement, 'string', `records[${index}].statement debe ser string`);

    if (seenIds.has(record.id)) {
      duplicates.push(`ID duplicado: "${record.id}" (records[${seenIds.get(record.id)}] y records[${index}])`);
    } else {
      seenIds.set(record.id, index);
    }

    if (seenExact.has(record.statement)) {
      duplicates.push(`Afirmación duplicada exacta: "${record.statement.slice(0, 80)}" (records[${seenExact.get(record.statement)}] y records[${index}])`);
    } else {
      seenExact.set(record.statement, index);
    }

    const key = normalizeStatement(record.statement);
    if (seenNormalized.has(key)) {
      duplicates.push(`Afirmación duplicada (normalizada): "${record.statement.slice(0, 80)}" (records[${seenNormalized.get(key)}] y records[${index}])`);
    } else {
      seenNormalized.set(key, index);
    }
  });

  assert.deepEqual(duplicates, [], `Duplicados:\n${duplicates.join('\n')}`);
  assert.equal(seenIds.size, data.length, 'Hay IDs repetidos');
});

test('todas las fuentes son HTTPS válidas y no contienen </script>', () => {
  const data = requireDataset();
  const errors = [];
  const raw = readFileSync(DATA_PATH, 'utf8');

  if (/<\s*\/\s*script/i.test(raw)) errors.push('El archivo contiene "</script>" en texto crudo');

  data.forEach((record, index) => {
    const url = record?.source?.url;
    if (typeof url !== 'string') {
      errors.push(`records[${index}].source.url debe ser un string`);
      return;
    }
    if (!/^https:\/\//i.test(url)) {
      errors.push(`records[${index}].source.url no usa https://: "${url}"`);
      return;
    }
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:' || !parsed.hostname) {
        errors.push(`records[${index}].source.url no es una HTTPS válida: "${url}"`);
      }
    } catch {
      errors.push(`records[${index}].source.url no es una URL válida: "${url}"`);
    }
    if (/<\s*\/\s*script/i.test(url)) errors.push(`records[${index}].source.url contiene "</script>"`);
  });

  assert.deepEqual(errors, [], `Errores de fuentes:\n${errors.join('\n')}`);
});

test('longitudes de statement y explanation dentro de límites', () => {
  const data = requireDataset();
  const errors = [];

  data.forEach((record, index) => {
    if (typeof record.statement === 'string') {
      const length = record.statement.trim().length;
      if (length < 20 || length > 300) {
        errors.push(`records[${index}].statement: ${length} caracteres (límites 20-300)`);
      }
    } else {
      errors.push(`records[${index}].statement debe ser string`);
    }

    if (typeof record.explanation === 'string') {
      const length = record.explanation.trim().length;
      if (length < 40 || length > 600) {
        errors.push(`records[${index}].explanation: ${length} caracteres (límites 40-600)`);
      }
    } else {
      errors.push(`records[${index}].explanation debe ser string`);
    }
  });

  assert.deepEqual(errors, [], `Errores de longitud:\n${errors.join('\n')}`);
});

test('los temas del dataset coinciden con el reparto planificado', () => {
  const data = requireDataset();
  const counts = summarize(data);

  for (const topic of Object.keys(TOPICS)) {
    assert.ok(counts.byTopic.has(topic), `Falta el tema ${topic}`);
  }

  assert.equal(
    [...counts.byTopic.keys()].sort().join(','),
    Object.keys(EXPECTED).sort().join(','),
    'El dataset contiene temas fuera del plan',
  );
});