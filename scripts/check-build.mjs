#!/usr/bin/env node
/**
 * check-build.mjs — verifica que index.html es un archivo único autónomo y que
 * contiene el dataset final, después de `node build.mjs`.
 *
 * Uso:
 *   node scripts/check-build.mjs
 *   node scripts/check-build.mjs --html index.html --data src/statements.json
 *
 * Falla (exit 1) si index.html contiene:
 *   - <script src=...>
 *   - <link rel="stylesheet" href=...> (u otro <link href> remoto)
 *   - <img src=http...> (también srcset remoto)
 *   - url(http/https) en CSS (o @import remoto)
 *   - <iframe>/<embed> con src remoto
 * o si no embebe exactamente el dataset de src/statements.json (100 registros,
 * 50/50, mismo contenido por id).
 *
 * No ejecuta el build: se usa después de `node build.mjs`.
 */

import { readFile } from 'node:fs/promises';
import { basename, dirname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { summarize } from './check-block.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_HTML = resolve(ROOT, 'index.html');
const DEFAULT_DATA = resolve(ROOT, 'src', 'statements.json');

const REMOTE = /^(https?:)?\/\//i;

function parseArgs(argv) {
  const options = { html: DEFAULT_HTML, data: DEFAULT_DATA, help: false };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--html') options.html = resolve(argv[++i] ?? '');
    else if (arg === '--data') options.data = resolve(argv[++i] ?? '');
    else throw new Error(`argumento no reconocido: ${arg}`);
  }

  if (!options.html || !options.data) throw new Error('--html y --data requieren un valor');
  return options;
}

function displayPath(path) {
  const relativePath = relative(ROOT, path);
  return relativePath.startsWith('..') ? path : relativePath;
}

function parseAttributes(tag) {
  const attrs = {};
  const regex = /([^\s"'/=]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+))/g;
  let match;
  while ((match = regex.exec(tag)) !== null) {
    attrs[match[1].toLowerCase()] = match[2] ?? match[3] ?? match[4] ?? '';
  }
  return attrs;
}

function tagsWithAttributes(html, tagName) {
  const regex = new RegExp(`<${tagName}\\b[^>]*>`, 'gi');
  return [...html.matchAll(regex)].map((match) => ({
    tag: match[0],
    attrs: parseAttributes(match[0]),
  }));
}

function extractJsonArray(text, start) {
  let depth = 0;
  let inString = false;
  let quote = '';
  let escaped = false;

  for (let i = start; i < text.length; i += 1) {
    const char = text[i];

    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) inString = false;
      continue;
    }

    if (char === '"' || char === "'") {
      inString = true;
      quote = char;
      continue;
    }

    if (char === '[') depth += 1;
    else if (char === ']') {
      depth -= 1;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }

  return null;
}

function extractEmbeddedDataset(html) {
  const marker = /const\s+STATEMENTS\s*=\s*/i.exec(html);
  if (marker) {
    const start = html.indexOf('[', marker.index + marker[0].length);
    if (start !== -1) {
      const raw = extractJsonArray(html, start);
      if (raw) {
        try {
          return { value: JSON.parse(raw), raw };
        } catch (error) {
          return { error: `const STATEMENTS no es JSON válido: ${error.message}` };
        }
      }
    }
  }
  return null;
}

function findDatasetBySource(html, sourceData) {
  const compact = JSON.stringify(sourceData);
  const candidates = new Set([compact, compact.replaceAll('</', '<\\/')]);
  for (const candidate of candidates) {
    if (html.includes(candidate)) return { value: sourceData, raw: candidate, fallback: true };
  }
  return null;
}

function checkNoRemoteResources(html, problems) {
  const results = [];

  const scriptTags = tagsWithAttributes(html, 'script');
  const externalScripts = scriptTags.filter(({ attrs }) => Boolean(attrs.src));
  results.push({
    name: 'sin <script src=...>',
    ok: externalScripts.length === 0,
    detail: externalScripts.length === 0
      ? '0 encontrados'
      : externalScripts.map(({ attrs }) => attrs.src).join(', '),
  });
  if (externalScripts.length > 0) {
    problems.push(`<script src=...>: ${externalScripts.map(({ attrs }) => attrs.src).join('; ')}`);
  }

  const linkTags = tagsWithAttributes(html, 'link');
  const externalLinks = [];
  for (const { attrs } of linkTags) {
    const rel = (attrs.rel ?? '').toLowerCase().split(/\s+/);
    const isStylesheet = rel.includes('stylesheet');
    const href = attrs.href ?? '';
    if (isStylesheet && href) externalLinks.push(`<link rel="stylesheet" href="${href}">`);
    else if (href && REMOTE.test(href)) externalLinks.push(`<link href="${href}">`);
  }
  results.push({
    name: 'sin <link rel="stylesheet" href=...> ni enlaces remotos',
    ok: externalLinks.length === 0,
    detail: externalLinks.length === 0 ? '0 encontrados' : externalLinks.join('; '),
  });
  if (externalLinks.length > 0) problems.push(...externalLinks);

  const imgTags = tagsWithAttributes(html, 'img');
  const externalImages = [];
  for (const { attrs } of imgTags) {
    const src = attrs.src ?? '';
    if (src && REMOTE.test(src)) externalImages.push(`<img src="${src}">`);
    const srcset = attrs.srcset ?? '';
    if (srcset) {
      for (const candidate of srcset.split(',')) {
        const url = candidate.trim().split(/\s+/)[0];
        if (url && REMOTE.test(url)) externalImages.push(`<img srcset="${url}">`);
      }
    }
  }
  results.push({
    name: 'sin <img src=http...> ni srcset remoto',
    ok: externalImages.length === 0,
    detail: externalImages.length === 0 ? '0 encontrados' : externalImages.join('; '),
  });
  if (externalImages.length > 0) problems.push(...externalImages);

  const cssUrls = [...html.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'\s]+))\s*\)/gi)]
    .map((match) => match[1] ?? match[2] ?? match[3] ?? '');
  const remoteCssUrls = cssUrls.filter((url) => REMOTE.test(url));
  results.push({
    name: 'sin url(http/https) en CSS',
    ok: remoteCssUrls.length === 0,
    detail: remoteCssUrls.length === 0 ? '0 encontrados' : remoteCssUrls.join(', '),
  });
  if (remoteCssUrls.length > 0) problems.push(`url() remoto en CSS: ${remoteCssUrls.join(', ')}`);

  const imports = [...html.matchAll(/@import\s+(?:"([^"]*)"|'([^']*)'|([^\s;]+))/gi)]
    .map((match) => match[1] ?? match[2] ?? match[3] ?? '');
  const remoteImports = imports.filter((url) => REMOTE.test(url));
  if (remoteImports.length > 0) problems.push(`@import remoto en CSS: ${remoteImports.join(', ')}`);
  results.push({
    name: 'sin @import remoto en CSS',
    ok: remoteImports.length === 0,
    detail: remoteImports.length === 0 ? '0 encontrados' : remoteImports.join(', '),
  });

  const frameTags = [...tagsWithAttributes(html, 'iframe'), ...tagsWithAttributes(html, 'embed')];
  const externalFrames = frameTags
    .map(({ attrs }) => attrs.src ?? '')
    .filter((src) => src && REMOTE.test(src));
  if (externalFrames.length > 0) problems.push(`<iframe>/<embed> con src remoto: ${externalFrames.join(', ')}`);
  results.push({
    name: 'sin <iframe>/<embed> con src remoto',
    ok: externalFrames.length === 0,
    detail: externalFrames.length === 0 ? '0 encontrados' : externalFrames.join(', '),
  });

  return results;
}

function compareDatasets(embedded, source) {
  const problems = [];
  const embeddedCounts = summarize(embedded);
  const sourceCounts = summarize(source);

  if (embeddedCounts.total !== 100) problems.push(`El dataset embebido tiene ${embeddedCounts.total} registros, se esperaban 100`);
  if (embeddedCounts.true !== 50 || embeddedCounts.false !== 50) {
    problems.push(`El dataset embebido tiene ${embeddedCounts.true} true / ${embeddedCounts.false} false, se esperaba 50/50`);
  }
  if (sourceCounts.total !== 100 || sourceCounts.true !== 50 || sourceCounts.false !== 50) {
    problems.push(`src/statements.json no es un set de 100 (50/50): ${sourceCounts.total} (${sourceCounts.true}/${sourceCounts.false})`);
  }

  const sourceById = new Map(source.map((record) => [record?.id, record]));
  const embeddedById = new Map(embedded.map((record) => [record?.id, record]));

  const missing = [...sourceById.keys()].filter((id) => !embeddedById.has(id));
  const extra = [...embeddedById.keys()].filter((id) => !sourceById.has(id));
  if (missing.length > 0 || extra.length > 0) {
    const parts = [];
    if (missing.length > 0) parts.push(`faltan: ${missing.slice(0, 10).join(', ')}${missing.length > 10 ? '…' : ''}`);
    if (extra.length > 0) parts.push(`sobran: ${extra.slice(0, 10).join(', ')}${extra.length > 10 ? '…' : ''}`);
    problems.push(`El dataset embebido no coincide con src/statements.json (${parts.join('; ')})`);
  }

  let differing = 0;
  for (const [id, record] of sourceById) {
    if (JSON.stringify(record) !== JSON.stringify(embeddedById.get(id))) differing += 1;
  }
  if (differing > 0) problems.push(`${differing} registro(s) del dataset embebido difieren de src/statements.json`);

  return problems;
}

function printUsage() {
  console.log(`Uso: node scripts/check-build.mjs [--html <file>] [--data <file>]

Verifica que <html> (por defecto index.html) es un archivo único autónomo:
sin <script src>, sin <link rel="stylesheet" href>, sin <img src=http>,
sin url(http) en CSS, sin iframes/embeds remotos, y con el dataset final
embebido e idéntico a <data> (por defecto src/statements.json).

No ejecuta el build: úsalo después de "node build.mjs".`);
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

  console.log('check-build — verificación de index.html autónomo');
  console.log(`HTML: ${displayPath(options.html)}`);
  console.log(`DATA: ${displayPath(options.data)}`);
  console.log('');

  const problems = [];
  const html = await readFile(options.html, 'utf8').catch((error) => {
    console.error(`FALLO: no se pudo leer ${displayPath(options.html)}: ${error.message}`);
    process.exitCode = 1;
    return null;
  });

  if (html === null) return 1;

  const source = await readFile(options.data, 'utf8').catch((error) => {
    console.error(`FALLO: no se pudo leer ${displayPath(options.data)}: ${error.message}`);
    process.exitCode = 1;
    return null;
  });

  if (source === null) return 1;

  let sourceData;
  try {
    sourceData = JSON.parse(source);
  } catch (error) {
    console.error(`FALLO: ${displayPath(options.data)} no es JSON válido: ${error.message}`);
    process.exitCode = 1;
    return 1;
  }

  if (!Array.isArray(sourceData)) {
    console.error(`FALLO: ${displayPath(options.data)} debe ser un array JSON`);
    process.exitCode = 1;
    return 1;
  }

  console.log(`Tamaño: index.html ${(Buffer.byteLength(html) / 1024).toFixed(1)} KB, statements ${sourceData.length}`);
  console.log('');

  const resourceChecks = checkNoRemoteResources(html, problems);
  for (const check of resourceChecks) {
    console.log(`${check.ok ? 'OK  ' : 'FALLO'} ${check.name}: ${check.detail}`);
  }

  const embedded = extractEmbeddedDataset(html) ?? findDatasetBySource(html, sourceData);
  if (!embedded) {
    problems.push('No se encontró el dataset final en index.html (esperaba const STATEMENTS = [...])');
  } else if (embedded.error) {
    problems.push(embedded.error);
  } else {
    if (embedded.raw.includes('</script')) problems.push('El dataset embebido contiene "</script>"');
    const datasetProblems = compareDatasets(embedded.value, sourceData);
    problems.push(...datasetProblems);
    if (datasetProblems.length === 0) {
      const counts = summarize(embedded.value);
      console.log(`OK   dataset final embebido: ${counts.total} registros (${counts.true} true / ${counts.false} false), idéntico a ${displayPath(options.data)}`);
    } else {
      console.log(`FALLO dataset final embebido: ${datasetProblems.length} problema(s)`);
    }
  }

  console.log('');
  if (problems.length > 0) {
    console.error(`RESUMEN: FALLO — ${problems.length} problema(s):`);
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exitCode = 1;
    return 1;
  }

  console.log('RESUMEN: OK — index.html es autónomo y contiene el dataset final');
  process.exitCode = 0;
  return 0;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  process.exitCode = await main();
}