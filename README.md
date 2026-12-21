# Omnigent for Stream Deck

Stream Deck plugin (SDK 3, Node 24, Stream Deck ≥ 7.1) to keep an eye on your [Omnigent](https://omnigent.ai) sessions, including servers deployed on Databricks.

> The plugin's on-key texts and settings panel are currently in Spanish. Labels are shown below as they appear, with an English gloss.

## Actions

- **Omnigent** (hub): global indicator. Amber with a number = sessions waiting for your OK; red = failures; green = working; grey = idle.
  Tap: opens the sessions panel. Hold: opens the Omnigent app.
- **Sesión** (Session): a slot that shows one active session (those that need attention come first). Sessions are assigned by key position on the deck.
- **Volver** (Back): returns to the previous profile.

Bundled profiles (sessions panel): Standard 5×3, Mini 3×2 and XL 8×4 (`scripts/build-profiles.mjs`).
On other models, place «Sesión» actions on any page yourself.

### Approvals («Aprobaciones» setting)

| Mode | Tap | Hold | Double tap |
|---|---|---|---|
| Safe (default) | opens the session in the app | **approves** | **declines** |
| Fast | **approves** | **declines** | – |

Approve/decline calls `POST /v1/sessions/{id}/elicitations/{id}/resolve`, taken from the Omnigent source. It has not been verified against a real pending approval yet.

## Configuration

Put the «Omnigent» action on a key and pick the **Servidor** (Server) in its settings:

| Type | Fields | How it authenticates |
|---|---|---|
| **Databricks** | *Perfil Databricks* (Databricks profile; listed from `~/.databrickscfg`, no default) and/or *Workspace URL* | **Iniciar sesión** (Sign in) button in the settings: OAuth (PKCE) login in the browser, no CLI needed. The session is stored in the macOS Keychain (elsewhere, a 0600 file in `~/.config/streamdeck-omnigent`) and refreshed automatically. Without its own session, and if a profile is set, it falls back to the token from `databricks auth token --profile <profile>`. API at `<workspace>/api/2.0/omnigent` |
| **Omnigent with accounts or SSO** | *URL del servidor* (Server URL) | Reuses the session saved by `omni login <url>` in `~/.omnigent/auth_tokens.json` (`Authorization: Bearer`). If it expires, run `omni login` again |
| **Omnigent local or behind a proxy** | *URL del servidor* (Server URL) and, optionally, *Email* | No token. With *Email* it sends `X-Forwarded-Email` (only useful if the server trusts that header) |

Links: `omnigent://<host>/c/<id>` opens the desktop app. If the server cannot be expressed that way (it has a base path, or is plain `http` on a non-local host), the web URL is opened in the browser instead.

## Development

```bash
npm install
npm run link      # once: link the plugin with the Stream Deck app
npm run watch     # rebuild and restart the plugin on save (hot reload)
npm run smoke -- databricks <profile>   # exercise the API without a Stream Deck (also: omnigent <url> | proxy <url> [email])
npm run preview   # dump the keys to /tmp/omnigent-preview/*.svg
npm run login -- <workspace-url|profile>   # OAuth login from the terminal (same store as the button)
npm test          # tests for OAuth, sessions and profiles
npm run validate
```

Logs: `~/Library/Logs/ElgatoStreamDeck/com.alfonsorr.omnigent0.log` and `com.alfonsorr.omnigent.sdPlugin/logs/`.
