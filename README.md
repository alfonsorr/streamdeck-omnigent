# Omnigent for Stream Deck

Stream Deck plugin (SDK 3, Node 24, Stream Deck ≥ 7.1) to keep an eye on your [Omnigent](https://omnigent.ai) sessions, including servers deployed on Databricks.

## Actions

- **Omnigent** (hub): global indicator. Amber with a number = sessions waiting for your OK; red = failures; green = working; grey = idle.
  Tap: opens the sessions panel. Hold: opens the Omnigent app.
- **Session**: a slot that shows one active session (those that need attention come first). Slots on the same deck and project share that project's sessions by key position. Its settings have a *Project* option: *Same as the panel* (default), *All projects*, or one project. If the session belongs to a project, the project's icon (emoji) is drawn large and faint in the background, so the text stays readable.
- **Back**: returns to the previous profile. It is hidden from the actions list; it only exists inside the bundled panel profiles.

Bundled profiles (sessions panel): Standard 5×3, Mini 3×2 and XL 8×4 (`scripts/build-profiles.mjs`).
On other models, place «Session» actions on any page yourself (set each one's *Project* if you want).

### When the Databricks session expires

You do not need the settings panel open. If the session is missing or expired (for example days later), the «Omnigent» key turns amber with *Sign-in required / Tap to sign in*. Tap it: the browser opens for the OAuth login, exactly like the **Sign in** button in the settings, and the key shows *Waiting for the browser…* until you finish. When it succeeds the key goes back to normal by itself. In a sessions panel, the first Session slot shows and handles the same prompt. Other server types only show the error (run `omni login`). Holding the key still opens the app.

### Approvals («Approvals» setting)

| Mode | Tap | Hold | Double tap |
|---|---|---|---|
| Safe (default) | opens the session in the app | **approves** | **declines** |
| Fast | **approves** | **declines** | – |

Approve/decline calls `POST /v1/sessions/{id}/elicitations/{id}/resolve`, taken from the Omnigent source. It has not been verified against a real pending approval yet.

## Configuration

Put the «Omnigent» action on a key and pick the **Server** in its settings:

| Type | Fields | How it authenticates |
|---|---|---|
| **Databricks** | *Databricks profile* (listed from `~/.databrickscfg`, no default) and/or *Workspace URL* | **Sign in** button in the settings: OAuth (PKCE) login in the browser, no CLI needed. The session is stored in the macOS Keychain (elsewhere, a 0600 file in `~/.config/streamdeck-omnigent`) and refreshed automatically. Without its own session, and if a profile is set, it falls back to the token from `databricks auth token --profile <profile>`. API at `<workspace>/api/2.0/omnigent` |
| **Omnigent with accounts or SSO** | *Server URL* | Reuses the session saved by `omni login <url>` in `~/.omnigent/auth_tokens.json` (`Authorization: Bearer`). If it expires, run `omni login` again |
| **Omnigent local or behind a proxy** | *Server URL* and, optionally, *Email* | No token. With *Email* it sends `X-Forwarded-Email` (only useful if the server trusts that header) |

**Project scope (optional, per key):** each «Omnigent» key has its own *Project* setting (not shared between keys). Its counters only count that project's sessions, and tapping it opens the panel showing that project's sessions. When a project is chosen, its icon is drawn faintly in the key's background, like on the session slots. «All projects» is the default. So you can place several «Omnigent» keys, one per project.

Links: `omnigent://<host>/c/<id>` opens the desktop app. If the server cannot be expressed that way (it has a base path, or is plain `http` on a non-local host), the web URL is opened in the browser instead.

## Languages

The plugin follows the Stream Deck app language automatically (nothing to select). English and Spanish are included; any other language falls back to English.

- Manifest names and tooltips: `<lang>.json` in the plugin folder (Stream Deck picks the file itself).
- Texts drawn on the keys and error messages: the `Localization` object of the same file, keyed by the English text (`src/omnigent/i18n.ts`). Placeholders look like `{name}`.
- Settings panel: the table at the top of `ui/settings.html`. The language comes from the panel's browser locale and has not been verified inside a real Stream Deck for languages other than the ones tested in a browser.
- Session titles and approval commands come from the server and are not translated.

To add a language, copy `es.json` to `<lang>.json` (codes: `de`, `fr`, `ja`, `ko`, `zh_CN`, `zh_TW`…), translate it, and add the same language to the table in `ui/settings.html`. `npm test` checks that every text used in the code has its translation.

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
