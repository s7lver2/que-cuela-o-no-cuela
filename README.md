# ¿Cuela o no cuela?

Juego web de una sola página para móvil y escritorio: se sortean 8 afirmaciones (4 verdades y 4 mentiras), tienes 10 segundos por cada una y acabas con marcador, título según el rendimiento y una revisión de las respuestas falladas.

## Cómo se juega

- **1 persona:** responde las 8 afirmaciones; marcador de 0 a 8.
- **2 personas:** cada uno responde 4 afirmaciones (2 verdades y 2 mentiras), con marcador aparte de 0 a 4. Se pasa el móvil entre rondas.
- Al agotar los 10 segundos se cuenta como **fallo** y se muestra la respuesta correcta, la explicación y la fuente.
- Se puede responder una sola vez por afirmación; los clics posteriores se ignoran.
- Al terminar aparece la tarjeta(s) con el marcador y el título:
  - 0–20 %: **Novato en mentiras**
  - 21–40 %: **Sospechoso habitual**
  - 41–60 %: **Vigilante**
  - 61–80 %: **Cazador de verdad**
  - 81–100 %: **Sherlock móvil**
- **Revancha:** otra ronda de 8 afirmaciones con el mismo modo y los mismos nombres, marcador a cero.
- **Cambiar jugadores:** vuelve a la pantalla de inicio.

Hay sonido Web Audio sin archivos (notas ascendentes al acertar, zumbido al fallar o agotar el tiempo), vibración cuando el navegador la soporta y un interruptor de silencio. El sonido se crea/reanuda en el primer gesto del usuario; si el navegador no lo permite, la partida continúa sin audio.

## Estructura

```
index.html                 generado: entrega única, sin dependencias
build.mjs                  build Node estándar (sin dependencias)
package.json
src/
  template.html            marca plantilla
  styles.css               estilos (paleta A "Día" y [data-theme="night"])
  game.js                  lógica pura (UMD: window.GameLogic)
  app.js                    DOM, estados, temporizador, audio y vibración
  statements.json          dataset (temporal: 8 registros; final: 100)
tests/
  game.test.mjs            tests unitarios de lógica (node:test)
  build.test.mjs           comprueba el build y que index.html es autónomo
```

## Desarrollo

Requisitos: Node.js 22 o superior. No se instalan dependencias.

```bash
npm run build     # genera index.html e imprime "Built index.html (XX KB)"
npm test          # node --test tests/
node build.mjs    # equivalente a npm run build
```

`index.html` se genera concatenando `src/template.html`, `src/styles.css`, `src/game.js`, `src/app.js` y el dataset en línea. No tiene recursos externos: ni `<script src>`, ni hojas de estilo enlazadas, ni imágenes. Las URLs de las fuentes son enlaces que abre el usuario al ver una explicación.

## Dataset temporal

`src/statements.json` contiene actualmente 8 registros temporales (4 verdades y 4 mentiras) para probar los flujos. **No es el set definitivo y no está pensado para publicarse.**

Para sustituirlo por los 100 definitivos:

1. Reemplaza `src/statements.json` por el array de 100 objetos con el esquema:
   ```json
   {
     "id": "prog-001",
     "topic": "programacion",
     "statement": "Afirmación concreta y comprobable.",
     "answer": true,
     "explanation": "Explicación que aclara el dato y corrige la confusión.",
     "source": {
       "title": "Título de la fuente",
       "url": "https://...",
       "publisher": "Organización o medio",
       "year": 2024
     }
   }
   ```
2. Asegúrate de que hay al menos 4 verdades y 4 mentiras (el juego necesita 8 por partida) y de que los `id` son únicos.
3. Ejecuta `npm run build` y `npm test`.

El build valida que el JSON sea un array no vacío, que cada registro tenga `id`, `statement`, `answer` booleano, `explanation` y un `source.url` HTTPS, y que no haya IDs duplicados. No impone 100 registros ni una distribución temática: la validación de contenido y recuentos corresponde al dataset final y a su test.

Nota: los tests de integración/QA del equipo esperan el set de 100; con el dataset temporal de 8, la verificación del app usa `node --test tests/game.test.mjs tests/build.test.mjs` (y el flujo CDP). `npm test` puede incluir esos tests de QA y fallar hasta que el coordinador reemplace el dataset por los 100 definitivos.

## Diseño y motion

La app se siente como un juego de mesa/teatro gráfico, no como una landing page SaaS: fondo crema con grano inline, tinta negra, naranja señal y formas grandes que derivan; tarjetas y botones con bordes de 2px tinta, sombra dura offset sin blur y radios 0–2px (solo el interruptor de sonido es pill). No hay gradientes decorativos, glassmorphism/blur, emoji, sombras difusas ni centrado universal; el layout es alineado a la izquierda, con rejilla 8 pt.

Tipografía: display pesado y condensado (Arial Black/Impact/system-ui 900, tracking estrecho) para títulos y números; cuerpo system-ui; etiquetas mono mayúsculas espaciadas. La tarjeta de afirmación lleva el rótulo “VERDAD O MENTIRA” y el número “01 / 08”; los botones VERDAD/MENTIRA son losas contrastantes (tinta/crema y naranja/tinta) con press físico.

Motion usa tokens `--dur-fast/base/mid/slow` y `--ease-out/overshoot/in-out`, con un lenguaje único de 240–600 ms, solo transform/opacity, entradas ease-out 400–500 ms con stagger 30–60 ms y overshoot sutil en aciertos. La barra de tiempo es la única transición lineal (scaleX, no width). Incluye: línea/máscara de entrada de pantalla; pregunta que entra de 16 px + opacity; timer con 10 segmentos y pulso en los últimos 3 s; al responder, press de 96 ms, impacto scale 1.015, barrido de color, SVG check/cross que se dibuja y explicación en stagger; en 2J la tarjeta sale a la derecha (220 ms) y la siguiente entra desde la izquierda. El final cuenta el score (520 ms), usa el título como sello con overshoot, escalona las tarjetas, abre suave el detalle y, si es perfecto (8/8 o 4/4+4/4), proyecta 26 piezas de papel (cuadrados/círculos tinta/naranja/crema) durante ~1.2 s. El fondo tiene formas que derivan 20–40 s, grano inline y parallax leve con puntero solo en escritorio; todo se desactiva bajo `prefers-reduced-motion` (sin confeti, sin drift, sin parallax, estados estáticos). El temporizador lógico sigue siendo `Date.now` con deadline; no se anima width/top/left y no hay layout shift.

Se verificó con `node build.mjs`, `node --test tests/game.test.mjs tests/build.test.mjs`, un flujo CDP de 1J/2J/timeout/revancha/móvil/escritorio y audit de contraste/overflow/radios/sombras/animaciones/tema noche; capturas a 390x844 y 1280x800 (inicio, pregunta, resultado y reduce-motion). Los audits exigen contraste ≥4.5 (el score es texto grande, ≥3), sin scroll horizontal, radios 0–2px, sombras duras sin blur y sin gradientes/backdrop-filter/blur/emoji.

## Despliegue

Es un sitio estático: súbelo tal cual a GitHub Pages, Netlify, Cloudflare Pages o cualquier hosting de archivos estáticos. Solo hace falta `index.html`; el resto son fuentes de desarrollo y tests. No hay backend ni datos guardados.

## Limitaciones y decisiones

- El dataset temporal tiene solo 8 registros; una revancha con ese set repite las mismas 8. Con los 100 definitivos la revancha busca un conjunto distinto cuando sea posible.
- Los navegadores exigen un gesto del usuario para el audio; si se bloquea, la partida sigue funcionando en silencio.
- `navigator.vibrate` no está disponible en todos los navegadores; se ignora con `try/catch`.
- La pestaña oculta mantiene el mismo plazo de reloj de pared; al volver, si ya expiró, se resuelve como tiempo agotado (decisión de producto, no un bug).
- La paleta "Noche" está disponible con `<html data-theme="night">`; la app arranca en "Día".