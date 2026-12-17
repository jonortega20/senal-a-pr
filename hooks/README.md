# Instalar el hook

El mismo script sirve para las dos sesiones. Solo cambia `DEMO_PHASE`: `design` o `dev`.

1. Copia el script a tu carpeta de usuario:

   ```bash
   cp hooks/demo-hook.mjs ~/demo-hook.mjs
   ```

2. Copia el contenido de `settings.local.example.json` en `.claude/settings.local.json` del checkout donde vas a trabajar. Si el archivo ya existe, añade `env` y `hooks` a lo que haya. Pon tu fase, la URL y el token.
3. Comprueba que git no ve el archivo, porque lleva el token: `git check-ignore .claude/settings.local.json` tiene que contestar con la ruta.
4. Abre una sesión nueva de Claude Code en ese checkout. Los hooks se leen al abrirla. Con `/hooks` ves si están.

## El día de la demo

- **El primer prompt de la sesión arranca la fase.** No mandes ninguno de prueba: abre la sesión, mira `/hooks` y espera a tu turno.
- Cada sesión arranca la fase una sola vez. Después de un reset, abre una sesión nueva.
- No abras otra sesión en el mismo checkout durante la demo: su primer prompt volvería a cambiar el estado.
- En diseño, la PR en draft pasa la web a «Esperando revisión de diseño», pero nunca antes de que acabe el replay: el último paso sale a los 9 min 40 s. Si la abres antes, la web la guarda y la enseña justo después de ese paso.
- Los nombres de archivo y la primera línea de cada commit se ven en público.
- Claude Code solo avisa de los comandos que acaban bien: unos tests que fallan no salen en la web.

## Qué se publica

| Lo que hace Claude | Lo que se ve |
| --- | --- |
| Primer prompt | Cambia el estado. El texto del prompt no sale |
| Edit, Write o MultiEdit | «Editando {nombre}», solo si el archivo está dentro del proyecto |
| `vitest`, `pnpm test` | «Ejecutando los tests» |
| `tsc`, `typecheck` | «Comprobando tipos» |
| `oxlint`, `lint` | «Pasando el linter» |
| `git commit` | La primera línea del mensaje |
| `git push` | «Subiendo los cambios a la PR» |
| `gh pr ready` | PR lista y «Terminado» |
| Cualquier otra cosa | Nada |

En diseño solo cuentan el primer prompt y `gh pr create --draft`.

## Probarlo

```bash
echo '{"tool_name":"Bash","tool_input":{"command":"pnpm test"}}' | DEMO_PHASE=dev DEMO_EVENT_URL=http://localhost:3000 DEMO_EVENT_TOKEN=prueba node ~/demo-hook.mjs tool
```

`GET /api/state` tiene que traer «Ejecutando los tests». Si lo repites antes de 10 segundos no sale otra vez: es a propósito.
