/**
 * Tipo de servidor Omnigent:
 * - databricks: servicio de un workspace; se accede con el token OAuth de un perfil del CLI de Databricks.
 * - omnigent: servidor propio con cuentas o SSO; reutiliza la sesión guardada por `omni login <url>`.
 * - proxy: servidor local o detrás de un proxy de identidad (sin token; opcionalmente envía X-Forwarded-Email).
 */
export type ServerKind = "databricks" | "omnigent" | "proxy";

/** Ajustes globales del plugin (se editan en el panel de la tecla «Omnigent»). */
export type GlobalSettings = {
	/** Tipo de servidor. Sin valor se asume "databricks" (compatibilidad con la primera versión). */
	serverKind?: ServerKind;
	/** databricks: perfil de ~/.databrickscfg (da el host y, como respaldo, un token vía CLI). Sin valor por defecto a propósito. */
	profile?: string;
	/** databricks: URL del workspace; tiene prioridad sobre el host del perfil. */
	workspaceUrl?: string;
	/** omnigent y proxy: URL base del servidor, p. ej. http://127.0.0.1:6767 */
	serverUrl?: string;
	/** proxy: identidad que se envía en X-Forwarded-Email (opcional). */
	userEmail?: string;
	/** "safe": tocar=abrir, mantener=aprobar, doble=denegar. "fast": tocar=aprobar, mantener=denegar. */
	approvalMode?: "safe" | "fast";
	/** Minutos que una sesión inactiva sigue apareciendo en el panel. */
	activeMinutes?: number;
	/** Ruta del CLI de Databricks si no está en el PATH habitual. */
	cliPath?: string;
};

export type SessionStatus = "idle" | "launching" | "running" | "waiting" | "failed";

/** Ajustes de cada tecla (no globales): así dos teclas pueden tener proyectos distintos. */
export type ActionSettings = {
	/** Hub: proyecto al que se limita (vacío = todos). Hueco de sesión: vacío = el del panel, "all" = todos, o un id. */
	projectId?: string;
};

export interface SessionSummary {
	id: string;
	title: string;
	status: SessionStatus;
	blockedOn: string | null;
	pendingCount: number;
	pendingRevision: number;
	updatedAt: number;
	/** Proyecto de Omnigent al que pertenece la sesión (si lo hay). */
	projectId: string | null;
}

/** Proyecto de Omnigent (carpeta de la barra lateral); `icon` es su emoji. */
export interface Project {
	id: string;
	name: string;
	icon?: string;
}

export interface PendingApproval {
	/** Sesión que se muestra en el panel. */
	sessionId: string;
	/** Sesión cuyo endpoint resuelve la petición (puede ser una sub-sesión). */
	targetSessionId: string;
	elicitationId: string;
	message: string;
}

/** Nivel visual de una sesión, de más a menos urgente. */
export type Level = "pending" | "failed" | "running" | "waiting" | "idle";

export function levelOf(s: SessionSummary): Level {
	if (s.pendingCount > 0) return "pending";
	if (s.status === "failed") return "failed";
	if (s.status === "running" || s.status === "launching") return "running";
	if (s.status === "waiting") return "waiting";
	return "idle";
}
