import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const gameSource = readFileSync(path.join(here, '../src/game.js'), 'utf8');

function loadGame() {
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(gameSource, sandbox, { filename: 'src/game.js' });
  assert.ok(sandbox.GameLogic, 'GameLogic debe exponerse en el global');
  return sandbox.GameLogic;
}

const GameLogic = loadGame();

const statements = [
  {
    id: 't1',
    topic: 'programacion',
    statement: 'Primera afirmación verdadera de ejemplo.',
    answer: true,
    explanation: 'Explicación de prueba que supera el mínimo orientativo de longitud.',
    source: { title: 'Fuente una', url: 'https://example.com/1', publisher: 'Editor', year: 2024 },
  },
  {
    id: 't2',
    topic: 'ia',
    statement: 'Segunda afirmación verdadera de ejemplo.',
    answer: true,
    explanation: 'Explicación de prueba que supera el mínimo orientativo de longitud.',
    source: { title: 'Fuente dos', url: 'https://example.com/2', publisher: 'Editor', year: 2024 },
  },
  {
    id: 't3',
    topic: 'diseno',
    statement: 'Tercera afirmación verdadera de ejemplo.',
    answer: true,
    explanation: 'Explicación de prueba que supera el mínimo orientativo de longitud.',
    source: { title: 'Fuente tres', url: 'https://example.com/3', publisher: 'Editor', year: 2024 },
  },
  {
    id: 't4',
    topic: 'actualidad',
    statement: 'Cuarta afirmación verdadera de ejemplo.',
    answer: true,
    explanation: 'Explicación de prueba que supera el mínimo orientativo de longitud.',
    source: { title: 'Fuente cuatro', url: 'https://example.com/4', publisher: 'Editor', year: 2024 },
  },
  {
    id: 'f1',
    topic: 'economia',
    statement: 'Primera afirmación falsa de ejemplo.',
    answer: false,
    explanation: 'Explicación de prueba que supera el mínimo orientativo de longitud.',
    source: { title: 'Fuente cinco', url: 'https://example.com/5', publisher: 'Editor', year: 2024 },
  },
  {
    id: 'f2',
    topic: 'programacion',
    statement: 'Segunda afirmación falsa de ejemplo.',
    answer: false,
    explanation: 'Explicación de prueba que supera el mínimo orientativo de longitud.',
    source: { title: 'Fuente seis', url: 'https://example.com/6', publisher: 'Editor', year: 2024 },
  },
  {
    id: 'f3',
    topic: 'ia',
    statement: 'Tercera afirmación falsa de ejemplo.',
    answer: false,
    explanation: 'Explicación de prueba que supera el mínimo orientativo de longitud.',
    source: { title: 'Fuente siete', url: 'https://example.com/7', publisher: 'Editor', year: 2024 },
  },
  {
    id: 'f4',
    topic: 'diseno',
    statement: 'Cuarta afirmación falsa de ejemplo.',
    answer: false,
    explanation: 'Explicación de prueba que supera el mínimo orientativo de longitud.',
    source: { title: 'Fuente ocho', url: 'https://example.com/8', publisher: 'Editor', year: 2024 },
  },
];

function seededRandom(seed) {
  let value = seed >>> 0;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 0x100000000;
  };
}

test('shuffle devuelve una permutación y no muta la entrada', () => {
  const input = [1, 2, 3, 4, 5, 6, 7, 8];
  const snapshot = [...input];
  const output = GameLogic.shuffle(input, seededRandom(1));

  assert.equal(input.length, 8);
  assert.deepEqual(input, snapshot);
  assert.equal(output.length, 8);
  assert.deepEqual([...output].sort((a, b) => a - b), snapshot);
});

test('createDeck 1J devuelve 8 únicos con 4 verdades y 4 mentiras', () => {
  const deck = GameLogic.createDeck(statements, 1, seededRandom(7));

  assert.equal(deck.length, 1);
  const player = deck[0];
  assert.equal(player.name, 'Jugador 1');
  assert.equal(player.statements.length, 8);
  assert.equal(player.statements.filter((s) => s.answer === true).length, 4);
  assert.equal(player.statements.filter((s) => s.answer === false).length, 4);
  assert.equal(new Set(player.statements.map((s) => s.id)).size, 8);
  assert.equal(player.score, 0);
  assert.equal(player.answers.length, 0);

  for (const statement of player.statements) {
    assert.ok(statements.includes(statement));
  }
});

test('createDeck 1J no repite afirmaciones ni modifica el dataset de entrada', () => {
  const snapshot = statements.map((statement) => statement.id);
  const random = seededRandom(42);

  for (let i = 0; i < 200; i += 1) {
    const deck = GameLogic.createDeck(statements, 1, random);
    assert.equal(deck.length, 1);
    assert.equal(deck[0].statements.length, 8);
    assert.equal(new Set(deck[0].statements.map((s) => s.id)).size, 8);
    assert.equal(deck[0].statements.filter((s) => s.answer).length, 4);
    assert.equal(deck[0].statements.filter((s) => !s.answer).length, 4);
  }

  assert.deepEqual(statements.map((statement) => statement.id), snapshot);
});

test('createDeck 2J reparte 4 + 4 con 2/2 y sin solapamiento', () => {
  const deck = GameLogic.createDeck(statements, 2, seededRandom(123));

  assert.equal(deck.length, 2);
  assert.equal(deck[0].name, 'Jugador 1');
  assert.equal(deck[1].name, 'Jugador 2');

  for (const player of deck) {
    assert.equal(player.statements.length, 4);
    assert.equal(player.statements.filter((s) => s.answer === true).length, 2);
    assert.equal(player.statements.filter((s) => s.answer === false).length, 2);
  }

  const ids1 = new Set(deck[0].statements.map((s) => s.id));
  const ids2 = new Set(deck[1].statements.map((s) => s.id));
  assert.equal(ids1.size, 4);
  assert.equal(ids2.size, 4);
  for (const id of ids1) assert.ok(!ids2.has(id));
  assert.equal(ids1.size + ids2.size, 8);
  assert.equal(new Set([...ids1, ...ids2]).size, 8);
});

test('createDeck 2J mantiene 2/2 y sin solapamiento en 1000 partidas', () => {
  const random = seededRandom(2024);

  for (let i = 0; i < 1000; i += 1) {
    const deck = GameLogic.createDeck(statements, 2, random);
    assert.equal(deck.length, 2);

    for (const player of deck) {
      assert.equal(player.statements.length, 4);
      assert.equal(player.statements.filter((s) => s.answer === true).length, 2);
      assert.equal(player.statements.filter((s) => s.answer === false).length, 2);
    }

    const ids = deck.flatMap((player) => player.statements.map((s) => s.id));
    assert.equal(new Set(ids).size, 8);
  }
});

test('createDeck exige al menos 4 verdades y 4 mentiras', () => {
  const onlyTruths = statements.filter((s) => s.answer === true);
  const onlyLies = statements.filter((s) => s.answer === false);

  assert.throws(() => GameLogic.createDeck(onlyTruths, 1), /4 verdades/);
  assert.throws(() => GameLogic.createDeck(onlyLies, 2), /4 mentiras/);
  assert.throws(() => GameLogic.createDeck(statements, 3), /1 o 2/);
});

test('getTitle respeta los cinco tramos y sus límites', () => {
  assert.equal(GameLogic.getTitle(0, 8), 'Novato en mentiras');
  assert.equal(GameLogic.getTitle(1, 8), 'Novato en mentiras');
  assert.equal(GameLogic.getTitle(2, 8), 'Sospechoso habitual');
  assert.equal(GameLogic.getTitle(3, 8), 'Sospechoso habitual');
  assert.equal(GameLogic.getTitle(4, 8), 'Vigilante');
  assert.equal(GameLogic.getTitle(5, 8), 'Cazador de verdad');
  assert.equal(GameLogic.getTitle(6, 8), 'Cazador de verdad');
  assert.equal(GameLogic.getTitle(7, 8), 'Sherlock móvil');
  assert.equal(GameLogic.getTitle(8, 8), 'Sherlock móvil');

  assert.equal(GameLogic.getTitle(0, 4), 'Novato en mentiras');
  assert.equal(GameLogic.getTitle(1, 4), 'Sospechoso habitual');
  assert.equal(GameLogic.getTitle(2, 4), 'Vigilante');
  assert.equal(GameLogic.getTitle(3, 4), 'Cazador de verdad');
  assert.equal(GameLogic.getTitle(4, 4), 'Sherlock móvil');

  assert.equal(GameLogic.getTitle(0, 0), '');
});

test('recordAnswer suma solo aciertos y no duplica respuestas', () => {
  const player = GameLogic.createDeck(statements, 1, seededRandom(99))[0];
  const first = player.statements[0];

  GameLogic.recordAnswer(player, first, first.answer, false);
  assert.equal(player.score, 1);
  assert.equal(player.answers.length, 1);
  assert.equal(player.answers[0].correct, true);
  assert.equal(player.answers[0].timedOut, false);

  GameLogic.recordAnswer(player, first, first.answer, false);
  assert.equal(player.score, 1);
  assert.equal(player.answers.length, 1);

  const second = player.statements[1];
  GameLogic.recordAnswer(player, second, !second.answer, false);
  assert.equal(player.score, 1);
  assert.equal(player.answers.length, 2);
  assert.equal(player.answers[1].correct, false);

  const third = player.statements[2];
  GameLogic.recordAnswer(player, third, null, true);
  assert.equal(player.score, 1);
  assert.equal(player.answers.length, 3);
  assert.equal(player.answers[2].correct, false);
  assert.equal(player.answers[2].timedOut, true);
});

test('recordAnswer cuenta un timeout como fallo aunque se pase la respuesta', () => {
  const player = GameLogic.createDeck(statements, 1, seededRandom(5))[0];
  const statement = player.statements[0];

  GameLogic.recordAnswer(player, statement, statement.answer, true);

  assert.equal(player.score, 0);
  assert.equal(player.answers.length, 1);
  assert.equal(player.answers[0].correct, false);
  assert.equal(player.answers[0].timedOut, true);
});

test('recordAnswer deduplica por id aunque cambie el objeto', () => {
  const player = GameLogic.createDeck(statements, 1, seededRandom(6))[0];
  const statement = player.statements[0];
  const clone = { ...statement };

  GameLogic.recordAnswer(player, clone, statement.answer, false);
  GameLogic.recordAnswer(player, clone, statement.answer, false);

  assert.equal(player.score, 1);
  assert.equal(player.answers.length, 1);
});