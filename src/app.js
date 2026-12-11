(function () {
  'use strict';

  const Logic = window.GameLogic;
  const screenEl = document.getElementById('screen');
  const liveEl = document.getElementById('live');

  const ROUND_MS = 10000;
  const WARN_MS = 3000;
  const TICK_MS = 100;
  const DEFAULT_NAMES = ['Jugador 1', 'Jugador 2'];

  const state = {
    screen: 'setup',
    playerCount: 1,
    players: [],
    playerIndex: 0,
    statementIndex: 0,
    roundId: 0,
    locked: true,
    answered: false,
    deadline: 0,
    tickId: null,
    sound: true,
    names: DEFAULT_NAMES.slice(),
  };

  let audioCtx = null;
  let masterGain = null;
  let transitioning = false;

  if (!screenEl || !liveEl) {
    // El markup de la plantilla es obligatorio; no hay forma de continuar.
    return;
  }

  if (!Logic) {
    screenEl.innerHTML = '<section class="screen-inner"><h1>No se pudo cargar la lógica</h1><p>Recarga la página o vuelve a construir el proyecto.</p></section>';
    return;
  }

  const statements = Array.isArray(window.STATEMENTS)
    ? window.STATEMENTS
    : (typeof STATEMENTS !== 'undefined' && Array.isArray(STATEMENTS) ? STATEMENTS : []);
  if (Array.isArray(statements)) window.STATEMENTS = statements;

  /* ---------------------------------------------------------------------- */
  /* Utilidades                                                              */
  /* ---------------------------------------------------------------------- */

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (character) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[character]));
  }

  function answerLabel(value) {
    if (value === true) return 'Verdad';
    if (value === false) return 'Mentira';
    return 'Sin responder';
  }

  function sourceMarkup(source) {
    if (!source || typeof source !== 'object') return '';
    const label = [source.publisher, source.title].filter(Boolean).join(' — ');
    const safeLabel = escapeHtml(label || 'Fuente');

    if (source.url) {
      return `<p class="source"><a href="${escapeHtml(source.url)}" target="_blank" rel="noopener noreferrer">${safeLabel}</a></p>`;
    }
    if (source.title) {
      return `<p class="source">${escapeHtml(source.title)}</p>`;
    }
    return '';
  }

  function render(html, isFinal) {
    screenEl.innerHTML = html;
    screenEl.classList.toggle('is-final', Boolean(isFinal));
  }

  function focusFirst(selector) {
    const element = screenEl.querySelector(selector);
    if (!element) return;
    if (!element.hasAttribute('tabindex')) element.setAttribute('tabindex', '-1');
    element.focus({ preventScroll: true });
  }

  function announce(text) {
    liveEl.textContent = text;
  }

  /* ---------------------------------------------------------------------- */
  /* Audio y vibración (opcionales, nunca rompen la partida)                   */
  /* ---------------------------------------------------------------------- */

  function ensureAudio() {
    if (!state.sound) return null;
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return null;

      if (!audioCtx) {
        audioCtx = new AudioContextClass();
        masterGain = audioCtx.createGain();
        masterGain.gain.value = 0.9;
        masterGain.connect(audioCtx.destination);
      }

      if (audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
        const resumed = audioCtx.resume();
        if (resumed && typeof resumed.catch === 'function') resumed.catch(() => {});
      }

      return audioCtx;
    } catch (error) {
      return null;
    }
  }

  function tone(freq, delay, duration, type, peak) {
    if (!audioCtx || !masterGain || !state.sound) return;
    try {
      const now = audioCtx.currentTime;
      const oscillator = audioCtx.createOscillator();
      const gain = audioCtx.createGain();

      oscillator.type = type || 'sine';
      oscillator.frequency.setValueAtTime(freq, now + delay);
      gain.gain.setValueAtTime(0.0001, now + delay);
      gain.gain.exponentialRampToValueAtTime(peak || 0.15, now + delay + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + duration);

      oscillator.connect(gain);
      gain.connect(masterGain);
      oscillator.start(now + delay);
      oscillator.stop(now + delay + duration + 0.05);
    } catch (error) {
      // El audio es un extra: si falla, la partida sigue sin sonido.
    }
  }

  function playResult(correct, timedOut) {
    if (!state.sound) return;
    if (!ensureAudio()) return;

    if (correct) {
      tone(660, 0, 0.12, 'sine', 0.16);
      tone(880, 0.09, 0.12, 'sine', 0.16);
      tone(1320, 0.18, 0.2, 'sine', 0.14);
    } else {
      tone(150, 0, 0.26, 'sawtooth', 0.1);
      tone(98, 0.03, 0.32, 'square', 0.05);
    }

    if (timedOut) {
      tone(72, 0.34, 0.3, 'sawtooth', 0.08);
    }
  }

  function haptic(pattern) {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(pattern);
      }
    } catch (error) {
      // La vibración no está disponible en todos los navegadores.
    }
  }

  function updateSoundLabels() {
    const label = state.sound ? 'Sonido: activado' : 'Sonido: desactivado';

    screenEl.querySelectorAll('[data-action="toggle-sound"]').forEach((button) => {
      button.setAttribute('aria-pressed', state.sound ? 'true' : 'false');
      const labelElement = button.querySelector('.sound-label');
      if (labelElement) labelElement.textContent = label;
    });
  }

  function setSound(enabled) {
    state.sound = Boolean(enabled);

    if (state.sound) {
      ensureAudio();
      if (audioCtx && masterGain) {
        try {
          masterGain.gain.setTargetAtTime(0.9, audioCtx.currentTime, 0.01);
        } catch (error) {
          // Ignorado: el audio es opcional.
        }
      }
    } else if (audioCtx && masterGain) {
      try {
        masterGain.gain.setTargetAtTime(0, audioCtx.currentTime, 0.01);
      } catch (error) {
        // Ignorado.
      }
    }

    updateSoundLabels();
  }

  /* ---------------------------------------------------------------------- */
  /* Temporizador: reloj de pared, no acumulación de setInterval              */
  /* ---------------------------------------------------------------------- */

  function stopTimer() {
    if (state.tickId !== null) {
      window.clearInterval(state.tickId);
      state.tickId = null;
    }
  }

  function startTimer(roundId) {
    stopTimer();
    state.deadline = Date.now() + ROUND_MS;
    state.locked = false;
    state.answered = false;
    state.tickId = window.setInterval(() => tickTimer(roundId), TICK_MS);
    tickTimer(roundId);
  }

  function tickTimer(roundId) {
    if (roundId !== state.roundId) return;
    if (state.locked) return;

    const remaining = Math.max(0, state.deadline - Date.now());
    const fill = document.getElementById('timerFill');
    const timer = document.getElementById('timer');
    const warning = remaining > 0 && remaining <= WARN_MS;
    const danger = remaining <= 1000;

    if (fill) {
      const percent = remaining <= 0 ? 0 : remaining / ROUND_MS;
      fill.style.transform = `scaleX(${Math.min(1, Math.max(0, percent))})`;
      fill.classList.toggle('is-warning', warning);
      fill.classList.toggle('is-danger', danger);
    }

    if (timer) {
      timer.setAttribute('aria-valuenow', String(Math.round(remaining)));
      timer.classList.toggle('is-warning', warning);
      timer.classList.toggle('is-danger', danger);
    }

    if (remaining <= 0) {
      stopTimer();
      resolveTimeout(roundId);
    }
  }

  function resolveTimeout(roundId) {
    if (roundId !== state.roundId || state.locked) return;

    state.locked = true;
    state.answered = true;
    state.screen = 'result';

    const player = state.players[state.playerIndex];
    const statement = player && player.statements[state.statementIndex];
    if (!player || !statement) {
      finishGame();
      return;
    }

    Logic.recordAnswer(player, statement, null, true);
    playResult(false, true);
    haptic([200]);
    renderFeedback(false, true, null);
  }

  /* ---------------------------------------------------------------------- */
  /* Pantallas                                                               */
  /* ---------------------------------------------------------------------- */

  function renderSetup() {
    state.screen = 'setup';
    stopTimer();

    const two = state.playerCount === 2;
    const soundLabel = state.sound ? 'activado' : 'desactivado';

    render(`
      <section class="screen-inner setup" aria-labelledby="setup-title">
        <div class="topbar">
          <button type="button" class="sound-toggle" data-action="toggle-sound" aria-pressed="${state.sound ? 'true' : 'false'}">
            <span class="sound-label">Sonido: ${soundLabel}</span>
          </button>
        </div>

        <h1 id="setup-title">¿Cuela o no cuela?</h1>
        <p class="subtitle">8 afirmaciones · 10 segundos · Verdad o mentira</p>

        <div class="choice-group">
          <h2>¿Cuántos jugamos?</h2>
          <div class="choice-buttons" role="group" aria-label="Número de jugadores">
            <button type="button" class="choice${two ? '' : ' is-selected'}" data-action="select-players" data-count="1" aria-pressed="${two ? 'false' : 'true'}">1 persona</button>
            <button type="button" class="choice${two ? ' is-selected' : ''}" data-action="select-players" data-count="2" aria-pressed="${two ? 'true' : 'false'}">2 personas</button>
          </div>
        </div>

        <form id="setup-form" class="names-form" novalidate>
          ${two ? `
            <div class="field">
              <label for="name1">Nombre del jugador 1</label>
              <input id="name1" name="name1" type="text" autocomplete="off" maxlength="40" value="${escapeHtml(state.names[0])}">
            </div>
            <div class="field">
              <label for="name2">Nombre del jugador 2</label>
              <input id="name2" name="name2" type="text" autocomplete="off" maxlength="40" value="${escapeHtml(state.names[1])}">
            </div>
          ` : ''}
          <button type="submit" class="primary">Empezar</button>
        </form>

        <p class="hint">Cada afirmación dura 10 segundos. Si se acaba el tiempo, se cuenta como fallo.</p>
      </section>
    `, false);

    if (two) {
      focusFirst('#name1');
    } else {
      focusFirst('#setup-form button[type="submit"]');
    }
  }

  function renderQuestion() {
    document.documentElement.dataset.mode = String(state.playerCount);
    const player = state.players[state.playerIndex];
    const statement = player.statements[state.statementIndex];
    const total = player.statements.length;
    const number = state.statementIndex + 1;
    const progress = state.playerCount === 1
      ? `Pregunta ${number} de ${total}`
      : `Turno de ${player.name} · Pregunta ${number} de ${total}`;

    const answerAttr = statement.answer ? 'true' : 'false';
    const segments = Array.from({ length: 10 }, () => '<span></span>').join('');

    render(`
      <section class="screen-inner game" aria-labelledby="question-text">
        <div class="question-top">
          <p class="progress" id="progress">${escapeHtml(progress)}</p>
        </div>

        <div class="timer" id="timer" role="progressbar" aria-label="Tiempo restante" aria-valuemin="0" aria-valuemax="${ROUND_MS}" aria-valuenow="${ROUND_MS}">
          <div class="timer-segments" aria-hidden="true">${segments}</div>
          <div class="timer-fill" id="timerFill"></div>
        </div>

        <article class="statement-card" id="question-card" data-statement-id="${escapeHtml(statement.id)}" data-answer="${answerAttr}">
          <div class="statement-topline">
            <span class="statement-kicker">VERDAD O MENTIRA</span>
            <span class="statement-number">${String(number).padStart(2, '0')} / ${String(total).padStart(2, '0')}</span>
          </div>
          <h2 id="question-text">${escapeHtml(statement.statement)}</h2>
        </article>

        <div class="answer-buttons">
          <button type="button" class="answer answer-truth" data-action="answer" data-choice="true" data-statement-id="${escapeHtml(statement.id)}" data-answer="${answerAttr}">
            <span>VERDAD</span>
          </button>
          <button type="button" class="answer answer-lie" data-action="answer" data-choice="false" data-statement-id="${escapeHtml(statement.id)}" data-answer="${answerAttr}">
            <span>MENTIRA</span>
          </button>
        </div>

        <div id="feedback" class="feedback" hidden></div>
      </section>
    `, false);

    state.screen = 'question';
    focusFirst('#question-text');
    startTimer(state.roundId);
  }

  function renderFeedback(correct, timedOut, choice) {
    state.screen = 'result';

    const card = document.getElementById('question-card');
    if (card) {
      card.classList.toggle('is-correct', correct);
      card.classList.toggle('is-wrong', !correct);
    }

    screenEl.querySelectorAll('.answer').forEach((button) => {
      button.disabled = true;
      if (timedOut) return;
      const isChosen = button.dataset.choice === String(choice);
      button.classList.toggle('is-chosen', isChosen);
      button.classList.toggle('is-miss', !isChosen);
    });

    const player = state.players[state.playerIndex];
    const statement = player && player.statements[state.statementIndex];
    if (!statement) return;

    const title = timedOut ? 'Se acabó el tiempo' : correct ? '¡Correcto!' : 'Incorrecto';
    const correctAnswer = answerLabel(statement.answer);
    const chosenLabel = timedOut ? 'Sin responder (tiempo agotado)' : answerLabel(choice);
    const nextLabel = nextLabelFor();
    const iconMarkup = correct
      ? '<svg class="feedback-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path class="feedback-icon-path" pathLength="1" d="M4 12l5 5L20 6"/></svg>'
      : '<svg class="feedback-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path class="feedback-icon-path" pathLength="1" d="M6 6l12 12"/><path class="feedback-icon-path" pathLength="1" d="M18 6L6 18"/></svg>';

    const markup = `
      <div class="feedback ${correct ? 'is-correct' : 'is-wrong'}" role="group" aria-labelledby="feedback-title">
        <p class="feedback-title" id="feedback-title">
          ${iconMarkup}
          <span>${title}</span>
        </p>
        <p class="feedback-answer">La respuesta correcta era <strong>${escapeHtml(correctAnswer)}</strong>.</p>
        <p class="feedback-chosen">Elegiste: <strong>${escapeHtml(chosenLabel)}</strong>.</p>
        <p class="feedback-explanation">${escapeHtml(statement.explanation)}</p>
        ${sourceMarkup(statement.source)}
      </div>
      <button type="button" class="primary next-button" data-action="next">${escapeHtml(nextLabel)}</button>
    `;

    const feedback = document.getElementById('feedback');
    if (feedback) {
      feedback.hidden = false;
      feedback.innerHTML = markup;
    } else {
      const anchor = document.querySelector('.answer-buttons');
      if (anchor) anchor.insertAdjacentHTML('afterend', markup);
    }

    announce(`${title}. La respuesta correcta era ${correctAnswer}. ${statement.explanation}`);

    const nextButton = document.querySelector('[data-action="next"]');
    if (nextButton) nextButton.focus();
  }

  function nextLabelFor() {
    const player = state.players[state.playerIndex];
    const isLastOfPlayer = state.statementIndex >= player.statements.length - 1;
    if (isLastOfPlayer) {
      if (state.playerCount === 2 && state.playerIndex === 0) return 'Pásale el móvil';
      return 'Ver resultado';
    }
    return 'Siguiente';
  }

  function next() {
    if (!state.answered || transitioning) return;

    const player = state.players[state.playerIndex];
    if (state.statementIndex < player.statements.length - 1) {
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (state.playerCount === 2 && !reduced) {
        const card = document.getElementById('question-card');
        const nextButton = document.querySelector('[data-action="next"]');
        if (card) card.classList.add('is-exiting');
        if (nextButton) nextButton.disabled = true;
        transitioning = true;
        window.setTimeout(() => {
          transitioning = false;
          goToQuestion(state.statementIndex + 1);
        }, 220);
        return;
      }
      goToQuestion(state.statementIndex + 1);
      return;
    }
    advanceAfterPlayer();
  }

  function advanceAfterPlayer() {
    if (state.playerCount === 2 && state.playerIndex === 0) {
      showPass(1);
      return;
    }
    finishGame();
  }

  function goToQuestion(index) {
    stopTimer();

    const player = state.players[state.playerIndex];
    if (!player) {
      finishGame();
      return;
    }
    if (index >= player.statements.length) {
      advanceAfterPlayer();
      return;
    }

    state.statementIndex = index;
    state.locked = false;
    state.answered = false;
    state.roundId += 1;
    renderQuestion();
  }

  function showPass(index) {
    stopTimer();

    const player = state.players[index];
    if (!player) {
      finishGame();
      return;
    }

    state.playerIndex = index;
    state.statementIndex = 0;
    state.locked = true;
    state.answered = false;
    state.roundId += 1;

    render(`
      <section class="screen-inner pass" aria-labelledby="pass-title">
        <div class="pass-card">
          <p class="mono-label pass-kicker">Cambio de turno</p>
          <h1 id="pass-title">Pásale el móvil a ${escapeHtml(player.name)}</h1>
          <p class="pass-text">Cuando lo tenga, pulsa para empezar su ronda.</p>
          <button type="button" class="primary" data-action="pass-confirm">Ya está</button>
        </div>
      </section>
    `, false);

    focusFirst('#pass-title');
    announce(`Pásale el móvil a ${player.name}. Cuando lo tenga, pulsa para empezar su ronda.`);
  }

  function partitionAnswers(answers) {
    const failed = [];
    const correct = [];
    answers.forEach((entry) => {
      if (entry.correct) correct.push(entry);
      else failed.push(entry);
    });
    return [...failed, ...correct];
  }

  function answerRow(entry) {
    const statement = entry.statement;
    const chosen = entry.timedOut ? 'Sin responder (tiempo agotado)' : answerLabel(entry.choice);
    const correct = answerLabel(statement.answer);
    const status = entry.correct ? 'Acertado' : 'Fallado';

    return `
      <li class="answer-item ${entry.correct ? 'is-correct' : 'is-failed'}">
        <p class="answer-status">${status}</p>
        <p class="answer-statement">${escapeHtml(statement.statement)}</p>
        <p class="answer-meta">Elegiste: <strong>${escapeHtml(chosen)}</strong> · Correcta: <strong>${escapeHtml(correct)}</strong></p>
        <p class="answer-explanation">${escapeHtml(statement.explanation)}</p>
        ${sourceMarkup(statement.source)}
      </li>
    `;
  }

  function finishGame() {
    stopTimer();
    renderFinal();
  }

  function animateFinalScores() {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const cards = screenEl.querySelectorAll('.result-card');

    cards.forEach((card, index) => {
      const scoreEl = card.querySelector('.result-score');
      if (!scoreEl) return;
      const target = Number(scoreEl.dataset.scoreTo);
      const total = Number(scoreEl.dataset.total);
      if (reduced || !Number.isFinite(target) || !Number.isFinite(total)) {
        scoreEl.textContent = `${target}/${total}`;
        return;
      }

      window.setTimeout(() => {
        const started = performance.now();
        const duration = 520;

        function frame(now) {
          const progress = Math.min(1, (now - started) / duration);
          const eased = 1 - Math.pow(1 - progress, 3);
          const value = Math.round(target * eased);
          scoreEl.textContent = `${value}/${total}`;
          if (progress < 1) requestAnimationFrame(frame);
          else scoreEl.textContent = `${target}/${total}`;
        }

        requestAnimationFrame(frame);
      }, index * 80);
    });
  }

  function confettiMarkup() {
    const colors = ['var(--ink)', 'var(--signal)', 'var(--paper)', 'var(--correct)', 'var(--wrong)'];
    let seed = 20261211;
    const random = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };

    const pieces = [];
    for (let index = 0; index < 26; index += 1) {
      const x = (2 + random() * 96).toFixed(2);
      const dx = (random() * 180 - 90).toFixed(0);
      const delay = (random() * 180).toFixed(0);
      const duration = (900 + random() * 400).toFixed(0);
      const size = (8 + Math.floor(random() * 10)).toString();
      const spin = (random() * 720 - 360).toFixed(0);
      const circle = random() > 0.55;
      pieces.push(
        `<span class="confetti-piece${circle ? ' confetti-piece--circle' : ''}" style="--x:${x}%;--dx:${dx}px;--delay:${delay}ms;--duration:${duration}ms;--size:${size}px;--spin:${spin}deg;--color:${colors[index % colors.length]}"></span>`,
      );
    }

    return `<div class="confetti" aria-hidden="true">${pieces.join('')}</div>`;
  }

  function renderFinal() {
    state.screen = 'final';

    const players = state.players;
    const cards = players.map((player, index) => {
      const total = player.statements.length;
      const title = Logic.getTitle(player.score, total);
      return `
        <article class="result-card" style="--delay:${index * 60}ms">
          <h2 class="result-name">${escapeHtml(player.name)}</h2>
          <p class="result-score" data-score-to="${player.score}" data-total="${total}">0/${total}</p>
          <p class="result-title">${escapeHtml(title)}</p>
        </article>
      `;
    }).join('');

    const answerSections = players.map((player) => {
      const total = player.statements.length;
      const ordered = partitionAnswers(player.answers);
      const rows = ordered.map((entry) => answerRow(entry)).join('');
      return `
        <div class="answer-player">
          <h3>${escapeHtml(player.name)}</h3>
          <ol class="answer-list">${rows}</ol>
        </div>
      `;
    }).join('');

    announce(
      `Resultado. ${players
        .map((player) => `${player.name}: ${Logic.getTitle(player.score, player.statements.length)}`)
        .join('. ')}.`,
    );

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const perfect = players.every((player) => player.score === player.statements.length);
    const confetti = perfect && !reducedMotion ? confettiMarkup() : '';

    render(`
      <section class="screen-inner final" aria-labelledby="final-title">
        <h1 id="final-title">Resultado</h1>
        <div class="result-grid ${players.length === 2 ? 'is-two' : ''}">
          ${cards}
        </div>
        <details class="answers">
          <summary>Ver sus respuestas</summary>
          ${answerSections}
        </details>
        <div class="final-actions">
          <button type="button" class="primary" data-action="rematch">Revancha</button>
          <button type="button" class="secondary" data-action="change-players">Cambiar jugadores</button>
        </div>
        ${confetti}
      </section>
    `, true);

    animateFinalScores();
    focusFirst('#final-title');
  }

  /* ---------------------------------------------------------------------- */
  /* Flujo                                                                   */
  /* ---------------------------------------------------------------------- */

  function buildDeck(playerCount) {
    const previous = state.players;
    const previousIds = new Set(
      (previous || []).flatMap((player) => player.statements.map((statement) => statement.id)),
    );
    const canDiffer = statements.length > 8;

    let deck = null;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      deck = Logic.createDeck(statements, playerCount, Math.random);
      if (!canDiffer) return deck;

      const ids = new Set(deck.flatMap((player) => player.statements.map((statement) => statement.id)));
      const sameSet = ids.size === 8 && ids.size === previousIds.size && [...ids].every((id) => previousIds.has(id));
      if (!sameSet) return deck;
    }
    return deck;
  }

  function startGame(playerCount, names) {
    if (!Array.isArray(statements) || statements.length < 8) {
      screenEl.innerHTML = '<section class="screen-inner"><h1>No hay datos disponibles</h1><p>El dataset está vacío o no tiene suficientes afirmaciones.</p></section>';
      return;
    }

    let deck;
    try {
      deck = buildDeck(playerCount);
    } catch (error) {
      screenEl.innerHTML = `<section class="screen-inner"><h1>No se pudo empezar</h1><p>${escapeHtml(error.message)}</p></section>`;
      return;
    }

    state.playerCount = playerCount;
    state.players = deck;
    state.names = names.slice(0, playerCount);

    state.players.forEach((player, index) => {
      player.name = state.names[index] || `Jugador ${index + 1}`;
      player.score = 0;
      player.answers = [];
    });

    state.playerIndex = 0;
    state.statementIndex = 0;
    state.roundId += 1;
    goToQuestion(0);
  }

  function rematch() {
    const playerCount = state.playerCount;
    const names = state.names.slice();
    const deck = buildDeck(playerCount);

    state.players = deck;
    state.names = names;
    state.playerIndex = 0;
    state.statementIndex = 0;
    state.roundId += 1;
    goToQuestion(0);
  }

  function answer(choice) {
    if (state.locked) return;

    const player = state.players[state.playerIndex];
    const statement = player && player.statements[state.statementIndex];
    if (!player || !statement) return;

    state.locked = true;
    state.answered = true;
    stopTimer();

    Logic.recordAnswer(player, statement, choice, false);
    const correct = choice === statement.answer;
    playResult(correct, false);
    haptic(correct ? [30] : [120, 60, 120]);
    renderFeedback(correct, false, choice);
  }

  function handleClick(event) {
    const target = event.target;
    if (!target || typeof target.closest !== 'function') return;
    const button = target.closest('[data-action]');
    if (!button) return;

    switch (button.dataset.action) {
      case 'select-players':
        state.playerCount = Number(button.dataset.count) === 2 ? 2 : 1;
        renderSetup();
        break;
      case 'toggle-sound':
        setSound(!state.sound);
        break;
      case 'answer':
        answer(button.dataset.choice === 'true');
        break;
      case 'next':
        next();
        break;
      case 'pass-confirm':
        goToQuestion(0);
        break;
      case 'rematch':
        rematch();
        break;
      case 'change-players':
        renderSetup();
        break;
      default:
        break;
    }
  }

  function handleSubmit(event) {
    event.preventDefault();
    const form = event.target;
    if (!form || form.id !== 'setup-form') return;

    if (state.playerCount === 2) {
      const name1 = (form.elements.name1.value || '').trim() || DEFAULT_NAMES[0];
      const name2 = (form.elements.name2.value || '').trim() || DEFAULT_NAMES[1];
      startGame(2, [name1, name2]);
      return;
    }

    startGame(1, [state.names[0] || DEFAULT_NAMES[0]]);
  }

  function init() {
    screenEl.addEventListener('click', handleClick);
    screenEl.addEventListener('submit', handleSubmit);

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && state.screen === 'question' && !state.locked) {
        tickTimer(state.roundId);
      }
    });

    // Los navegadores exigen un gesto para crear/reanudar el AudioContext.
    document.addEventListener('pointerdown', () => {
      if (state.sound) ensureAudio();
    }, { once: true, capture: true });

    // Parallax leve con puntero, solo escritorio y sin movimiento reducido.
    const parallaxQuery = window.matchMedia('(min-width: 720px) and (prefers-reduced-motion: no-preference)');
    let parallaxFrame = null;

    function handlePointerMove(event) {
      if (!parallaxQuery.matches) return;
      if (parallaxFrame) return;
      parallaxFrame = window.requestAnimationFrame(() => {
        const x = (event.clientX / window.innerWidth - 0.5) * -14;
        const y = (event.clientY / window.innerHeight - 0.5) * -14;
        document.documentElement.style.setProperty('--mx', `${x.toFixed(2)}px`);
        document.documentElement.style.setProperty('--my', `${y.toFixed(2)}px`);
        parallaxFrame = null;
      });
    }

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    parallaxQuery.addEventListener('change', () => {
      if (!parallaxQuery.matches) {
        document.documentElement.style.removeProperty('--mx');
        document.documentElement.style.removeProperty('--my');
      }
    });

    renderSetup();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();