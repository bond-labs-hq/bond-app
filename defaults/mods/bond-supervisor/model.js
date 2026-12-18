// bond-supervisor: la lógica pura del supervisor (port del plan
// 2026-12-15-ejecucion-supervisor, núcleo P0-P3, a los mods del org). JavaScript sin
// imports de herdr/gpui, para poder probarla desde Node (tests/mods).
//
// El supervisor es un agente persistente en el HOST (no un ticket/run), gestionado por el
// orquestador: GET/PUT /supervisor/settings, GET /supervisor/session y
// POST /supervisor/session/start (P0); propuestas y ayuda: GET /supervisor/actions y
// POST /supervisor/actions/<id>/approve|reject, con el modo YOLO (yolo en los ajustes)
// como activación explícita que ejecuta las propuestas al momento (P1); la vigilia
// nocturna: el objeto 'vigilia' en los ajustes, GET /supervisor/vigilia (estado y último
// digest), POST /supervisor/vigilia/now (despertar manual) y POST
// /supervisor/vigilia/actions (P2); las destructivas SÍ llegan a la cola como propuestas
// (status 'pending') — se marcan y solo se ejecutan si la persona las aprueba en la cola
// (esa aprobación es la confirmación humana); en vigilia siguen prohibidas (400, regla
// dura del plan). Además, la sección «Factoría» (solo lectura): GET /supervisor/status y
// los informes como artefacto (GET /supervisor/reports y GET /supervisor/reports/<id>).
//
// Los textos son claves de defaults/i18n/<language>/bond-supervisor.json: main.js entra
// su `t` con setTranslator; sin él (tests de Node que no lo fijan) un texto es su clave.
let translate = (key) => key;
/** Use `fn(key, vars)` (herdr's `t`) for this model's texts. */
export function setTranslator(fn) {
  if (typeof fn === "function") translate = fn;
}
const tr = (key, vars) => translate(`bond-supervisor.${key}`, vars);

/** Los agentes que el supervisor puede ser (contrato del orquestador, P0). */
export const SUPERVISOR_AGENTS = ["pi", "claude", "codex", "agy", "copilot"];

/**
 * Las kinds mecánicas (P1): el supervisor las propone y, con YOLO, se ejecutan al proponerse;
 * sin YOLO esperan aprobación en la cola. Las destructivas también llegan a la cola, pero
 * SIEMPRE como propuesta pendiente: nunca se ejecutan solas (ni con YOLO ni en vigilia); su
 * aprobación en la cola es la confirmación humana explícita.
 */
export const SUPERVISOR_ACTION_KINDS = ["nudge", "relaunch", "resume"];

// Las destructivas: el orquestador las acepta SOLO como propuestas 'pending' y cada acción
// trae su flag `destructive: boolean` (él lo deriva del kind: la lista de kinds es la fuente
// única de verdad y la UI NO la duplica aquí para no poder desincronizarse). La UI jamás las
// ofrece fuera de la cola ni las ejecuta sin aprobación. En vigilia el orquestador las
// rechaza con 400 (se señalan en el digest): regla dura del plan intacta.

/** Los estados de una acción del supervisor (GET /supervisor/actions). */
export const ACTION_STATUSES = ["pending", "executed", "failed", "rejected"];

/** Los estados de la sesión del supervisor (GET /supervisor/session). */
export const SESSION_STATES = ["stopped", "starting", "running", "error"];

/** La etiqueta que se marca en toda destructiva (pendiente e histórico): bond-supervisor.destructive.label. */
export function destructiveLabel() {
  return tr("destructive.label");
}

/** La palabra corta de una destructiva (las filas del histórico): bond-supervisor.destructive.short. */
export function destructiveWord() {
  return tr("destructive.short");
}

/** Los ajustes de vigilia por defecto del contrato (todo apagado hasta que la persona elija). */
export function defaultVigilia() {
  return { enabled: false, interval_minutes: VIGILIA_DEFAULT_INTERVAL, max_actions_per_night: VIGILIA_DEFAULT_NIGHT_MAX };
}

/** Los ajustes por defecto del contrato: todo apagado hasta que la persona elija (yolo: P1, vigilia: P2). */
export function defaultSettings() {
  return { enabled: false, agent: null, model: null, yolo: false, vigilia: defaultVigilia() };
}

/** ¿Es un agente válido para el supervisor? (el PUT responde 400 si no lo es). */
export function isValidAgent(agent) {
  return SUPERVISOR_AGENTS.includes(agent);
}

// ---- P2: la vigilia nocturna (autónoma), contrato fijo del plan --------------------------------

/** El rango válido del intervalo entre despertares (minutos): el PUT responde 400 fuera. */
export const VIGILIA_INTERVAL_MIN = 15;
export const VIGILIA_INTERVAL_MAX = 720;
/** El rango válido del tope de acciones por noche: el PUT responde 400 fuera. */
export const VIGILIA_NIGHT_MAX_MIN = 1;
export const VIGILIA_NIGHT_MAX_MAX = 50;
/** Los defaults del contrato: vigilia apagada, cada hora, 10 acciones por noche. */
export const VIGILIA_DEFAULT_INTERVAL = 60;
export const VIGILIA_DEFAULT_NIGHT_MAX = 10;

/** Un entero dentro de [min, max], o null (basura, decimal o fuera de rango). */
function boundedInt(value, min, max) {
  const n = typeof value === "string" ? parseVigiliaInt(value) : value;
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

/** «60» → 60; texto vacío o basura → null. Solo enteros (sin decimales, sin notación). */
export function parseVigiliaInt(text) {
  const s = String(text ?? "").trim();
  if (!/^-?\d+$/.test(s)) return null;
  return Number(s);
}

/**
 * Sanear el objeto 'vigilia' de GET/PUT /supervisor/settings: booleanos estrictos y enteros
 * dentro del rango del contrato; lo que no valga, al default (peor caso: como si no se
 * hubiera tocado). El orquestador valida el PUT con 400; aquí se refleja su forma.
 */
export function normalizeVigilia(raw) {
  const v = raw && typeof raw === "object" ? raw : {};
  const d = defaultVigilia();
  return {
    enabled: v.enabled === true,
    interval_minutes: boundedInt(v.interval_minutes, VIGILIA_INTERVAL_MIN, VIGILIA_INTERVAL_MAX) ?? d.interval_minutes,
    max_actions_per_night: boundedInt(v.max_actions_per_night, VIGILIA_NIGHT_MAX_MIN, VIGILIA_NIGHT_MAX_MAX) ?? d.max_actions_per_night,
  };
}

/** Sanear lo que devolvió GET /supervisor/settings (nunca confiar en la forma cruda). */
export function normalizeSettings(raw) {
  const s = raw && typeof raw === "object" ? raw : {};
  const model = typeof s.model === "string" && s.model.trim() ? s.model.trim() : null;
  return { enabled: s.enabled === true, agent: isValidAgent(s.agent) ? s.agent : null, model, yolo: s.yolo === true, vigilia: normalizeVigilia(s.vigilia) };
}

// ---- P1: propuestas del supervisor (acciones) ------------------------------------------------

/** ¿Es una kind que el supervisor puede proponer en P1 (no destructiva y conocida)? */
export function isProposableActionKind(kind) {
  return SUPERVISOR_ACTION_KINDS.includes(String(kind ?? ""));
}

/** Sanear una acción de GET /supervisor/actions (nunca confiar en la forma cruda). */
export function normalizeAction(raw) {
  const a = raw && typeof raw === "object" ? raw : {};
  if (typeof a.id !== "string" || !a.id) return null;
  const kind = typeof a.kind === "string" ? a.kind : "";
  return {
    id: a.id,
    kind,
    run_id: typeof a.run_id === "string" ? a.run_id : "",
    reason: typeof a.reason === "string" ? a.reason : "",
    status: ACTION_STATUSES.includes(a.status) ? a.status : "pending",
    // El orquestador deriva el flag del kind y lo envía en cada acción; la UI lo consume tal
    // cual (solo booleanos estrictos: ausente u otro valor, no es destructiva).
    destructive: a.destructive === true,
    created_at: typeof a.created_at === "string" ? a.created_at : "",
    executed_at: typeof a.executed_at === "string" ? a.executed_at : null,
    result: a.result && typeof a.result === "object" ? a.result : null,
  };
}

/** Sanear la lista de GET /supervisor/actions (los descartados por forma, fuera). */
export function normalizeActionList(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.map(normalizeAction).filter(Boolean);
}

/** Las propuestas a la espera de la persona (status 'pending'). */
export function pendingActions(actions) {
  return (Array.isArray(actions) ? actions : []).filter((a) => a && a.status === "pending");
}

/** Las ya decididas (ejecutadas/fallidas/rechazadas), más recientes primero, como las da la API. */
export function decidedActions(actions, limit = 8) {
  return (Array.isArray(actions) ? actions : []).filter((a) => a && a.status !== "pending").slice(0, limit);
}

/** ¿Hay agente con el que arrancar la sesión? Sin él, POST /session/start responde 400. */
export function canStartSession(settings) {
  return Boolean(settings && isValidAgent(settings.agent));
}

/** El agente al que el orquestador aplica el modelo (contrato fijo: supervisorAgentArgv solo
 *  pasa --model a pi; el resto de agentes usan el modelo por defecto de cada CLI). */
export const MODEL_AGENT = "pi";

/** ¿El modelo configurado se aplica a este agente? (solo pi, contrato del orquestador). */
export function modelAppliesToAgent(agent) {
  return agent === MODEL_AGENT;
}

/** La palabra del estado de la sesión («PARADA», «EN CURSO», …), o su mayúscula. */
const SESSION_LABEL_KEYS = { stopped: "session.stopped", starting: "session.starting", running: "session.running", error: "session.error" };
export function sessionLabel(state) {
  return SESSION_LABEL_KEYS[state] ? tr(SESSION_LABEL_KEYS[state]) : String(state ?? "").toUpperCase();
}

/** El tono temático del estado: running verde, starting amarillo, error rojo, el resto atenuado. */
export function sessionTone(state) {
  if (state === "running") return "running";
  if (state === "starting") return "waiting";
  if (state === "error") return "error";
  return "dim";
}

/** Las palabras de cada kind de acción (P1 mecánicas + las destructivas del histórico). */
const ACTION_KIND_KEYS = {
  nudge: "kind.nudge",
  relaunch: "kind.relaunch",
  resume: "kind.resume",
  cancel: "kind.cancel",
  delete: "kind.delete",
  merge: "kind.merge",
  deliver: "kind.deliver",
  budget: "kind.budget",
  "stop-loop": "kind.stop_loop",
};

/** Las palabras de cada estado de acción (P1). */
const ACTION_STATUS_KEYS = { pending: "status.pending", executed: "status.executed", failed: "status.failed", rejected: "status.rejected" };

/** La palabra de una kind de acción («Nutrir», …); desconocida, se muestra tal cual. */
export function actionKindLabel(kind) {
  return ACTION_KIND_KEYS[kind] ? tr(ACTION_KIND_KEYS[kind]) : String(kind ?? "");
}

/** La palabra del estado de una acción, en mayúsculas («PENDIENTE», «EJECUTADA», …). */
export function actionStatus(status) {
  return ACTION_STATUS_KEYS[status] ? tr(ACTION_STATUS_KEYS[status]) : String(status ?? "").toUpperCase();
}

/** El tono temático del estado de una acción: pendiente amarillo, ejecutada verde, fallida roja. */
export function actionStatusTone(status) {
  if (status === "pending") return "waiting";
  if (status === "executed") return "running";
  if (status === "failed") return "error";
  return "dim";
}

/** «2026-12-15T18:03:22.123Z» → «15-12 19:03» (hora local corta, para las filas). */
export function actionTime(iso) {
  const d = new Date(String(iso ?? ""));
  if (Number.isNaN(d.getTime())) return "";
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getDate())}-${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

// ---- P2: el estado de la vigilia (GET /supervisor/vigilia) ---------------------------------------

/** Sanear la lista de runs saltados de la noche (GET /vigilia: skipped_runs). */
export function normalizeSkippedRuns(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((s) => (s && typeof s === "object" && typeof s.run_id === "string" && s.run_id
      ? { run_id: s.run_id, reason: typeof s.reason === "string" ? s.reason : "" }
      : null))
    .filter(Boolean);
}

/** Sanear lo que devolvió GET /supervisor/vigilia (estado del ciclo automático y el digest). */
export function normalizeVigiliaState(raw) {
  const v = raw && typeof raw === "object" ? raw : {};
  const iso = (x) => (typeof x === "string" && x.trim() ? x.trim() : null);
  return {
    enabled: v.enabled === true,
    running: v.running === true,
    last_run_at: iso(v.last_run_at),
    next_run_at: iso(v.next_run_at),
    actions_in_night: Number.isInteger(v.actions_in_night) && v.actions_in_night >= 0 ? v.actions_in_night : 0,
    skipped_runs: normalizeSkippedRuns(v.skipped_runs),
    digest: v.digest ?? null,
  };
}

/**
 * El último digest del despertar, a líneas para el panel. El contrato solo fija «campo
 * digest», así que se acepta cualquier forma sin romperse: texto (una línea por salto),
 * lista de textos/objetos, u objeto sección → valor (los arrays se listan con su clave
 * como encabezado). Un texto de objeto se lee como «run_id: reason» cuando aplica.
 */
export function digestLines(digest) {
  const text = (item) => {
    if (item === null || item === undefined) return "";
    if (typeof item === "string") return item.trim();
    if (typeof item === "number" || typeof item === "boolean") return String(item);
    if (typeof item === "object") {
      const who = typeof item.run_id === "string" ? item.run_id : "";
      const why = typeof item.reason === "string" && item.reason.trim() ? item.reason.trim() : "";
      if (who || why) return [who, why].filter(Boolean).join(": ");
      return JSON.stringify(item);
    }
    return "";
  };
  // Claves de sección que avisan: las destructivas SEÑALADAS nunca se ejecutan (regla dura).
  const flagged = (key) => /destruct|flagged|senalad|señalad/i.test(String(key ?? ""));
  const lines = [];
  const push = (t, key, isHeader) => {
    const s = text(t);
    if (!s) return;
    lines.push({ text: s, header: Boolean(isHeader), flagged: flagged(key) });
  };
  if (typeof digest === "string") {
    for (const l of digest.split("\n")) push(l, null, false);
  } else if (Array.isArray(digest)) {
    for (const item of digest) push(item, null, false);
  } else if (digest && typeof digest === "object") {
    for (const [key, value] of Object.entries(digest)) {
      if (Array.isArray(value)) {
        if (value.length === 0) continue;
        push(key, key, true);
        for (const item of value) push(item, key, false);
      } else {
        push(value, key, false);
      }
    }
  }
  return lines;
}

// ---- P3: la sección «Factoría» (GET /supervisor/status) y los informes como artefacto ---------

/** Sanear GET /supervisor/status para la sección Factoría (solo lectura): runs en marcha con
 *  su flag supervisable, tickets activos y runs atascados. La forma cruda nunca se confía. */
export function normalizeSupervisorStatus(raw) {
  const s = raw && typeof raw === "object" ? raw : {};
  const str = (x) => (typeof x === "string" ? x : "");
  const runs = (Array.isArray(s.runs) ? s.runs : [])
    .filter((r) => r && typeof r === "object" && typeof r.id === "string" && r.id)
    .map((r) => ({ id: r.id, ticket_id: str(r.ticket_id), state: str(r.state), agent: typeof r.agent === "string" ? r.agent : null, supervisable: r.supervisable === true }));
  const tickets = (Array.isArray(s.tickets) ? s.tickets : [])
    .filter((t) => t && typeof t === "object" && typeof t.id === "string" && t.id)
    .map((t) => ({ id: t.id, title: str(t.title), supervisable: t.supervisable === true }));
  const stuck = (Array.isArray(s.stuck) ? s.stuck : [])
    .filter((x) => x && typeof x === "object" && typeof x.run_id === "string" && x.run_id)
    .map((x) => ({ run_id: x.run_id, agent: str(x.agent), kind: str(x.kind), reason: str(x.reason) }));
  return { runs, tickets, stuck };
}

/** Sanear un informe del índice (GET /supervisor/reports): { id, title, scope, created_at }. */
export function normalizeReport(raw) {
  const r = raw && typeof raw === "object" ? raw : null;
  if (!r || typeof r.id !== "string" || !r.id) return null;
  return {
    id: r.id,
    title: typeof r.title === "string" ? r.title : "",
    scope: typeof r.scope === "string" && r.scope.trim() ? r.scope.trim() : null,
    created_at: typeof r.created_at === "string" ? r.created_at : "",
    body: typeof r.body === "string" ? r.body : null,
  };
}

/** Sanear la lista de GET /supervisor/reports (más recientes primero, máx 50 como el contrato). */
export function normalizeReportList(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.map(normalizeReport).filter(Boolean).slice(0, 50);
}

/**
 * Cómo abrir/anclar la sesión del supervisor, como los terminales de agente: si su terminal
 * ya tiene panel (sesión viva), solo enfocarlo: reutilizar, no duplicar; si no, mostrarlo.
 * NO se usa terminal.peek primero (un overlay sobre la pestaña): el supervisor convive con
 * el resto y el reconciliador de bond-agents solo gestiona los terminales de los runs.
 */
export function openSessionSteps(terminal, paneAddrs = []) {
  const addr = String(terminal ?? "");
  if (!addr) return [];
  if (paneAddrs.includes(addr)) return [{ cmd: "pane.focus", args: { terminal: addr } }];
  return [
    { cmd: "terminal.show", args: { terminal: addr } },
    { cmd: "terminal.peek", args: { terminal: addr } },
  ];
}

/**
 * El objeto 'vigilia' del cuerpo del PUT desde el formulario { enabled, interval_minutes,
 * max_actions_per_night } (los números pueden llegar como texto de los inputs). Vacío → el
 * default del contrato; fuera del rango (15–720 min, 1–50 acciones) → `{ error }` antes de
 * gastar la llamada (el orquestador lo rechaza con 400 igual).
 */
export function buildVigiliaBody(vig) {
  const v = vig && typeof vig === "object" ? vig : {};
  const intervalRaw = v.interval_minutes === undefined || v.interval_minutes === null || String(v.interval_minutes).trim() === ""
    ? VIGILIA_DEFAULT_INTERVAL : v.interval_minutes;
  const nightRaw = v.max_actions_per_night === undefined || v.max_actions_per_night === null || String(v.max_actions_per_night).trim() === ""
    ? VIGILIA_DEFAULT_NIGHT_MAX : v.max_actions_per_night;
  const interval = boundedInt(intervalRaw, VIGILIA_INTERVAL_MIN, VIGILIA_INTERVAL_MAX);
  if (interval === null) {
    return { error: tr("error.vigilia_interval", { min: VIGILIA_INTERVAL_MIN, max: VIGILIA_INTERVAL_MAX }) };
  }
  const nightMax = boundedInt(nightRaw, VIGILIA_NIGHT_MAX_MIN, VIGILIA_NIGHT_MAX_MAX);
  if (nightMax === null) {
    return { error: tr("error.vigilia_night_max", { min: VIGILIA_NIGHT_MAX_MIN, max: VIGILIA_NIGHT_MAX_MAX }) };
  }
  return { vigilia: { enabled: v.enabled === true, interval_minutes: interval, max_actions_per_night: nightMax } };
}

/**
 * El cuerpo de PUT /supervisor/settings desde el formulario { enabled, agent, model, yolo,
 * vigilia }. Devuelve `{ body }` o `{ error }` si el agente o la vigilia no valen (el
 * orquestador lo rechaza con 400; aquí se avisa antes de gastar la llamada). `yolo: true`
 * es la activación explícita del modo YOLO (P1): la UI solo lo manda tras confirmar en el
 * diálogo. Sin 'vigilia' en el formulario, van los defaults del contrato (P2).
 */
export function buildSettingsBody(form) {
  const f = form ?? {};
  const body = { enabled: f.enabled === true, yolo: f.yolo === true };
  if (f.agent !== undefined && f.agent !== null) {
    if (!isValidAgent(f.agent)) return { error: tr("error.unknown_agent", { agent: String(f.agent) }) };
    body.agent = f.agent;
  } else {
    body.agent = null;
  }
  const model = typeof f.model === "string" ? f.model.trim() : "";
  body.model = model || null;
  const built = buildVigiliaBody(f.vigilia);
  if (built.error) return built;
  body.vigilia = built.vigilia;
  return { body };
}