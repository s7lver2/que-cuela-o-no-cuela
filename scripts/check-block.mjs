#!/usr/bin/env node
/**
 * check-block.mjs — valida un bloque de afirmaciones en JSON antes de fusionarlo.
 *
 * Uso:
 *   node scripts/check-block.mjs <archivo.json>
 *   node scripts/check-block.mjs <archivo.json> --allow-partial
 *
 * Comprueba, por registro:
 *   - objeto con id, topic, statement, answer (boolean), explanation y source
 *   - topic permitido (programacion, ia, diseno, actualidad, economia)
 *   - id único en el bloque y sin caracteres peligrosos
 *   - longitudes de statement/explanation (límites duros + rango orientativo como aviso)
 *   - source.title obligatorio, source.url https válida, publisher/year opcionales
 *   - ausencia de "</script>" en el JSON crudo y en cualquier texto
 * Y, en modo completo (por defecto), que el bloque sea de un solo tema y que sus
 * recuentos coincidan con el reparto planificado del tema.
 *
 * Exit 0: imprime "OK <tema>: <n> records (<t> true / <f> false)".
 * Exit 1: imprime todos los errores detectados.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const TOPICS = Object.freeze({
  programacion: Object.freeze({ prefix: 'prog', total: 30, true: 15, false: 15, label: 'Programación' }),
  ia: Object.freeze({ prefix: 'ia', total: 25, true: 13, false: 12, label: 'Inteligencia artificial' }),
  diseno: Object.freeze({ prefix: 'dis', total: 15, true: 7, false: 8, label: 'Diseño' }),
  actualidad: Object.freeze({ prefix: 'actual', total: 15, true: 8, false: 7, label: 'Actualidad' }),
  economia: Object.freeze({ prefix: 'econ', total: 15, true: 7, false: 8, label: 'Economía' }),
});

export const TOPIC_NAMES = Object.freeze(Object.keys(TOPICS));

export const LIMITS = Object.freeze({
  id: Object.freeze({ min: 3, max: 64 }),
  statement: Object.freeze({ min: 20, max: 300, softMin: 30, softMax: 160 }),
  explanation: Object.freeze({ min: 40, max: 600, softMin: 80, softMax: 280 }),
  title: Object.freeze({ min: 1, max: 200 }),
});

export const SCRIPT_CLOSE = /<\s*\/\s*script/i;
const ID_ALLOWED = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const HTTPS_URL = /^https:\/\//i;

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function shorten(value, max = 90) {
  const text = String(value);
  return text.length <= max ? text : `${text.slice(0, max)}…`;
}

function addScriptClose(value, path, errors) {
  if (typeof value === 'string' && SCRIPT_CLOSE.test(value)) {
    errors.push(`${path}: contiene "</script>"; eso rompería el index.html generado`);
  }
}

export function validateUrl(raw, path, errors) {
  if (typeof raw !== 'string') {
    errors.push(`${path}: source.url debe ser un string`);
    return;
  }
  const value = raw.trim();
  if (value !== raw) errors.push(`${path}: source.url tiene espacios al inicio o al final`);
  if (/\s/.test(value)) errors.push(`${path}: source.url contiene espacios`);
  if (!HTTPS_URL.test(value)) {
    errors.push(`${path}: source.url debe empezar por https:// (recibido: "${shorten(value)}")`);
    return;
  }
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    errors.push(`${path}: source.url no es una URL válida: "${shorten(value)}"`);
    return;
  }
  if (parsed.protocol !== 'https:') errors.push(`${path}: source.url debe usar https://`);
  if (!parsed.hostname) errors.push(`${path}: source.url no tiene dominio`);
  addScriptClose(value, path, errors);
}

export function validateRecord(record, index, options = {}) {
  const { warnSoft = true, prefix = '' } = options;
  const errors = [];
  const warnings = [];
  const at = `${prefix}records[${index}]`;

  if (!isPlainObject(record)) {
    errors.push(`${at}: debe ser un objeto JSON`);
    return { errors, warnings };
  }

  const id = record.id;
  if (typeof id !== 'string') {
    errors.push(`${at}.id: debe ser un string`);
  } else {
    const trimmed = id.trim();
    if (trimmed !== id) errors.push(`${at}.id: no debe llevar espacios al inicio o al final`);
    if (trimmed.length < LIMITS.id.min || trimmed.length > LIMITS.id.max) {
      errors.push(`${at}.id: longitud ${trimmed.length} fuera de ${LIMITS.id.min}-${LIMITS.id.max}`);
    }
    if (!ID_ALLOWED.test(trimmed)) {
      errors.push(`${at}.id: caracteres no permitidos (se permiten letras, números, . _ -)`);
    }
    addScriptClose(id, `${at}.id`, errors);
  }

  const topic = record.topic;
  if (typeof topic !== 'string' || !Object.hasOwn(TOPICS, topic)) {
    errors.push(`${at}.topic: tema no permitido "${shorten(topic)}"; permitidos: ${TOPIC_NAMES.join(', ')}`);
  }

  const statement = record.statement;
  if (typeof statement !== 'string') {
    errors.push(`${at}.statement: debe ser un string`);
  } else {
    const trimmed = statement.trim();
    if (trimmed !== statement) warnings.push(`${at}.statement: lleva espacios al inicio o al final`);
    if (trimmed.length < LIMITS.statement.min) {
      errors.push(`${at}.statement: demasiado corto (${trimmed.length} < ${LIMITS.statement.min})`);
    }
    if (trimmed.length > LIMITS.statement.max) {
      errors.push(`${at}.statement: demasiado largo (${trimmed.length} > ${LIMITS.statement.max})`);
    }
    if (warnSoft && (trimmed.length < LIMITS.statement.softMin || trimmed.length > LIMITS.statement.softMax)) {
      warnings.push(`${at}.statement: ${trimmed.length} caracteres fuera del rango orientativo 30-160`);
    }
    addScriptClose(statement, `${at}.statement`, errors);
  }

  if (typeof record.answer !== 'boolean') {
    errors.push(`${at}.answer: debe ser boolean (true/false), no ${JSON.stringify(record.answer)}`);
  }

  const explanation = record.explanation;
  if (typeof explanation !== 'string') {
    errors.push(`${at}.explanation: debe ser un string`);
  } else {
    const trimmed = explanation.trim();
    if (trimmed.length < LIMITS.explanation.min) {
      errors.push(`${at}.explanation: demasiado corto (${trimmed.length} < ${LIMITS.explanation.min})`);
    }
    if (trimmed.length > LIMITS.explanation.max) {
      errors.push(`${at}.explanation: demasiado largo (${trimmed.length} > ${LIMITS.explanation.max})`);
    }
    if (warnSoft && (trimmed.length < LIMITS.explanation.softMin || trimmed.length > LIMITS.explanation.softMax)) {
      warnings.push(`${at}.explanation: ${trimmed.length} caracteres fuera del rango orientativo 80-280`);
    }
    addScriptClose(explanation, `${at}.explanation`, errors);
  }

  const source = record.source;
  if (!isPlainObject(source)) {
    errors.push(`${at}.source: debe ser un objeto con title/url`);
  } else {
    const title = source.title;
    if (typeof title !== 'string' || title.trim().length < LIMITS.title.min) {
      errors.push(`${at}.source.title: título obligatorio y no vacío`);
    } else if (title.length > LIMITS.title.max) {
      errors.push(`${at}.source.title: demasiado largo (${title.length} > ${LIMITS.title.max})`);
    }
    addScriptClose(title, `${at}.source.title`, errors);

    validateUrl(source.url, `${at}.source.url`, errors);

    if ('publisher' in source && source.publisher != null) {
      if (typeof source.publisher !== 'string' || !source.publisher.trim()) {
        errors.push(`${at}.source.publisher: si existe, debe ser un string no vacío`);
      } else {
        addScriptClose(source.publisher, `${at}.source.publisher`, errors);
      }
    }

    if ('year' in source && source.year != null) {
      const year = source.year;
      const yearNumber = typeof year === 'number'
        ? year
        : (typeof year === 'string' && /^\d{4}$/.test(year) ? Number(year) : null);
      if (!Number.isInteger(yearNumber) || yearNumber < 1 || yearNumber > 2200) {
        errors.push(`${at}.source.year: debe ser un año entre 1 y 2200 (número o texto de 4 dígitos)`);
      }
    }
  }

  return { errors, warnings };
}

export function summarize(records) {
  let trueCount = 0;
  let falseCount = 0;
  const byTopic = new Map();

  for (const record of records) {
    if (!isPlainObject(record)) continue;
    if (record.answer === true) trueCount += 1;
    else if (record.answer === false) falseCount += 1;

    const topic = record.topic;
    if (typeof topic === 'string' && Object.hasOwn(TOPICS, topic)) {
      const entry = byTopic.get(topic) ?? { total: 0, true: 0, false: 0 };
      entry.total += 1;
      if (record.answer === true) entry.true += 1;
      else if (record.answer === false) entry.false += 1;
      byTopic.set(topic, entry);
    }
  }

  return { total: records.length, true: trueCount, false: falseCount, byTopic };
}

/**
 * Valida un array completo (bloque o dataset).
 * allowPartial: solo esquema/unicidad/URLs; no valida temas ni recuentos.
 */
export function validateRecords(records, { allowPartial = false, warnSoft = true } = {}) {
  const errors = [];
  const warnings = [];

  if (!Array.isArray(records)) {
    return {
      errors: ['El bloque debe ser un array JSON de objetos'],
      warnings,
      counts: { total: 0, true: 0, false: 0, byTopic: new Map() },
    };
  }

  if (records.length === 0) {
    errors.push('El bloque está vacío: se esperaba al menos un registro');
  }

  records.forEach((record, index) => {
    const result = validateRecord(record, index, { warnSoft });
    errors.push(...result.errors);
    warnings.push(...result.warnings);
  });

  const seenIds = new Map();
  records.forEach((record, index) => {
    if (!isPlainObject(record) || typeof record.id !== 'string') return;
    if (seenIds.has(record.id)) {
      errors.push(`ID duplicado: "${record.id}" (records[${seenIds.get(record.id)}] y records[${index}])`);
    } else {
      seenIds.set(record.id, index);
    }
  });

  const counts = summarize(records);
  const topics = [...counts.byTopic.keys()];

  if (!allowPartial) {
    if (topics.length === 0) {
      // Los errores por registro ya explican los temas inválidos.
    } else if (topics.length > 1) {
      errors.push(`El bloque debe ser de un solo tema para validarse por bloque; encontró: ${topics.join(', ')}. Usa merge-data.mjs para el conjunto completo.`);
    } else {
      const topic = topics[0];
      const expected = TOPICS[topic];
      const found = counts.byTopic.get(topic) ?? { total: 0, true: 0, false: 0 };
      if (found.total !== expected.total) {
        errors.push(`El bloque de ${topic} debe tener ${expected.total} registros, tiene ${found.total}`);
      }
      if (found.true !== expected.true || found.false !== expected.false) {
        errors.push(`El bloque de ${topic} debe tener ${expected.true} true / ${expected.false} false, tiene ${found.true} / ${found.false}`);
      }
    }
  }

  return { errors, warnings, counts };
}

function printUsage() {
  console.log(`Uso: node scripts/check-block.mjs <archivo.json> [--allow-partial]

Valida un bloque de afirmaciones (array JSON) antes de fusionarlo.
Sin --allow-partial exige un bloque de un solo tema con el recuento exacto:
  programacion 30 (15/15), ia 25 (13/12), diseno 15 (7/8),
  actualidad 15 (8/7), economia 15 (7/8).

Opciones:
  --allow-partial  Solo valida esquema, unicidad y URLs; no recuentos ni tema único.
  -h, --help       Esta ayuda.

Salida OK: OK <tema>: <n> records (<t> true / <f> false)
Código de salida: 0 si todo pasa, 1 si hay errores.`);
}

function main() {
  const argv = process.argv.slice(2);

  if (argv.includes('--help') || argv.includes('-h')) {
    printUsage();
    return 0;
  }

  const allowPartial = argv.includes('--allow-partial');
  const positional = argv.filter((arg) => !arg.startsWith('--'));

  if (positional.length !== 1) {
    console.error('Uso: node scripts/check-block.mjs <archivo.json> [--allow-partial]');
    return 1;
  }

  const file = resolve(positional[0]);
  let raw;

  try {
    raw = readFileSync(file, 'utf8');
  } catch (error) {
    console.error(`FALLO: no se pudo leer ${file}: ${error.message}`);
    return 1;
  }

  if (SCRIPT_CLOSE.test(raw)) {
    console.error(`FALLO: ${file} contiene "</script>" en el texto crudo; el build lo metería dentro de un <script> y rompería el HTML`);
    return 1;
  }

  let data;
  try {
    data = JSON.parse(raw);
  } catch (error) {
    console.error(`FALLO: ${file} no es JSON válido: ${error.message}`);
    return 1;
  }

  const { errors, warnings, counts } = validateRecords(data, { allowPartial });

  if (warnings.length > 0) {
    console.error('AVISOS:');
    for (const warning of warnings) console.error(`  - ${warning}`);
  }

  if (errors.length > 0) {
    console.error(`FALLO: ${file} tiene ${errors.length} problema(s); no se acepta el bloque`);
    for (const error of errors) console.error(`  - ${error}`);
    return 1;
  }

  const topic = counts.byTopic.size === 1 ? [...counts.byTopic.keys()][0] : 'varios';
  console.log(`OK ${topic}: ${counts.total} records (${counts.true} true / ${counts.false} false)`);
  return 0;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  process.exitCode = main();
}