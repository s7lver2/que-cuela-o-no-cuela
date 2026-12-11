/**
 * Lógica pura del juego: barajado, mazos, títulos y registro de respuestas.
 * Se carga como script clásico y expone window.GameLogic (UMD ligero).
 */
(function (global) {
  'use strict';

  /**
   * Fisher-Yates sobre una copia. El array de entrada no se muta.
   * @param {Array} items
   * @param {() => number} [random] Generador que devuelve un número en [0, 1).
   * @returns {Array}
   */
  function shuffle(items, random = Math.random) {
    if (!Array.isArray(items)) throw new TypeError('shuffle espera un array');
    if (typeof random !== 'function') throw new TypeError('random debe ser una función');

    const copy = items.slice();
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(random() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  function makePlayer(name, statements) {
    return { name, statements, score: 0, answers: [] };
  }

  /**
   * Crea una partida de 8 afirmaciones: 4 verdades y 4 mentiras.
   * - 1 jugador: las 8 en un orden aleatorio.
   * - 2 jugadores: cada uno recibe 4 (2 verdades + 2 mentiras) sin solapamiento.
   *
   * @param {Array<object>} statements
   * @param {1|2} playerCount
   * @param {() => number} [random]
   * @returns {Array<{name: string, statements: Array, score: number, answers: Array}>}
   */
  function createDeck(statements, playerCount, random = Math.random) {
    if (!Array.isArray(statements)) throw new TypeError('statements debe ser un array');
    if (playerCount !== 1 && playerCount !== 2) {
      throw new RangeError('playerCount debe ser 1 o 2');
    }

    const truths = statements.filter((statement) => statement && statement.answer === true);
    const lies = statements.filter((statement) => statement && statement.answer === false);

    if (truths.length < 4 || lies.length < 4) {
      throw new Error('Se necesitan al menos 4 verdades y 4 mentiras para crear una partida');
    }

    const pickedTruths = shuffle(truths, random).slice(0, 4);
    const pickedLies = shuffle(lies, random).slice(0, 4);

    if (playerCount === 1) {
      const eight = shuffle([...pickedTruths, ...pickedLies], random);
      return [makePlayer('Jugador 1', eight)];
    }

    const playerOne = shuffle(
      [pickedTruths[0], pickedTruths[1], pickedLies[0], pickedLies[1]],
      random,
    );
    const playerTwo = shuffle(
      [pickedTruths[2], pickedTruths[3], pickedLies[2], pickedLies[3]],
      random,
    );

    return [makePlayer('Jugador 1', playerOne), makePlayer('Jugador 2', playerTwo)];
  }

  const TITLES = [
    { max: 0.2, title: 'Novato en mentiras' },
    { max: 0.4, title: 'Sospechoso habitual' },
    { max: 0.6, title: 'Vigilante' },
    { max: 0.8, title: 'Cazador de verdad' },
    { max: 1, title: 'Sherlock móvil' },
  ];

  /**
   * Título según el porcentaje de acierto. Los límites son inclusivos:
   * <= 0.20, <= 0.40, <= 0.60, <= 0.80, <= 1.00.
   *
   * @param {number} correct Aciertos.
   * @param {number} total Total de preguntas.
   * @returns {string} Título o cadena vacía si no hay total.
   */
  function getTitle(correct, total) {
    if (!total) return '';
    if (!Number.isFinite(correct) || !Number.isFinite(total)) return '';

    const ratio = correct / total;
    const match = TITLES.find((entry) => ratio <= entry.max);
    return match ? match.title : TITLES[TITLES.length - 1].title;
  }

  /**
   * Registra una respuesta en un jugador. Una misma afirmación solo puede
   * registrarse una vez (por identidad del objeto o por id). Un timeout
   * siempre cuenta como fallo, aunque se pase la respuesta correcta.
   *
   * @param {{score: number, answers: Array}} player
   * @param {object} statement
   * @param {boolean|null} choice true (verdad), false (mentira) o null.
   * @param {boolean} [timedOut]
   * @returns {typeof player} El mismo jugador, por comodidad.
   */
  function recordAnswer(player, statement, choice, timedOut) {
    if (!player || typeof player !== 'object') throw new TypeError('player es requerido');
    if (!Array.isArray(player.answers)) throw new TypeError('player.answers debe ser un array');
    if (!statement || typeof statement !== 'object') throw new TypeError('statement es requerido');

    const duplicate = player.answers.some((entry) => {
      if (!entry || !entry.statement) return false;
      if (entry.statement === statement) return true;
      if (statement.id != null && entry.statement.id != null) {
        return entry.statement.id === statement.id;
      }
      return false;
    });
    if (duplicate) return player;

    const normalizedChoice = choice === true || choice === 'true'
      ? true
      : choice === false || choice === 'false'
        ? false
        : choice;

    const correct = !timedOut && normalizedChoice === statement.answer;

    player.answers.push({
      statement,
      choice: normalizedChoice,
      correct,
      timedOut: Boolean(timedOut),
    });

    if (correct) player.score += 1;
    return player;
  }

  global.GameLogic = { shuffle, createDeck, getTitle, recordAnswer };
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);