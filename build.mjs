import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));

const paths = {
  template: path.join(root, 'src/template.html'),
  css: path.join(root, 'src/styles.css'),
  game: path.join(root, 'src/game.js'),
  app: path.join(root, 'src/app.js'),
  data: path.join(root, 'src/statements.json'),
  output: path.join(root, 'index.html'),
};

const read = (file) => readFile(file, 'utf8');

const [template, css, game, app, rawData] = await Promise.all([
  read(paths.template),
  read(paths.css),
  read(paths.game),
  read(paths.app),
  read(paths.data),
]);

let data;
try {
  data = JSON.parse(rawData);
} catch (error) {
  throw new Error(`src/statements.json no es JSON válido: ${error.message}`);
}

if (!Array.isArray(data)) {
  throw new Error('src/statements.json debe contener un array JSON de registros');
}

if (data.length === 0) {
  throw new Error('src/statements.json está vacío');
}

const ids = new Set();
let truths = 0;
let lies = 0;

data.forEach((record, index) => {
  const position = index + 1;

  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    throw new Error(`Registro ${position}: debe ser un objeto JSON`);
  }
  if (typeof record.id !== 'string' || record.id.trim() === '') {
    throw new Error(`Registro ${position}: falta el campo "id"`);
  }
  if (ids.has(record.id)) throw new Error(`ID duplicado en src/statements.json: ${record.id}`);
  ids.add(record.id);

  if (typeof record.statement !== 'string' || record.statement.trim() === '') {
    throw new Error(`Registro ${record.id}: falta el campo "statement"`);
  }
  if (typeof record.answer !== 'boolean') {
    throw new Error(`Registro ${record.id}: "answer" debe ser true o false`);
  }
  if (record.answer) truths += 1;
  else lies += 1;

  if (typeof record.explanation !== 'string' || record.explanation.trim() === '') {
    throw new Error(`Registro ${record.id}: falta el campo "explanation"`);
  }

  if (!record.source || typeof record.source !== 'object' || Array.isArray(record.source)) {
    throw new Error(`Registro ${record.id}: falta el objeto "source"`);
  }
  if (typeof record.source.url !== 'string' || !/^https:\/\//i.test(record.source.url)) {
    throw new Error(`Registro ${record.id}: source.url debe ser una URL https`);
  }
});

if (truths < 4 || lies < 4) {
  throw new Error('Se necesitan al menos 4 verdades y 4 mentiras para build');
}

const json = JSON.stringify(data)
  // Evita que un dato cierre el script en línea.
  .replace(/<\/script/gi, '<\\/script')
  // Separadores de línea Unicode seguros dentro de un script clásico.
  .replace(/\u2028/g, '\\u2028')
  .replace(/\u2029/g, '\\u2029');

for (const [label, code] of [['CSS', css], ['game.js', game], ['app.js', app]]) {
  if (/<\/script/i.test(code)) {
    throw new Error(`${label} contiene "</script>" y rompería el script en línea`);
  }
}

const html = template
  .replace('/*__CSS__*/', () => css)
  .replace('/*__GAME__*/', () => game)
  .replace('/*__APP__*/', () => app)
  .replace('/*__DATA__*/', () => json);

for (const marker of ['/*__CSS__*/', '/*__GAME__*/', '/*__APP__*/', '/*__DATA__*/']) {
  if (html.includes(marker)) throw new Error(`Placeholder sin sustituir en el HTML: ${marker}`);
}

await writeFile(paths.output, html);
console.log(`Built index.html (${(Buffer.byteLength(html) / 1024).toFixed(1)} KB)`);