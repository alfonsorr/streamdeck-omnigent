// Texts for the property inspectors (settings.html and slot.html). sdpi-components picks the language from the
// browser (the Stream Deck app language) and falls back to "en". Load this right after sdpi-components, before the
// body is parsed. Keys cannot contain dots. Attributes reference them as __MSG_key__.
SDPIComponents.i18n.locales = {
	en: {
		server: "Server", kind_databricks: "Databricks", kind_omnigent: "Omnigent with accounts or SSO (omni login)", kind_proxy: "Omnigent local or behind a proxy (no token)",
		profile: "Databricks profile", profile_placeholder: "Pick a profile", profile_loading: "Reading profiles…",
		workspace_placeholder: "https://… (optional if you pick a profile)", session: "Session", sign_in: "Sign in", sign_out: "Sign out",
		cli_path: "CLI path (optional)", cli_placeholder: "if databricks is not in /opt/homebrew/bin", server_url: "Server URL", email: "Email",
		email_placeholder: "optional: sent as X-Forwarded-Email", approvals: "Approvals", mode_safe: "Safe: tap = open, hold = approve, double tap = decline",
		mode_fast: "Fast: tap = approve, hold = decline", recent: "Recent (min)", project: "Project", project_loading: "Reading projects…", project_placeholder: "All projects", slot_project_placeholder: "Same as the panel",
	},
	es: {
		server: "Servidor", kind_databricks: "Databricks", kind_omnigent: "Omnigent con cuentas o SSO (omni login)", kind_proxy: "Omnigent local o tras proxy (sin token)",
		profile: "Perfil Databricks", profile_placeholder: "Elige un perfil", profile_loading: "Leyendo perfiles…",
		workspace_placeholder: "https://… (opcional si eliges perfil)", session: "Sesión", sign_in: "Iniciar sesión", sign_out: "Cerrar sesión",
		cli_path: "Ruta CLI (opcional)", cli_placeholder: "si databricks no está en /opt/homebrew/bin", server_url: "URL del servidor", email: "Email",
		email_placeholder: "opcional: se envía como X-Forwarded-Email", approvals: "Aprobaciones", mode_safe: "Seguro: tocar = abrir, mantener = aprobar, doble toque = denegar",
		mode_fast: "Rápido: tocar = aprobar, mantener = denegar", recent: "Recientes (min)", project: "Proyecto", project_loading: "Leyendo proyectos…", project_placeholder: "Todos los proyectos", slot_project_placeholder: "Igual que el panel",
	},
};
