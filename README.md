# Omnigent para Stream Deck

Plugin (SDK 3, Node 24, Stream Deck ≥ 7.1) para supervisar tus sesiones de Omnigent desplegado en Databricks.

## Acciones

- **Omnigent** (hub): indicador global. Ámbar con número = sesiones que esperan tu OK; rojo = fallos; verde = trabajando; gris = calma.
  Toque corto: abre el panel de sesiones. Mantener: abre la app de Omnigent.
- **Sesión**: hueco que muestra una sesión activa (las que piden atención primero). Se reparte por posición en el deck.
- **Volver**: regresa al perfil anterior.

Perfiles incluidos (panel de sesiones): Standard 5×3, Mini 3×2 y XL 8×4 (`scripts/build-profiles.mjs`).
En otros modelos, coloca tú acciones «Sesión» en cualquier página.

### Aprobaciones (ajuste «Aprobaciones»)

| Modo | Tocar | Mantener | Doble toque |
|---|---|---|---|
| Seguro (por defecto) | abre la sesión en la app | **aprueba** | **deniega** |
| Rápido | **aprueba** | **deniega** | – |

## Configuración

Pon la acción «Omnigent» en una tecla y elige el **Servidor** en sus ajustes:

| Tipo | Qué rellenar | Cómo se identifica |
|---|---|---|
| **Databricks** | *Perfil Databricks* (lista de `~/.databrickscfg`; sin valor por defecto) y/o *Workspace URL* | Botón **Iniciar sesión** en los ajustes: login OAuth (PKCE) en el navegador, sin CLI. La sesión se guarda en el llavero de macOS (en otros sistemas, fichero 0600 en `~/.config/streamdeck-omnigent`) y se renueva sola. Si no hay sesión propia y hay perfil, cae al token de `databricks auth token --profile <perfil>`. API en `<workspace>/api/2.0/omnigent` |
| **Omnigent con cuentas o SSO** | *URL del servidor* | Reutiliza la sesión que guarda `omni login <url>` en `~/.omnigent/auth_tokens.json` (`Authorization: Bearer`). Si caduca, repite `omni login` |
| **Omnigent local o tras proxy** | *URL del servidor* y, opcional, *Email* | Sin token. Con *Email* envía `X-Forwarded-Email` (solo sirve si el servidor confía en esa cabecera) |

Enlaces: `omnigent://<host>/c/<id>` abre la app de escritorio. Si el servidor no se puede expresar así (tiene ruta base, o es `http`
en un host que no es local) se abre la URL web en el navegador.

## Desarrollo

```bash
npm install
npm run link      # una vez: enlaza el plugin con la app de Stream Deck
npm run watch     # recompila y reinicia el plugin al guardar (hot reload)
npm run smoke -- databricks <perfil>   # prueba la API sin Stream Deck (también: omnigent <url> | proxy <url> [email])
npm run preview   # vuelca las teclas a /tmp/omnigent-preview/*.svg
npm run login -- <workspace-url|perfil>   # login OAuth desde terminal (mismo almacén que el botón)
npm test          # tests de OAuth, sesiones y perfiles
npm run validate
```

Logs: `~/Library/Logs/ElgatoStreamDeck/com.alfonsorr.omnigent0.log` y `com.alfonsorr.omnigent.sdPlugin/logs/`.
