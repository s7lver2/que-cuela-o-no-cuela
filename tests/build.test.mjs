import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const indexPath = path.join(root, 'index.html');
const dataPath = path.join(root, 'src/statements.json');

function runBuild() {
  return execFileSync(process.execPath, ['build.mjs'], {
    cwd: root,
    encoding: 'utf8',
  });
}

function readBuilt() {
  return readFileSync(indexPath, 'utf8');
}

test('build.mjs genera index.html e imprime el tamaño en KB', () => {
  const stdout = runBuild();

  assert.match(stdout, /^Built index\.html \(\d+(\.\d+)? KB\)\s*$/m);
  assert.ok(readFileSync(indexPath, 'utf8').length > 0);
});

test('index.html es autónomo y sin recursos externos', () => {
  runBuild();
  const html = readBuilt();

  assert.ok(html.includes('¿Cuela o no cuela?'));
  assert.ok(html.includes('1 persona'));
  assert.ok(html.includes('2 personas'));

  // Ningún recurso externo cargado por la página.
  assert.doesNotMatch(html, /<script\b[^>]*\bsrc\s*=/i);
  assert.doesNotMatch(html, /<link\b[^>]*>/i);
  assert.doesNotMatch(html, /<img\b[^>]*>/i);
  assert.doesNotMatch(html, /<iframe\b[^>]*>/i);
  assert.doesNotMatch(html, /<(video|audio)\b[^>]*\bsrc\s*=/i);
  assert.doesNotMatch(html, /<(source|track)\b[^>]*\bsrc\s*=/i);

  // Revisar los recursos dentro del CSS en línea, no el dataset (que sí contiene URLs de fuentes).
  const styleMatch = html.match(/<style>([\s\S]*?)<\/style>/i);
  const css = styleMatch ? styleMatch[1] : '';
  assert.doesNotMatch(css, /url\(\s*['"]?https?:/i);
  assert.doesNotMatch(css, /@import/i);

  // Los placeholders de build deben estar sustituidos.
  for (const marker of ['/*__CSS__*/', '/*__GAME__*/', '/*__APP__*/', '/*__DATA__*/']) {
    assert.ok(!html.includes(marker), `Placeholder sin sustituir: ${marker}`);
  }
});

test('index.html contiene el dataset en línea y la lógica', () => {
  runBuild();
  const html = readBuilt();
  const data = JSON.parse(readFileSync(dataPath, 'utf8'));

  assert.ok(Array.isArray(data));
  assert.ok(data.length > 0);

  assert.ok(html.includes('const STATEMENTS'));
  assert.ok(html.includes('window.STATEMENTS'));

  for (const record of data) {
    assert.ok(html.includes(record.id), `Falta el id ${record.id} en index.html`);
  }

  // La lógica completa queda integrada, no solo un stub.
  assert.ok(html.includes('createDeck'));
  assert.ok(html.includes('getTitle'));
  assert.ok(html.includes('recordAnswer'));
  assert.ok(html.includes('GameLogic'));
});