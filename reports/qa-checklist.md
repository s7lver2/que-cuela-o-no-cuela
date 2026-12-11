# QA e integración — ¿Cuela o no cuela?

Andamiaje de QA/integración listo. Este documento cubre (a) los scripts y tests entregados, (b) la validación con fixtures sintéticos y (c) el checklist manual para cuando exista la app final y los 100 datos.

**Alcance:** solo `scripts/check-block.mjs`, `scripts/merge-data.mjs`, `scripts/check-build.mjs`, `tests/data.test.mjs`, `tests/e2e.spec.mjs` y este informe. No se modificó la app, los datos, `package.json`, `build.mjs`, la plantilla ni los tests ajenos. No se instalaron dependencias ni se hizo commit/push.

---

## 1. Estado real del proyecto (comprobado en esta sesión)

Los demás agentes ya habían creado la app y los cinco bloques de datos. Estado observado:

| Artefacto | Estado |
|---|---|
| `index.html` | Existe, pero embebe los **8 registros de ejemplo** (4 true / 4 false), no los 100. |
| `src/statements.json` | **8 registros** (4/4), ejemplo. El merge real **no se ejecutó** por instrucción. |
| `src/data/programacion.json` | 30 registros, 15/15 — pasa `check-block`. |
| `src/data/ia.json` | 25 registros, 13/12 — pasa `check-block`. |
| `src/data/diseno.json` | 15 registros, 7/8 — pasa `check-block`. |
| `src/data/actualidad.json` | 15 registros, 8/7 — pasa `check-block`. |
| `src/data/economia.json` | 15 registros, 7/8 — pasa `check-block`. |
| Total bloques | **100 registros, 50 true / 50 false**. |
| Playwright | No instalado (`npm ls` vacío). |
| E2E | No ejecutado: falta el dataset de 100 y la devDependency. El spec está escrito y con guarda de skip. |

Comprobaciones concretas:

- `node scripts/check-block.mjs src/data/*.json` → **5/5 OK** con los recuentos esperados. (Un `year: 1843` de una fuente histórica era rechazado por un rango artificial 1900–2100; corregido a 1–2200 y revalidado.)
- `node scripts/check-build.mjs` → **exit 1**, pero solo por el dataset: 8 registros / 4-4 frente a 100 / 50-50. Las comprobaciones de recursos externos (script/link/img/CSS/iframe) están en 0 problemas.
- `node --test tests/data.test.mjs` → **5 pass / 3 fail**: fallan los tres que exigen 100 y 50-50 (el sample de 8 los cumple a la vez); esperado hasta el merge.
- `node scripts/merge-data.mjs` (destino real) **no se ejecutó**. Los cinco bloques están válidos y suman 100/50-50, pero el merge y el rebuild son del coordinador/implementador.

> El proyecto se está modificando en paralelo. Vuelve a ejecutar los comandos de la sección 3 después de que el implementador fusione y reconstruya; estos estados pueden quedar obsoletos.

---

## 2. Scripts y tests entregados

### `scripts/check-block.mjs`

Valida un bloque JSON por argv. Comprueba esquema, `topic` permitido, IDs únicos, `answer` boolean, longitudes (límites duros + rango orientativo como aviso), `source.title`, `source.url` https válida, `publisher`/`year` opcionales y ausencia de `</script>` (crudo y en textos). En modo completo exige un solo tema y el recuento exacto planificado.

- Exit 0: `OK <tema>: <n> records (<t> true / <f> false)`.
- Exit 1: `FALLO: ...` y una línea `- ...` por problema.
- `--allow-partial`: solo esquema/unicidad/URLs; útil para revisar un bloque en construcción.
- Años históricos válidos (1–2200, número o texto de 4 dígitos); rechaza 0/negativos/>2200.
- Bloque vacío, JSON inválido y JSON que no es array → exit 1.

### `scripts/merge-data.mjs`

Lee los cinco bloques de `src/data` (por defecto), valida el conjunto completo y **solo si todo pasa** escribe `src/statements.json` de forma atómica (temporal + rename). Valida 100 totales, 50/50, reparto por tema (30/15-15, 25/13-12, 15/7-8, 15/8-7, 15/7-8), esquema, IDs/statements únicos (incluye comparación normalizada), URLs https y ausencia de `</script>`. Si falla: no escribe, imprime tabla por tema y errores, exit 1. Es idempotente: si el contenido ya es idéntico, no reescribe.

Opciones: `--data-dir <dir>`, `--output <file>`, `--help`. Rechaza archivos `.json` extra en el directorio (evita backups/duplicados) y bloques faltantes.

### `scripts/check-build.mjs`

Tras `node build.mjs`, verifica que `index.html` no tiene `<script src>`, `<link rel="stylesheet" href>` (ni `<link>` remoto), `<img src=http>` (ni srcset remoto), `url(http/https)` en CSS (ni `@import` remoto), iframes/embeds remotos, y que embebe el dataset final (100/50-50, idéntico por id a `src/statements.json`, sin `</script>`). Exit 0/1 con reporte. No ejecuta el build.

Opciones: `--html <file>`, `--data <file>`.

### `tests/data.test.mjs`

Ocho tests sobre `src/statements.json`: existencia/array/100, 50-50, distribución por tema exacta, esquema, IDs/statements únicos, fuentes HTTPS sin `</script>`, longitudes y temas del reparto. Hasta que existan los 100, falla de forma esperada con un mensaje claro (`No existe ... Ejecuta node scripts/merge-data.mjs ...`).

### `tests/e2e.spec.mjs`

Playwright con Chrome instalado (`C:\Program Files\Google\Chrome\Application\chrome.exe`) o `channel: 'chrome'`; se puede sobrevivir con `CHROME_PATH`. Casos:

1. **1J 8/8** → `8/8` y `Sherlock móvil`.
2. **2J con nombres** → pantalla de paso, 4 respuestas por jugador, `4/4` en cada tarjeta, dos tarjetas y 8 afirmaciones distintas entre jugadores.
3. **Timeout** → `Se acabó el tiempo`, se bloquea y cuenta como fallo; acertando los otros 7 da `7/8`.
4. **Revancha** → otras 8 (el conjunto no es el mismo) y marcador a cero (la rematch acaba en `8/8`, no `16/16`).
5. **Viewports** → móvil 390x844 con partida 1J completa y sin scroll horizontal; escritorio 1280x800 con home/primera pregunta sin scroll y botones de 48 px.
6. **Diseño/motion/capturas** (nuevo):
   - Capturas en `reports/screenshots/` para 390x844 y 1280x800 en **setup, question, result (feedback), pass (2J) y final** (además de question/final de 2J). En cada una: sin scroll horizontal, contraste (tokens CSS + texto renderizado), touch targets (acciones primarias ≥48 px de alto; todos los botones ≥44 px) y **cero recursos externos** http(s) cargados.
   - **prefers-reduced-motion**: `emulateMedia({ reducedMotion: 'reduce' })` y verifica que no queden animaciones/transiciones >10 ms en `h1`, botones, afirmación y barra; el feedback sigue siendo texto+icono y la partida es jugable.
   - **Temporizador**: mide desde que aparece la afirmación hasta `Se acabó el tiempo` y exige ~10 s (9–13 s) con animaciones activas; comprueba que `Siguiente` no está cubierto tras el timeout y tras responder, y que se puede avanzar sin sleeps arbitrarios.
   - **Estados por atributo/clase**: usa `data-state`/`data-screen`/`data-page`/`data-view` (o `.is-*`/`.state-*`/`.screen-*`) cuando el implementador los expone; fallback a textos/`[data-statement-id]`. No espera por finalización de animaciones.
   - **Feedback**: texto (`¡Correcto!`/`Incorrecto`/`Se acabó el tiempo`) + icono (SVG/`role="img"`/`data-icon`/clase de icono), no solo color.

El spec no usa sleeps arbitrarios: esperas de Playwright (`toBeVisible`, `expect.poll`) y, solo en el test de timeout, la espera del evento (timeout máximo 15 s). Para responder, lee `data-statement-id`/`data-answer` del DOM y cruza con `STATEMENTS` (fallback a `src/statements.json`); no hay afirmaciones hardcodeadas. Si falta `index.html`, `src/statements.json` o este último no tiene 100 registros, el archivo se marca como skip con el motivo. Requiere la devDependency `@playwright/test` (la instalará el coordinador). No hace falta `playwright install` si se usa el Chrome instalado.

---

## 3. Comandos para el coordinador

```bash
cd /c/Users/NICKE/Downloads/que-cuela-o-no-cuela

# 1) Validar cada bloque (debe imprimir OK <tema>: N records (...))
node scripts/check-block.mjs src/data/programacion.json
node scripts/check-block.mjs src/data/ia.json
node scripts/check-block.mjs src/data/diseno.json
node scripts/check-block.mjs src/data/actualidad.json
node scripts/check-block.mjs src/data/economia.json

# 2) Fusionar y validar el set completo (escribe src/statements.json solo si todo pasa)
node scripts/merge-data.mjs
#    esperado: OK: 100 statements (50 true / 50 false) + tabla por temas
#    si falla: no escribe y exit 1 con el detalle

# 3) Tests de datos (ahí sí debe ir verde)
node --test tests/data.test.mjs

# 4) Build y verificación de archivo único
node build.mjs
node scripts/check-build.mjs
#    esperado: RESUMEN: OK — index.html es autónomo y contiene el dataset final

# 5) Suite completa (data + game + build)
npm test

# 6) E2E (el coordinador instala la devDependency; no la instalo yo)
npm install -D @playwright/test
npx playwright test tests/e2e.spec.mjs
#    si el Chrome no se encuentra: CHROME_PATH="C:\Program Files\Google\Chrome\Application\chrome.exe" npx playwright test tests/e2e.spec.mjs
```

Notas:

- `node scripts/check-build.mjs` **no** ejecuta el build: úsalo después de `node build.mjs`.
- `merge-data.mjs` rechaza `.json` extra en `src/data` (por ejemplo, un backup). Si hay uno, muévelo fuera o usa `--data-dir` con una copia limpia.
- `check-build.mjs` busca `const STATEMENTS = [...]` en `index.html` (contrato del build). Si el implementador renombra la variable, hay que actualizar el extractor (o el template) en ambos.
- El E2E asume `data-statement-id` y `data-answer` en la afirmación actual y los textos de botones del plan (`1 persona`, `Empezar`, `VERDAD`, `MENTIRA`, `Siguiente`/`Ver resultado`/`Pásale el móvil`, `Ya está`, `Revancha`). Si el DOM final usa otras etiquetas, se ajustan selectores, no la lógica de respuesta.
- El bloque de diseño/motion del E2E escribe capturas en `reports/screenshots/` (no modifica la app) y requiere build + 100 datos; si faltan, el archivo se skip con el motivo. Usa `data-state`/`data-screen`/`data-page`/`data-view` o clases `.is-*`/`*.state*`/`*.screen*` cuando existan, con fallback a textos/`[data-statement-id]`; no espera por animaciones ni usa sleeps arbitrarios.

---

## 4. Validación del andamiaje con fixtures sintéticos

Ejecutado fuera del proyecto (scratch de Hermes), sin tocar `src/` ni crear `src/statements.json`:

```bash
node C:/Users/NICKE/AppData/Local/hermes/cache/scratch/run-fixtures.mjs
# RESUMEN FIXTURES: 29/29 PASS
```

Cobertura real de las ejecuciones:

- **check-block acepta:** bloque válido de 30 (15/15), incluido un `year: 1843`; y `--allow-partial` con 10/30 (5/5) sin validar recuentos.
- **check-block rechaza:** ID duplicado, tema no permitido, recuentos 14/16, statement corto (4), URL `http://`, `</script>` en el texto, `answer` como string `"true"`, `year: 0`, JSON inválido, JSON que no es array y bloque vacío. Todos exit 1 con el problema específico.
- **merge-data acepta:** set de 100 sintético con el reparto exacto; escribe y reporta `OK: 100 statements (50 true / 50 false)`.
- **merge-data es idempotente:** segunda ejecución dice `Sin cambios`, no reescribe (mismo `mtime`) y exit 0.
- **merge-data rechaza sin escribir:** ID duplicado (preserva un sentinel preexistente), total 99, conteo por tema incorrecto con total 100, URL http, bloque faltante y archivo `.json` extra. En todos, exit 1 y el archivo de salida intacto.
- **check-build acepta:** `index.html` autónomo con dataset 100/50-50 idéntico a `src/statements.json`, incluidas fuentes `<a href="https://...">` y un favicon local (no son recursos externos bloqueados).
- **check-build rechaza:** `<script src>`, `<link rel="stylesheet" href>`, `<img src="https://...">`, `url(https://...)` en CSS, dataset desactualizado (1 registro modificado) y dataset ausente. Exit 1 con el problema correspondiente.

Hallazgo importante: el primer rechazo real de `check-block` sobre `src/data/programacion.json` fue `year: 1843` por un rango impuesto (1900–2100). Fue un bug del validador, no del dato; se corrigió a 1–2200 y los cinco bloques reales pasan. Esto confirma la utilidad de validar contra datos reales antes del merge.

---

## 5. Checklist manual QA (app final)

Marcar cada casilla solo con evidencia (captura, log, comando). Los ítems que no apliquen (p. ej., vibración en escritorio) se anotan como “N/A” con el motivo.

### 5.1 Build y archivo único

- [ ] `node build.mjs` imprime el tamaño y `node scripts/check-build.mjs` termina en `RESUMEN: OK` (exit 0).
- [ ] `index.html` no contiene `<script src=`, `<link rel="stylesheet" href=`, `<img src=http>` ni `url(http` en CSS; no siền iframes/embeds remotos.
- [ ] El dataset embebido es el final: 100 registros, 50/50, idéntico a `src/statements.json`; no quedan los 8 de ejemplo.
- [ ] `index.html` funciona abriéndolo desde `file://` y tras desplegarlo; no pide archivos locales ni CDN.
- [ ] `npm test` (data + game + build) en verde; `node --test tests/data.test.mjs` en verde.
- [ ] `node scripts/merge-data.mjs` es idempotente: dos ejecuciones seguidas no reescriben (o dan “Sin cambios”) y no alteran `src/statements.json`.

### 5.2 Móvil 390x844 y escritorio 1280x800

- [ ] Sin scroll horizontal en inicio, pregunta, paso de móvil y resultado (`scrollWidth <= innerWidth + 1`).
- [ ] Botones y áreas táctiles ≥ 48 px; VERDAD/MENTIRA/Siguiente/Revancha fáciles de pulsar con el dedo.
- [ ] La afirmación no se recorta ni se solapa; explicación y fuente se leen sin zoom; el texto no sale de la tarjeta.
- [ ] La barra de 10 s se ve y cambia de estado en los últimos 3 s (no solo por color; hay texto/icono o cambio de etiqueta).
- [ ] `100dvh` y safe-area: el contenido y los botones no quedan ocultos detrás de la barra de gestos/notch en iPhone.
- [ ] Orientación vertical y horizontal; en escritorio el juego máximo ~560 px y el resultado hasta ~720 px con dos tarjetas en una fila.
- [ ] Zoom 200 % y texto ampliado sin recorte ni solapamiento.
- [ ] Foco visible con Tab/Shift+Tab; el foco no se pierde al cambiar de pantalla; orden lógico (inicio → modalidad → nombres → empezar → pregunta → responder → siguiente → resultado).
- [ ] Si existe modo Noche, contrastar; si no hay toggle, anotar que solo hay paleta Día (la del plan).

### 5.3 1 jugador (8 preguntas)

- [ ] Inicio: título `¿Cuela o no cuela?`, subtítulo, `¿Cuántos jugamos?`, botones `1 persona` y `2 personas`, interruptor de sonido accesible.
- [ ] `1 persona` → `Empezar` → 8 preguntas; el set tiene 4 verdades y 4 mentiras (verificable en la revisión final).
- [ ] Responder: botones bloqueados tras responder; feedback verde/rojo + icono/texto (`¡Correcto!` / `Incorrecto` / `Se acabó el tiempo`), respuesta correcta, explicación y fuente enlace; aparece `Siguiente` (o `Ver resultado` en la última).
- [ ] Marcador 0–8 correcto; no se suma dos veces por un clic extra ni por re-render.
- [ ] Resultado: `X/8`, título según tramos — 0–1 `Novato en mentiras`, 2–3 `Sospechoso habitual`, 4 `Vigilante`, 5–6 `Cazador de verdad`, 7–8 `Sherlock móvil`. Probar al menos dos tramos (p. ej., 8/8 → Sherlock; 0/8 o 1/8 → Novato).
- [ ] `Ver sus respuestas`: primero falladas, luego acertadas; cada una con elección, correcta, explicación y fuente.
- [ ] Revancha: otras 8 (conjunto distinto), marcador a cero, misma modalidad; acertar la rematch no da 16/16.
- [ ] `Cambiar jugadores` vuelve al inicio sin datos/respuestas de la partida anterior.
- [ ] Fuentes: enlaces `https` correctos y pertinentes; se abren sin salir de la app si el navegador lo permite; no son recursos cargados por la página.

### 5.4 2 jugadores (4 + 4)

- [ ] `2 personas` → dos campos prefilled `Jugador 1`/`Jugador 2`; se pueden poner nombres (p. ej., Ana/Luis) y quedan en el resultado.
- [ ] Jugador 1 responde 4 (2 verdades + 2 mentiras) y aparece `Pásale el móvil a [nombre]` con `Cuando lo tenga, pulsa para empezar su ronda.` y botón `Ya está`.
- [ ] La pantalla de paso **no** muestra marcador ni respuestas/respuestas correctas del otro jugador.
- [ ] Jugador 2 responde 4 (2/2) y se muestra el resultado final.
- [ ] Resultado: dos tarjetas, cada una `X/4` y su título; si ambos aciertan todo, `4/4` en cada una y nombres correctos.
- [ ] Reparto justo y sin solapamiento: 8 afirmaciones distintas, 2/2 por jugador (revisar la lista final).
- [ ] Revancha 2J: misma modalidad/nombres, otras 8, marcadores a cero (0/4 cada uno, no acumulado).
- [ ] `Cambiar jugadores` vuelve al inicio.
- [ ] El paso de móvil funciona con el móvil cambiándose de mano; no hay atajo que revele la ronda del otro.

### 5.5 Timeout (10 s)

- [ ] Agotar el tiempo en una afirmación: se muestra `Se acabó el tiempo`, se bloquean los botones y se revela la respuesta correcta, explicación y fuente.
- [ ] El timeout cuenta como fallo (0 puntos); con los otros 7 acertados el final es `7/8`, no `8/8`.
- [ ] El temporizador usa reloj de pestaña: cambiar de pestaña y volver tras 10 s resuelve como tiempo agotado (no se queda colgado ni da puntos).
- [ ] Un clic tardío tras el timeout no cambia el resultado ni suma puntos.
- [ ] No se quedan timeouts pendientes entre rondas/revanchas (un timeout tardío de una ronda no afecta a la siguiente).
- [ ] Probar timeout al inicio y al final de una ronda; la barra y el feedback no se cruzan.

### 5.6 Sonido y silencio

- [ ] Sonido activado por defecto; el audio se inicia/reanuda en el primer gesto (Empezar o responder); no suena antes de interacción (política autoplay).
- [ ] Acierto y fallo/timeout son audibly distintos; no dependen solo del color (hay icono/texto igualmente).
- [ ] Botón de silencio en la esquina superior derecha, accesible por teclado, con estado claro (`Sonido: activado/desactivado`); al silenciar, no suena (al menos en las acciones siguientes).
- [ ] Si `AudioContext` falla o el navegador no soporta audio, la partida sigue sin error y sin sonido.
- [ ] En móvil real (iOS/Android) el sonido funciona tras el toque de inicio; respeta el volumen del sistema.
- [ ] Sin archivos de audio externos (Web Audio sintético); el single-file no se rompe.

### 5.7 Vibración (si aplica)

- [ ] Si `navigator.vibrate` existe: patrón en acierto/fallo/timeout (p. ej., corta/larga), sin errores de consola.
- [ ] Si no existe o la plataforma la bloquea, se ignora silenciosamente y la partida continúa.
- [ ] La vibración no sustituye la señal visual/sonora ni depende solo del color.
- [ ] Si hay ajuste de vibración, respetarlo; en escritorio/N/A anotarlo.

### 5.8 Accesibilidad

- [ ] Juego completo solo con teclado: Tab/Shift+Tab, Enter/Space activan botones; no se pierde el foco al cambiar de pantalla.
- [ ] Foco visible y suficientemente contrasteado; el foco va a un elemento lógico al llegar a una pantalla.
- [ ] Campos de nombre con label real asociado (no solo placeholder); interruptor de sonido con nombre y estado accesibles.
- [ ] `aria-live` (polite) para feedback/resultado: el lector de pantalla anuncia resultado, respuesta correcta y puntuación sin recargar la página.
- [ ] Botones con texto real (`VERDAD`/`MENTIRA`); el feedback no depende solo del color (icono/texto).
- [ ] Contraste AA para texto y botones en paleta Día (y Noche si existe): comprobar texto sobre `--accent`, estados verde/rojo y texto secundario.
- [ ] Áreas de toque ≥ 48 px y espaciado; nada esencial solo con gestos complejos.
- [ ] `prefers-reduced-motion`: reduce animaciones/flashes; la barra de tiempo sigue siendo usable (no depende solo de la animación).
- [ ] Zoom 200 % y modo alto contraste/forced-colors (si el navegador lo permite) sin perder información.
- [ ] Textos en español con tildes/ñ correctos; sin abreviaturas opacas para lectores de pantalla.

### 5.9 Fuentes, single-file y despliegue

- [ ] Cada afirmación muestra fuente visible con enlace `https`; el enlace es correcto y abre la fuente (no un error 404).
- [ ] Las fuentes son enlaces que abre el usuario, no recursos que la app carga; no hay imágenes/fontes/CDN externos.
- [ ] `index.html` es autónomo: sin `<script src>`, sin hoja de estilos externa, sin imágenes remotas, sin `url(http` en CSS.
- [ ] Tipografía sistema legible; tamaños adecuados en móvil; sin cortes de texto ni desbordes.
- [ ] Despliegue estático (GitHub Pages/Netlify/Cloudflare): URL responde 200, HTTPS, sin dependencias de servidor.
- [ ] Probar en móvil real y escritorio: inicio, 1J completa, 2J con paso, timeout, revancha, silencio y enlaces de fuente.
- [ ] Consola limpia (sin errores bloqueantes) en Chrome/Edge/Safari/Firefox si aplica; sin warnings de AudioContext/vibración que rompan la partida.
- [ ] URL final anotada en `README.md`; version final con 100/100 y sin datos de ejemplo.

### 5.10 Contenido (muestra)

- [ ] Revisar 20 afirmaciones aleatorias, incluidas varias mentiras: enunciado comprensible, explicación que corrige, fuente que respalda y enlace funcional.
- [ ] No hay copias textuales largas ni datos inventados; “actualidad” son hechos estables, no noticias caducadas.
- [ ] IDs y statements únicos; sin duplicados; 50/50 y distribución por tema (30/25/15/15/15; 15/13/7/8/7 true).
- [ ] Las mentiras son creíbles pero inequívocas; las verdades no son triviales/controvertidas ni opiniones.

### 5.11 Motion / diseño (motion)

Capturas y revisión visual:
- [ ] Capturas en `reports/screenshots/` para 390x844 y 1280x800 en **setup, question, result (feedback), pass (2J) y final** (además de question/final de 2J); revisarlas a 100 % (no solo zoom): sin recortes, solapes, texto cortado ni botones fuera de caja.
- [ ] En cada estado: sin scroll horizontal (`scrollWidth <= innerWidth + 1`), touch targets (acciones primarias ≥48 px de alto; todos los botones ≥44 px), contraste AA (tokens CSS y texto renderizado) y cero recursos externos http(s) cargados (en `file:` no debe pedir CDN/imágenes/fuentes).
- [ ] El feedback usa texto + icono (SVG/`role="img"`/`data-icon`/clase de icono), no solo color verde/rojo: comprobar en acierto, fallo y timeout.

Motion:
- [ ] Duraciones: transiciones/animaciones cortas y coherentes (referencia 150–300 ms; nada >500 ms que retrase contenido ni el botón primario). La barra de 10 s puede animarse, pero el tiempo real debe seguir siendo 10 s y no depender de la duración CSS.
- [ ] Stagger: si hay retraso escalonado (tarjetas de resultado, feedback, lista de respuestas), ≤50 ms por elemento y total <400 ms; nunca que el stagger impida tocar `Siguiente` o leer la explicación.
- [ ] **Reduced motion**: con `prefers-reduced-motion: reduce`, animaciones/transiciones se minimizan o desaparecen (≤10 ms o `none`); feedback/resultado claros con texto+icono; temporizador preciso; sin parallax/movimiento innecesario.
- [ ] **Transiciones no bloquean**: tras responder y tras el timeout, `Siguiente`/`Ver resultado` son clicables mientras la transición corre (no cubierto por overlay ni `pointer-events: none`); el cambio de pantalla no atrapa el foco ni el puntero.
- [ ] **Temporizador con animación**: medir desde que aparece la afirmación hasta `Se acabó el tiempo`; ~10 s (tolerancia 9–13 s) con animaciones activas; la barra no debe atrasar/adelantar el reloj real.
- [ ] **Scroll**: sin scroll-jacking ni scroll horizontal; sticky/fijos que no tapen botones o textos; al cambiar de estado el scroll no salta bruscamente y el foco se mueve al contenido relevante; el paso de móvil no deja scroll del otro jugador.
- [ ] **Layout shift**: CLS bajo; fuentes sistema (sin webfonts que cambien métricas), tarjetas/resultado que no reordenan contenido al cargar y feedback que no desplaza el botón primario de forma que dificulte pulsarlo. Comparar capturas antes/después del feedback.
- [ ] Estados por `data-state`/`data-attribute` si el implementador los expone; no usar la finalización de una animación como prueba de estado; evitar sleeps largos (usar `expect`/`expect.poll`).

---

## 6. Criterio de aceptación final

- [ ] `src/statements.json`: 100 registros, 50/50, distribución exacta, esquema/URLs/unicidad OK.
- [ ] `node build.mjs` + `node scripts/check-build.mjs`: exit 0, archivo único y dataset final.
- [ ] `npm test`: data + game + build en verde.
- [ ] E2E verde: 1J 8/8 → Sherlock; 2J paso + 4/4 cada uno + dos tarjetas; timeout → fallo (7/8); revancha → nuevas 8 y marcador a cero; móvil 390x844 y escritorio 1280x800. Incluye capturas en `reports/screenshots/` (setup/question/result/pass/final en ambos viewports), sin overflow/contraste/touch targets/recursos externos, `prefers-reduced-motion` sin animaciones >10 ms, temporizador ~10 s con animaciones y transiciones que no bloquean, y feedback texto+icono.
- [ ] Checklist manual completo (o N/A justificado) en móvil real y escritorio.
- [ ] URL pública 200 y prueba en dispositivo real; `README.md` con URL y instrucciones.

---

## 7. Bloqueadores / notas para la integración

- **No se ejecutó el merge real ni se tocó `src/statements.json`:** sigue con los 8 registros de ejemplo. Los cinco bloques están válidos y suman 100/50-50, pero el merge/rebuild corresponden al coordinador/implementador.
- **Playwright no está instalado** y no se instaló nada (prohibido en este scope). El E2E no se ejecutó; el spec está listo (incluye capturas en `reports/screenshots/` y chequeos de motion/reducidos/timer/transiciones) y con guarda de skip si faltan `index.html`/`src/statements.json` o este no tiene 100 registros. Fue sintaxis-checkeado con `node --check`, no ejecutado.
- **`check-build` espera `const STATEMENTS = [...]`** en `index.html`. Es el contrato del build; si cambia el nombre, actualizar el extractor.
- **`merge-data` rechaza archivos `.json` extra** en `src/data`. Es intencionado para evitar backups/duplicados; si el equipo deja uno, moverlo fuera.
- **El proyecto se modifica en paralelo.** Los estados de la sección 1 son un fotograma; revalidar con los comandos de la sección 3 tras el merge/rebuild y antes del despliegue.
- Este andamiaje no instala dependencias, no commitea y no despliega.