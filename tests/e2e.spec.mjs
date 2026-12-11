import { test, expect } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * E2E de "¿Cuela o no cuela?" con Chrome instalado (o channel chrome).
 *
 * Ejecutar (el coordinador instala la devDependency playwright):
 *   npx playwright test tests/e2e.spec.mjs
 *
 * Supuestos del DOM (el implementador debe exponerlos):
 *   - La afirmación actual tiene data-statement-id y data-answer.
 *   - Las afirmaciones están disponibles como STATEMENTS global (o se lee
 *     src/statements.json como respaldo).
 *   - Botones "1 persona"/"2 personas", "Empezar", "VERDAD"/"MENTIRA",
 *     "Siguiente"/"Ver resultado"/"Pásale el móvil", "Ya está", "Revancha".
 *
 * No se hardcodean afirmaciones: cada respuesta se lee del DOM (data-answer)
 * y se cruza con STATEMENTS por id.
 * Además: capturas en reports/screenshots/ (390x844/1280x800: setup/question/
 * result/pass/final), chequeo de overflow/contraste/touch targets/recursos
 * externos, prefers-reduced-motion, temporizador ~10s con animaciones y
 * transiciones que no bloquean, y feedback texto+icono.
 */

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const INDEX_HTML = resolve(ROOT, 'index.html');
const STATEMENTS_JSON = resolve(ROOT, 'src', 'statements.json');
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PAGE_URL = pathToFileURL(INDEX_HTML).href;

const missing = [];
if (!existsSync(INDEX_HTML)) missing.push('index.html (ejecuta node build.mjs)');
if (!existsSync(STATEMENTS_JSON)) {
  missing.push('src/statements.json (ejecuta node scripts/merge-data.mjs)');
} else {
  let count = 0;
  try {
    const parsed = JSON.parse(readFileSync(STATEMENTS_JSON, 'utf8'));
    count = Array.isArray(parsed) ? parsed.length : 0;
  } catch {
    count = 0;
  }
  if (count !== 100) missing.push(`src/statements.json no tiene 100 registros (actual: ${count})`);
}

test.beforeAll(() => {
  if (missing.length > 0) {
    test.skip(true, `Faltan artefactos para E2E: ${missing.join('; ')}. El spec está listo; ejecútalo cuando existan el build y los 100 datos.`);
  }
});

const launchOptions = existsSync(CHROME)
  ? { executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] }
  : { channel: 'chrome', args: ['--no-sandbox', '--disable-dev-shm-usage'] };

test.use({ launchOptions, viewport: { width: 1280, height: 800 } });

const ACTION_BUTTON = /siguiente|ver resultado|p[áa]sale el móvil|continuar/i;
const PASS_SCREEN = /p[áa]sale el móvil/i;

async function readStatementsFromPage(page) {
  return page.evaluate(() => {
    const candidate = typeof STATEMENTS !== 'undefined' ? STATEMENTS : window.STATEMENTS;
    return Array.isArray(candidate) ? candidate : null;
  });
}

async function getStatements(page) {
  const fromPage = await readStatementsFromPage(page);
  if (fromPage) return fromPage;
  return JSON.parse(readFileSync(STATEMENTS_JSON, 'utf8'));
}

function answerFromValue(value) {
  const normalized = String(value ?? '').trim().toLowerCase();
  if (normalized === 'true' || normalized === 'verdad' || normalized === 'correct') return 'verdad';
  if (normalized === 'false' || normalized === 'mentira') return 'mentira';
  return null;
}

async function currentStatement(page) {
  return page.evaluate(() => {
    const candidates = [...document.querySelectorAll('[data-statement-id]')].filter((element) => {
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return rect.width > 0
        && rect.height > 0
        && style.display !== 'none'
        && style.visibility !== 'hidden'
        && Number(style.opacity) !== 0;
    });
    if (candidates.length === 0) return null;

    const withAnswer = candidates.find((element) => element.hasAttribute('data-answer'));
    const element = withAnswer ?? candidates[0];
    return {
      id: element.getAttribute('data-statement-id'),
      answer: element.getAttribute('data-answer'),
    };
  });
}

async function currentId(page) {
  const statement = await currentStatement(page);
  return statement?.id ?? null;
}

function expectedAnswer(statement, statements) {
  const direct = answerFromValue(statement.answer);
  if (direct) return direct;

  const found = statements?.find((record) => record.id === statement.id);
  if (found) return found.answer ? 'verdad' : 'mentira';

  throw new Error(`No se pudo determinar la respuesta de ${statement.id}: falta data-answer y el id no está en STATEMENTS`);
}

async function answerCorrectly(page, statement, statements) {
  const answer = expectedAnswer(statement, statements);
  const button = page.getByRole('button', { name: new RegExp(`^${answer}$`, 'i') }).first();
  await expect(button).toBeVisible({ timeout: 5000 });
  await button.click();
}

async function actionButton(page) {
  const button = page.getByRole('button', { name: ACTION_BUTTON }).last();
  await expect(button).toBeVisible({ timeout: 5000 });
  return button;
}

async function waitForNextStatement(page, previousId) {
  await expect.poll(async () => {
    const id = await currentId(page);
    return id !== null && id !== previousId ? id : null;
  }, { timeout: 3000 }).not.toBeNull();
}

async function playSegment(page, statements, count) {
  const ids = [];

  for (let index = 0; index < count; index += 1) {
    const statement = await currentStatement(page);
    expect(statement, `No hay afirmación visible en la pregunta ${index + 1} (data-statement-id/data-answer)`).not.toBeNull();
    ids.push(statement.id);

    await answerCorrectly(page, statement, statements);
    const action = await actionButton(page);

    if (index < count - 1) {
      await action.click();
      await waitForNextStatement(page, statement.id);
    } else {
      await action.click();
    }
  }

  return ids;
}

async function startGame(page, players, names = []) {
  const mode = page.getByRole('button', { name: players === 1 ? /1 persona/i : /2 personas?/i });
  await expect(mode).toBeVisible({ timeout: 5000 });
  await mode.click();

  if (players === 2) {
    const fillName = async (player, name) => {
      const byLabel = page.getByLabel(new RegExp(`jugador ${player}`, 'i')).first();
      if (await byLabel.count()) {
        await byLabel.fill(name);
        return;
      }
      const byPlaceholder = page.getByPlaceholder(new RegExp(`jugador ${player}`, 'i')).first();
      if (await byPlaceholder.count()) {
        await byPlaceholder.fill(name);
        return;
      }
      const inputs = page.locator('input:not([type="checkbox"]):not([type="radio"])');
      if ((await inputs.count()) >= player) {
        await inputs.nth(player - 1).fill(name);
        return;
      }
      throw new Error(`No encontré el campo del nombre del jugador ${player}`);
    };

    await fillName(1, names[0]);
    await fillName(2, names[1]);
  }

  const start = page.getByRole('button', { name: /empezar/i });
  if (await start.isVisible().catch(() => false)) await start.click();

  await expect(page.locator('[data-statement-id]').first()).toBeVisible({ timeout: 5000 });
}

function scoreRegex(correct, total) {
  return new RegExp(`${correct}\\s*\\/\\s*${total}|${correct}\\s+de\\s+${total}`, 'i');
}

async function expectResult(page, correct, total, title) {
  await expect(page.locator('#screen').getByText(/resultado/i).first()).toBeVisible();
  await expect(page.getByText(scoreRegex(correct, total)).first()).toBeVisible();
  if (title) await expect(page.getByText(title, { exact: true })).toBeVisible();
}

const SCREENSHOTS = resolve(ROOT, 'reports', 'screenshots');

const VIEWPORTS = [
  { label: 'mobile-390x844', width: 390, height: 844 },
  { label: 'desktop-1280x800', width: 1280, height: 800 },
];

function stateSelectors(state) {
  return [
    `[data-state="${state}"]`,
    `[data-screen="${state}"]`,
    `[data-page="${state}"]`,
    `[data-view="${state}"]`,
    `[data-testid="state-${state}"]`,
    `.is-${state}`,
    `.state-${state}`,
    `.screen-${state}`,
  ];
}

async function waitForState(page, states, timeout = 5000) {
  const list = Array.isArray(states) ? states : [states];
  for (const state of list) {
    for (const selector of stateSelectors(state)) {
      const visibleLocator = page.locator(selector).filter({ visible: true }).first();
      if ((await visibleLocator.count()) > 0) {
        await expect(visibleLocator).toBeVisible({ timeout });
        return selector;
      }
    }
  }
  return null;
}

async function auditContrast(page) {
  return page.evaluate(() => {
    const problems = [];

    function parseColor(value) {
      if (!value) return null;
      const trimmed = value.trim();
      if (trimmed.startsWith('#')) {
        let hex = trimmed.slice(1);
        if (hex.length === 3 || hex.length === 4) hex = [...hex].map((char) => char + char).join('');
        if (hex.length === 6 || hex.length === 8) {
          return {
            r: parseInt(hex.slice(0, 2), 16),
            g: parseInt(hex.slice(2, 4), 16),
            b: parseInt(hex.slice(4, 6), 16),
            a: hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1,
          };
        }
        return null;
      }
      const match = trimmed.match(/rgba?\(([^)]+)\)/);
      if (!match) return null;
      const parts = match[1].split(/[,\s/]+/).filter(Boolean).map(Number);
      if (parts.length < 3 || parts.some((part) => Number.isNaN(part))) return null;
      return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
    }

    const channel = (value) => {
      const normalized = value / 255;
      return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
    };

    const luminance = ({ r, g, b }) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);

    const ratio = (foreground, background) => {
      const fg = luminance(foreground);
      const bg = luminance(background);
      return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
    };

    function effectiveBackground(element) {
      let node = element;
      while (node) {
        const background = parseColor(getComputedStyle(node).backgroundColor);
        if (background && background.a > 0) return background;
        node = node.parentElement;
      }
      return { r: 255, g: 255, b: 255, a: 1 };
    }

    function check(element, threshold, label) {
      if (!element) return;
      const style = getComputedStyle(element);
      const foreground = parseColor(style.color);
      if (!foreground || foreground.a < 1) return;
      const background = effectiveBackground(element);
      const value = ratio(foreground, background);
      if (value < threshold) problems.push(`${label}: ${value.toFixed(2)}:1 (mínimo ${threshold})`);
    }

    const root = getComputedStyle(document.documentElement);
    const token = (name) => root.getPropertyValue(name).trim();

    const tokenPairs = [
      ['--text', '--bg', 4.5, 'texto sobre fondo'],
      ['--text', '--surface', 4.5, 'texto sobre tarjeta'],
      ['--muted', '--bg', 4.5, 'texto secundario sobre fondo'],
      ['--accent-text', '--accent', 4.5, 'texto sobre acento'],
      ['--correct', '--correct-bg', 4.5, 'correcto sobre fondo'],
      ['--wrong', '--wrong-bg', 4.5, 'error sobre fondo'],
    ];

    for (const [foregroundName, backgroundName, threshold, label] of tokenPairs) {
      const foreground = parseColor(token(foregroundName));
      const background = parseColor(token(backgroundName));
      if (!foreground || !background) continue;
      const value = ratio(foreground, background);
      if (value < threshold) problems.push(`token ${label}: ${value.toFixed(2)}:1 (mínimo ${threshold})`);
    }

    const visible = (element) => {
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
    };

    document.querySelectorAll('h1, [data-statement-id], button:not(:disabled), a').forEach((element) => {
      if (!visible(element)) return;
      const style = getComputedStyle(element);
      const fontSize = Number.parseFloat(style.fontSize) || 16;
      const weight = Number(style.fontWeight) || 400;
      const large = fontSize >= 24 || (fontSize >= 18.66 && weight >= 700);
      const text = (element.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 50);
      check(element, large ? 3 : 4.5, `${element.tagName.toLowerCase()} "${text}"`);
    });

    return { problems: problems.slice(0, 20) };
  });
}

async function expectFeedbackWithIcon(page, pattern) {
  const feedback = page.getByText(pattern).filter({ visible: true }).first();
  await expect(feedback).toBeVisible({ timeout: 5000 });

  const info = await feedback.evaluate((element) => {
    const root = element.closest('[data-feedback], [class*="feedback" i], [class*="correct" i], [class*="incorrect" i], [class*="alert" i], [class*="result" i]')
      ?? element.parentElement
      ?? element;
    const icon = root.querySelector(
      'svg, [role="img"], [data-icon], [class*="icon" i], [class*="check" i], [class*="cross" i], [class*="mark" i]',
    );
    return {
      text: (root.textContent ?? '').trim().replace(/\s+/g, ' '),
      hasIcon: Boolean(icon),
      icon: icon ? (icon.getAttribute('aria-label') ?? icon.getAttribute('data-icon') ?? icon.tagName.toLowerCase()) : null,
    };
  });

  expect(info.text, 'El feedback debe incluir texto').toMatch(pattern);
  expect(info.hasIcon, `El feedback debe incluir un icono además del texto (texto+icono, no solo color): ${info.icon ?? 'ninguno'}`).toBe(true);
}

async function captureScreenshot(page, filename) {
  await mkdir(SCREENSHOTS, { recursive: true });
  const path = join(SCREENSHOTS, filename);
  await page.screenshot({ path, animations: 'disabled', caret: 'hide' });
  return path;
}

async function assertVisualPage(page, {
  label,
  text,
  state,
  testId,
  expectFeedbackIcon = false,
  externalRequests,
}) {
  if (text) await expect(page.getByText(text, { exact: false }).filter({ visible: true }).first()).toBeVisible({ timeout: 5000 });
  if (testId) await expect(page.locator(testId).filter({ visible: true }).first()).toBeVisible({ timeout: 5000 });
  if (state) {
    const selector = await waitForState(page, state);
    if (selector) expect(selector).toBeTruthy();
  }

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `Desbordes horizontales en ${label}: ${overflow}px`).toBeLessThanOrEqual(1);

  expect(externalRequests, `Recursos externos cargados en ${label}: ${externalRequests.join(', ')}`).toEqual([]);

  const resources = await page.evaluate(() => performance.getEntriesByType('resource')
    .map((entry) => entry.name)
    .filter((url) => /^https?:/i.test(url) && !url.startsWith(location.origin)));
  expect(resources, `Recursos HTTP en ${label}: ${resources.join(', ')}`).toEqual([]);

  const targets = await page.evaluate(() => [...document.querySelectorAll('button')]
    .filter((element) => {
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
    })
    .map((element) => {
      const rect = element.getBoundingClientRect();
      return {
        text: (element.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 60),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      };
    }));

  const small = targets.filter((target) => target.height < 44 || target.width < 44);
  expect(small, `Touch targets < 44px en ${label}: ${JSON.stringify(small)}`).toEqual([]);

  const primarySmall = targets.filter((target) => target.height < 48
    && /(verdad|mentira|siguiente|ver resultado|empezar|revancha|ya está|pásale el móvil)/i.test(target.text));
  expect(primarySmall, `Acciones primarias < 48px de alto en ${label}: ${JSON.stringify(primarySmall)}`).toEqual([]);

  const contrast = await auditContrast(page);
  expect(contrast.problems, `Contraste en ${label}: ${contrast.problems.join('; ')}`).toEqual([]);

  if (expectFeedbackIcon) {
    await expectFeedbackWithIcon(page, /correcto|incorrecto|tiempo/i);
  }
}

test.describe('flujos principales', () => {
  test('1 jugador: acertar 8/8 da 8/8 y "Sherlock móvil"', async ({ page }) => {
    await page.goto(PAGE_URL);
    await startGame(page, 1);

    const statements = await getStatements(page);
    const ids = await playSegment(page, statements, 8);

    expect(new Set(ids).size).toBe(8);
    await expectResult(page, 8, 8, 'Sherlock móvil');
  });

  test('2 jugadores: paso de móvil, 4/4 cada uno y dos tarjetas', async ({ page }) => {
    await page.goto(PAGE_URL);
    await startGame(page, 2, ['Ana', 'Luis']);

    const statements = await getStatements(page);

    const playerOne = await playSegment(page, statements, 4);
    await expect(page.locator('#screen').getByText(PASS_SCREEN)).toBeVisible({ timeout: 5000 });

    await page.getByRole('button', { name: /ya está/i }).click();

    const playerTwo = await playSegment(page, statements, 4);
    await expect(page.locator('#screen').getByText(/resultado/i).first()).toBeVisible();

    expect(new Set([...playerOne, ...playerTwo]).size).toBe(8);
    await expect(page.locator('#screen .result-name').filter({ hasText: 'Ana' })).toBeVisible();
    await expect(page.locator('#screen .result-name').filter({ hasText: 'Luis' })).toBeVisible();
    await expect(page.locator('#screen').getByText(new RegExp('4\\s*/\\s*4|4 de 4', 'i'))).toHaveCount(2);
  });

  test('timeout: "Se acabó el tiempo" y cuenta como fallo (7/8 al acertar el resto)', async ({ page }) => {
    await page.goto(PAGE_URL);
    await startGame(page, 1);

    const first = await currentStatement(page);
    expect(first).not.toBeNull();

    await expect(page.locator('#screen').getByText(/se acab[óo] el tiempo/i)).toBeVisible({ timeout: 15000 });

    const action = await actionButton(page);
    await action.click();
    await waitForNextStatement(page, first.id);

    const statements = await getStatements(page);
    await playSegment(page, statements, 7);

    await expectResult(page, 7, 8, null);
  });

  test('revancha: otras 8 y marcador a cero', async ({ page }) => {
    await page.goto(PAGE_URL);
    await startGame(page, 1);

    const statements = await getStatements(page);
    const firstRound = await playSegment(page, statements, 8);
    await expectResult(page, 8, 8, 'Sherlock móvil');

    await page.getByRole('button', { name: /revancha/i }).click();
    await expect(page.locator('[data-statement-id]').first()).toBeVisible({ timeout: 5000 });

    // Si el marcador no se hubiera reiniciado, la rematch acabaría en 16/16.
    const secondRound = await playSegment(page, statements, 8);
    await expectResult(page, 8, 8, 'Sherlock móvil');

    expect(new Set(secondRound).size).toBe(8);
    expect([...secondRound].sort()).not.toEqual([...firstRound].sort());
  });
});

test.describe('diseño, motion y capturas', () => {
  for (const viewport of VIEWPORTS) {
    test(`capturas y chequeo visual — ${viewport.label}`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });

      const externalRequests = [];
      page.on('request', (request) => {
        const url = request.url();
        if (/^https?:/i.test(url) && !url.startsWith(PAGE_URL)) externalRequests.push(url);
      });

      // 1J: setup, question, result (feedback tras la primera respuesta), final.
      await page.goto(PAGE_URL);
      await waitForState(page, ['setup', 'home']);
      await captureScreenshot(page, `${viewport.label}-setup-1j.png`);
      await assertVisualPage(page, {
        label: `${viewport.label} setup 1J`,
        text: /¿Cuela o no cuela\?/,
        state: ['setup', 'home'],
        externalRequests,
      });

      await startGame(page, 1);
      await waitForState(page, ['question', 'playing']);
      await expect(page.locator('[data-statement-id]').first()).toBeVisible();
      await captureScreenshot(page, `${viewport.label}-question-1j.png`);
      await assertVisualPage(page, {
        label: `${viewport.label} question 1J`,
        state: ['question', 'playing'],
        testId: '[data-statement-id]',
        externalRequests,
      });

      const statements = await getStatements(page);
      const first = await currentStatement(page);
      expect(first).not.toBeNull();

      await answerCorrectly(page, first, statements);
      await expect(page.getByText(/correcto|incorrecto|tiempo/i).first()).toBeVisible();
      await captureScreenshot(page, `${viewport.label}-result-1j.png`);
      await assertVisualPage(page, {
        label: `${viewport.label} result/feedback 1J`,
        text: /correcto|incorrecto|tiempo/i,
        expectFeedbackIcon: true,
        externalRequests,
      });

      await (await actionButton(page)).click();
      await waitForNextStatement(page, first.id);
      await playSegment(page, statements, 7);
      await waitForState(page, ['final', 'result']);
      await captureScreenshot(page, `${viewport.label}-final-1j.png`);
      await assertVisualPage(page, {
        label: `${viewport.label} final 1J`,
        text: /resultado/i,
        state: ['final', 'result'],
        externalRequests,
      });

      // 2J: question, pass y final (el setup ya se capturó en la ronda 1J).
      await page.goto(PAGE_URL);
      await startGame(page, 2, ['Ana', 'Luis']);
      await waitForState(page, ['question', 'playing']);
      await expect(page.locator('[data-statement-id]').first()).toBeVisible();
      await captureScreenshot(page, `${viewport.label}-question-2j.png`);
      await assertVisualPage(page, {
        label: `${viewport.label} question 2J`,
        state: ['question', 'playing'],
        testId: '[data-statement-id]',
        externalRequests,
      });

      const statementsTwo = await getStatements(page);
      const playerOne = await playSegment(page, statementsTwo, 4);
      await expect(page.locator('#screen').getByText(PASS_SCREEN)).toBeVisible();
      await waitForState(page, ['pass']);
      await captureScreenshot(page, `${viewport.label}-pass-2j.png`);
      await assertVisualPage(page, {
        label: `${viewport.label} pass 2J`,
        text: PASS_SCREEN,
        state: ['pass'],
        externalRequests,
      });

      await page.getByRole('button', { name: /ya está/i }).click();
      const playerTwo = await playSegment(page, statementsTwo, 4);
      await expect(page.locator('#screen').getByText(/resultado/i).first()).toBeVisible();
      await waitForState(page, ['final', 'result']);
      await captureScreenshot(page, `${viewport.label}-final-2j.png`);
      await assertVisualPage(page, {
        label: `${viewport.label} final 2J`,
        text: /resultado/i,
        state: ['final', 'result'],
        externalRequests,
      });

      expect(new Set([...playerOne, ...playerTwo]).size).toBe(8);
      await expect(page.locator('#screen').getByText(new RegExp('4\\s*/\\s*4|4 de 4', 'i'))).toHaveCount(2);
    });
  }

  test('prefers-reduced-motion: animaciones minimizadas y partida jugable', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });

    const externalRequests = [];
    page.on('request', (request) => {
      const url = request.url();
      if (/^https?:/i.test(url) && !url.startsWith(PAGE_URL)) externalRequests.push(url);
    });

    await page.goto(PAGE_URL);
    await startGame(page, 1);

    const motion = await page.evaluate(() => {
      const duration = (value) => (value === 'none' ? 0 : Number.parseFloat(value) || 0);
      const elements = [document.body, ...document.querySelectorAll('h1, button, [data-statement-id], [role="progressbar"]')];
      const animated = [];

      for (const element of elements) {
        const style = getComputedStyle(element);
        const total = Math.max(duration(style.animationDuration), duration(style.transitionDuration));
        if (total > 0.01) {
          animated.push({
            tag: element.tagName.toLowerCase(),
            animationDuration: style.animationDuration,
            animationName: style.animationName,
            transitionDuration: style.transitionDuration,
            total: Number(total.toFixed(3)),
          });
        }
      }

      return { matches: matchMedia('(prefers-reduced-motion: reduce)').matches, animated: animated.slice(0, 20) };
    });

    expect(motion.matches, 'El navegador debe exponer prefers-reduced-motion: reduce').toBe(true);
    expect(motion.animated, `Animaciones > 10ms con reduce-motion: ${JSON.stringify(motion.animated)}`).toEqual([]);
    expect(externalRequests).toEqual([]);

    const statements = await getStatements(page);
    const first = await currentStatement(page);
    expect(first).not.toBeNull();

    await answerCorrectly(page, first, statements);
    await expectFeedbackWithIcon(page, /correcto|incorrecto|tiempo/i);

    const next = await actionButton(page);
    const covered = await next.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const top = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      return top ? !element.contains(top) : null;
    });
    expect(covered, 'El botón Siguiente está cubierto con reduce-motion').toBe(false);
    await next.click();
    await waitForNextStatement(page, first.id);
  });

  test('temporizador ~10s con animaciones y transiciones que no bloquean', async ({ page }) => {
    const externalRequests = [];
    page.on('request', (request) => {
      const url = request.url();
      if (/^https?:/i.test(url) && !url.startsWith(PAGE_URL)) externalRequests.push(url);
    });

    await page.goto(PAGE_URL);
    await startGame(page, 1);

    const first = await currentStatement(page);
    expect(first).not.toBeNull();
    await expect(page.locator('[data-statement-id]').first()).toBeVisible();

    const startedAt = Date.now();
    await expect(page.locator('#screen').getByText(/se acab[óo] el tiempo/i)).toBeVisible({ timeout: 15000 });
    const elapsed = (Date.now() - startedAt) / 1000;
    expect(elapsed, `Tiempo hasta el timeout: ${elapsed.toFixed(2)}s`).toBeGreaterThanOrEqual(9);
    expect(elapsed).toBeLessThanOrEqual(13);

    const next = await actionButton(page);
    const covered = await next.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const top = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      return top ? !element.contains(top) : null;
    });
    expect(covered, 'El botón Siguiente está cubierto tras el timeout').toBe(false);
    await next.click();
    await waitForNextStatement(page, first.id);
    expect(externalRequests).toEqual([]);

    const statements = await getStatements(page);
    const current = await currentStatement(page);
    expect(current).not.toBeNull();

    await answerCorrectly(page, current, statements);
    const action = await actionButton(page);
    const coveredAction = await action.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const top = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      return top ? !element.contains(top) : null;
    });
    expect(coveredAction, 'El botón Siguiente está cubierto tras responder').toBe(false);
    await action.click();
    await waitForNextStatement(page, current.id);
  });
});

test.describe('viewport móvil 390x844', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('partida 1J completa sin scroll horizontal', async ({ page }) => {
    const overflow = async () => page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );

    await page.goto(PAGE_URL);
    expect(await overflow()).toBeLessThanOrEqual(1);

    await startGame(page, 1);
    expect(await overflow()).toBeLessThanOrEqual(1);

    const statements = await getStatements(page);
    await playSegment(page, statements, 8);

    await expectResult(page, 8, 8, 'Sherlock móvil');
    expect(await overflow()).toBeLessThanOrEqual(1);
  });
});

test.describe('escritorio 1280x800', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('home y primera pregunta sin overflow y botones de 48px', async ({ page }) => {
    await page.goto(PAGE_URL);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);

    await startGame(page, 1);

    for (const label of [/^verdad$/i, /^mentira$/i]) {
      const button = page.getByRole('button', { name: label }).first();
      await expect(button).toBeVisible();
      const box = await button.boundingBox();
      expect(box, `Botón ${label}`).not.toBeNull();
      expect(box.height).toBeGreaterThanOrEqual(48);
    }
  });
});