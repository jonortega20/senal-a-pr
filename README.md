# De la señal a la PR, en directo

Web pública que se abre desde un QR y enseña cómo avanza un flujo de diseño y desarrollo hecho con Claude Code.

- **Diseño**: repetición acelerada de un trabajo real. Los pasos están en `data/design-steps.json` y aparecen según los segundos que han pasado desde que arrancó.
- **Desarrollo**: en vivo. Los hooks de Claude Code publican lo que hace la sesión con frases seguras (ver `hooks/`).

## Dónde está cada cosa

| Archivo | Qué hace |
| --- | --- |
| `app/page.tsx`, `app/globals.css` | La página, con el aspecto de Linear: cabecera de issue, propiedades y un histórico lineal |
| `public/steps/` | Capturas de los pasos de diseño (`{nombre}.webp`, el nombre de `images` en `data/design-steps.json`). Si falta una, no se pinta |
| `scripts/ensayo.mjs` | Lleva la web por todos los estados sin sesiones de Claude Code |
| `lib/timeline.ts` | Qué se ve en cada momento, los textos de estado y los tiempos por fase |
| `lib/state.ts` | El formato del estado y de los eventos |
| `lib/store.ts` | Upstash Redis, o memoria en local |
| `app/api/` | `GET /api/state`, `POST /api/events`, `POST /api/reset` |
| `hooks/` | El hook de Claude Code y cómo instalarlo |

## En local

```bash
pnpm install
echo "DEMO_EVENT_TOKEN=prueba" > .env.local
pnpm dev
pnpm test
```

Sin las variables de Upstash el estado vive en memoria y se pierde al parar el servidor.

## Ensayar sin sesiones

Con `pnpm dev` arrancado, en otra terminal:

```bash
node scripts/ensayo.mjs todo      # reset, diseño, revisión, desarrollo y fin, con unos segundos entre cada uno
node scripts/ensayo.mjs diseno    # o paso a paso: reset · diseno · revision · desarrollo · fin
```

Contra la web pública, con `DEMO_EVENT_URL` y `DEMO_EVENT_TOKEN` puestos. Acaba siempre con `reset`.

La web no cierra el diseño hasta que acaba el replay (9 min 40 s): lo que llegue antes, `revision` incluida, espera y sale después del último paso.

En local, `?avance=300` adelanta el reloj 300 s para ver el replay de diseño sin esperar. En producción no hace nada.

## Cambiar el estado a mano

Con `DEMO_EVENT_URL` y `DEMO_EVENT_TOKEN` en la terminal:

```bash
# Volver a cero
curl -X POST "$DEMO_EVENT_URL/api/reset" -H "Authorization: Bearer $DEMO_EVENT_TOKEN"

# Pasar a un estado: design_running | waiting_review | dev_running | done
curl -X POST "$DEMO_EVENT_URL/api/events" -H "Authorization: Bearer $DEMO_EVENT_TOKEN" \
  -H 'Content-Type: application/json' -d '{"phase":"dev","kind":"status","status":"done"}'
```

El inicio de cada fase se fija la primera vez. Para repetir el replay de diseño hay que pasar por el reset.
