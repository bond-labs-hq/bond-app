// bond-supervisor: la vista y los ajustes del supervisor (port del núcleo del plan
// 2026-12-15-ejecucion-supervisor, P0-P3, a los mods del org). Todo el supervisor vive en
// un mod (el core de la app se queda pequeño):
//
// - «panel» (vista del supervisor): el estado de su sesión hc persistente en el HOST
//   (GET /supervisor/session), sus ajustes guardados y sus acciones — «Abrir / reanudar
//   sesión» (POST /supervisor/session/start, idempotente) ancla su terminal como los
//   terminales de agente (openSessionSteps), y «Ajustes» abre el diálogo. También la cola
//   de propuestas (GET /supervisor/actions?status=all): las pendientes se
//   aprueban/rechazan (POST /supervisor/actions/<id>/approve|reject, 409 si ya estaba
//   decidida) y el histórico queda visible; con pendientes, un badge avisa por shared
//   ("bond.supervisor_pending", que leerá bond-titlebar; con fallo de red «?», nunca un
//   número rancio).
// - «settings»: agente (pi/claude/codex/agy/copilot), modelo, on/off, el modo YOLO y la
//   vigilia nocturna (on/off, intervalo 15–720 min y tope de noche 1–50) contra
//   GET/PUT /supervisor/settings. El modelo solo se aplica a pi (contrato fijo del
//   orquestador: supervisorAgentArgv); si GET falla, «Guardar» queda deshabilitado para no
//   sobrescribir los ajustes guardados con defaults. El YOLO (yolo: true en el PUT) es la
//   activación explícita que cambia el modo de seguridad: se pide confirmación en la UI.
// - la vigilia en el panel: el estado del ciclo automático (GET /supervisor/vigilia:
//   último/próximo despertar, acciones de la noche, runs saltados con motivo), «Despertar
//   ahora» (POST /supervisor/vigilia/now, 409 si ya hay uno en curso) y el último digest
//   visible. Regla dura del plan intacta: en vigilia NUNCA destructivas (el orquestador
//   responde 400); las destructivas solo aparecen SEÑALADAS en el digest.
// - la sección «Factoría» (solo lectura): GET /supervisor/status (runs en marcha con su
//   flag supervisable, tickets activos y runs atascados), un resumen del último digest de
//   la vigilia y los informes que el supervisor guarda como artefactos
//   (GET /supervisor/reports y GET /supervisor/reports/<id> en el visor). Ninguna acción
//   sale de aquí.
//
// Regla de las destructivas: el orquestador las acepta SOLO como propuestas (status
// 'pending') — aquí se marcan (bond-supervisor.destructive.label, en la propuesta
// pendiente y en el histórico) y NUNCA se ofrecen fuera de la cola: aprobarlas en la cola
// ES la confirmación humana explícita (auditoría supervisor.action con actor 'user'). Ni
// YOLO ni la vigilia las ejecutan solas; la UI jamás trata una kind destructiva literal:
// todo pasa por el flag `destructive` que envía el orquestador en cada acción (lo propaga
// normalizeAction en model.js).
//
// Rediseño supervisor-de-la-factoria (P3 del port, adaptado a los mods del org):
// - la vista «sidebar» (el stack «agents-body» del layout, alternando con Agentes): el
//   Supervisor ya NO es un diálogo modal; la conversación ocurre en la CONSOLA CENTRAL, como
//   los terminales de agente. El botón «Supervisor» de la barra captura la disposición previa
//   (bond.supervisor.return), revela la consola, lleva el lateral al supervisor y pide la
//   apertura con la señal shared «bond.supervisor.open» (un timestamp por pulsación: el doble
//   clic no duplica porque este mod la atiende una sola vez y openSession es idempotente).
//   La sesión viva se reutiliza o se inicia bajo demanda; el terminal solo se coloca cuando
//   está LISTO (placeAllowed) y la vista no ha cambiado: en pestaña propia (terminal.keep),
//   nunca sustituyendo el panel del ticket ni como overlay, y sin éxito ficticio.
//   «← Volver» restaura la disposición previa (restoreSteps) sin cerrar terminales.
// - decisiones y estado de la factoría en el lateral: resumen compacto (compactSummary: «¿?"
//   cuando no se pudo cargar, nunca un cero que miente), las propuestas pendientes siempre
//   delante con su ticket, motivo, efecto, destino (delegación) y «Ir al ticket» (señal
//   shared «bond.supervisor.goto», la atiende bond-board); histórico, vigilia, factoría e
//   informes nacen plegados tras su título (con una nota de qué hay detrás, incluidas las
//   esperas: «N con espera») y se abren con un clic.
// - cada run de GET /supervisor/status puede llevar attention: { kind, reason } (kinds
//   human|scheduled|mechanical|unknown|none, clasificado por el orquestador): la sección
//   Factoría refleja el motivo y el siguiente paso sin reclasificar ni actuar (ausencia de
//   clasificación = información insuficiente para automatizar; la API sigue siendo la autoridad).
//
// El botón «Supervisor» de la barra de título (bond-titlebar) pide la apertura con la señal
// shared; la vista «panel» (diálogo) se conserva por compatibilidad y también arranca la
// sesión con { auto: true }.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { theme, run, shared, setShared, panes, layout, spaces, props, openOverlay, closeOverlay, notify, t as tr } from "herdr";
import { api } from "./api.js";
import { UI, stateColor } from "./brand.js";
import {
  SUPERVISOR_AGENTS,
  VIGILIA_INTERVAL_MIN,
  VIGILIA_INTERVAL_MAX,
  VIGILIA_NIGHT_MAX_MIN,
  VIGILIA_NIGHT_MAX_MAX,
  VIGILIA_DEFAULT_INTERVAL,
  VIGILIA_DEFAULT_NIGHT_MAX,
  canStartSession,
  defaultSettings,
  defaultVigilia,
  modelAppliesToAgent,
  normalizeSettings,
  normalizeVigiliaState,
  digestLines,
  sessionLabel,
  sessionTone,
  openSessionSteps,
  buildSettingsBody,
  normalizeActionList,
  pendingActions,
  decidedActions,
  actionKindLabel,
  actionStatus,
  actionStatusTone,
  actionTime,
  destructiveLabel,
  destructiveWord,
  normalizeSupervisorStatus,
  normalizeReport,
  normalizeReportList,
  compactSummary,
  actionOutcome,
  attentionView,
  attentionWaits,
  sessionReady,
  openPlan,
  placeAllowed,
  openReferenceTicket,
  restoreSteps,
  setTranslator,
} from "./model.js";

// Los textos del modelo salen por el `t` de la app (sin él, en tests de Node, son su clave).
setTranslator(tr);

const POLL_MS = 5000;
const RELOAD_KEY = "bond.supervisor.reload";
/** Señal de la barra de título para abrir/reutilizar la sesión (un timestamp por pulsación;
 *  se deduplica por valor y el arranque es idempotente). */
const OPEN_KEY = "bond.supervisor.open";
/** La disposición previa capturada por la barra al entrar («← Volver» la restaura). */
const RETURN_KEY = "bond.supervisor.return";
/** Qué señal de apertura ya se atendió. Se reclama ANTES de procesar (el refresco y el
 *  timer la ven una sola vez) y sobrevive a desmontajes: si el mod se monta después del clic
 *  (el stack acaba de activarse), la señal pendiente se atiende al montarse, no se pierde. */
const OPEN_HANDLED_KEY = "bond.supervisor.open_handled";
/** «Ir al ticket» desde una propuesta: se lo pide al tablero con un timestamp en shared;
 *  bond-board (dueño del dato run→espacio) lo atiende una sola vez por valor. */
const GOTO_KEY = "bond.supervisor.goto";
/** La selección del tablero (la misma clave que bond-board/bond-agents): si cambia desde que
 *  se pidió la apertura, la persona cambió de vista y esa vista prevalece sobre colocar el
 *  terminal del supervisor. */
const SELECTED_TICKET_KEY = "bond.selected_ticket";

/** Encuentra un nodo del layout por id (los mods no comparten carpeta: helper propio). */
function findNode(node, id) {
  if (!node || typeof node !== "object") return null;
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

/** Shared con bond-titlebar: cuántas propuestas del supervisor esperan a la persona. */
const PENDING_KEY = "bond.supervisor_pending";
/** Con fallo de red el contador se desconoce — el badge pasa a «?» en vez de conservar un
 *  número rancio (bond-titlebar reconoce este valor). */
const PENDING_UNKNOWN = "?";

/** El diálogo de ajustes del supervisor (lo abre el panel; la barra de título abre el panel
 *  con su propio openOverlay: los mods no importan de la carpeta de otro mod). */
export function supervisorSettingsOverlay() {
  return { mod: "bond-supervisor", kind: "dialog", modal: true, width: 480, height: 0.7, props: { view: "settings" } };
}

export default class BondSupervisor extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.view = p.view ?? "panel";
    // «sidebar» es el panel viviendo en el lateral derecho (bloque del layout, sin overlay):
    // mismo contenido que «panel» + resumen/plegados, chrome de lateral y los manejadores de
    // abrir/volver (la conversación ocurre en la consola central).
    this.embedded = this.view === "sidebar";
    this.handle = cx.focus_handle();
    if (this.view === "settings") {
      this.initSettings(cx);
      return;
    }
    // La apertura bajo demanda (señal de la barra) y sus guardas — sin éxito ficticio.
    this.awaitingOpen = false; // la sesión arrancó pero aún no se ha colocado su terminal
    this.openError = null;
    this.openHint = null;
    this.openRequestTicket = undefined; // la selección del tablero al PULSAR (referencia de cambio de vista)
    // Los controles secundarios (histórico, vigilia, factoría e informes) nacen plegados tras
    // su título —las decisiones pendientes van delante— y se abren con un clic. Estado de la
    // vista, no se persiste.
    this.expanded = { historial: false, vigilia: false, factoria: false, informes: false };
    this.settings = null;
    this.session = null;
    this.loadError = null;
    this.busy = false;
    // Las acciones del supervisor (GET /supervisor/actions?status=all): la cola de
    // propuestas pendientes y el histórico. actionsError es del lado de las acciones: si
    // solo eso falla, el panel sigue funcionando. actionsLoaded distingue «cero pendientes»
    // de «aún no se sabe» (el resumen nunca confunde uno con otro).
    this.actions = [];
    this.actionsLoaded = false;
    this.actionsError = null;
    this.busyAction = null;
    // El estado de la vigilia (GET /supervisor/vigilia): último/próximo despertar, acciones
    // de la noche, runs saltados y el último digest. Si la llamada falla se conserva lo
    // último sabido (no decir «no hay digest» cuando no se sabe).
    this.vigilia = null;
    this.vigiliaError = null;
    this.busyWake = false;
    // La sección «Factoría» (solo lectura): GET /supervisor/status y los informes como
    // artefacto (GET /supervisor/reports + visor con GET /supervisor/reports/<id>). Como
    // la vigilia, si una llamada falla se conserva lo último sabido y se dice el fallo.
    this.factoria = null;
    this.factoriaError = null;
    this.reports = [];
    this.reportsError = null;
    this.report = null; // el informe abierto en el visor (con su body), o null
    this.reportLoading = null; // id del informe que se está cargando, o null
    this.reportError = null;
    this.seenReload = shared(RELOAD_KEY) ?? null;
    this.refresh(cx);
    cx.timer.every(POLL_MS, (cx) => {
      const marker = shared(RELOAD_KEY) ?? null;
      if (marker !== this.seenReload) {
        this.seenReload = marker;
        this.loadError = null;
      }
      this.refresh(cx);
    });
    // La barra de título pide la apertura con un timestamp en shared. Se atiende una sola vez
    // por valor (open_handled se reclama antes de procesar; el doble clic deduplica porque la
    // segunda apertura ve la sesión viva y solo la coloca) y también si este mod se montó
    // después del clic: el primer refresco y este timer revisan la señal pendiente.
    cx.timer.every(1000, (cx) => this.handleOpenSignal(cx));
    // La vista «panel» (diálogo, por compatibilidad) llega con auto: abre la sesión al abrirse
    // (idempotente, sin éxito ficticio: la coloca en cuanto quede lista).
    if (p.auto) {
      this.auto = false;
      cx.spawn(async (cx) => {
        await this.requestOpen(cx);
        cx.notify();
      });
    }
  }

  /**
   * Atiende la señal de apertura pendiente (bond.supervisor.open), una sola vez: la reclama en
   * shared (open_handled) antes de procesarla — el refresco inicial y el timer la ven una vez.
   * La referencia de «cambio de vista» es la selección capturada AL PULSAR (la barra la dejó
   * en bond.supervisor.return.ticket), no la del momento de procesar: un ticket seleccionado
   * entre el clic y el timer también cuenta como cambio de vista.
   */
  handleOpenSignal(cx) {
    const sig = shared(OPEN_KEY) ?? null;
    if (sig === null || sig === (shared(OPEN_HANDLED_KEY) ?? null)) return;
    setShared(OPEN_HANDLED_KEY, sig);
    const ref = openReferenceTicket(shared(RETURN_KEY), shared(SELECTED_TICKET_KEY));
    cx.spawn(async (cx) => {
      await this.requestOpen(cx, ref);
      cx.notify();
    });
  }

  // ---- abrir/reutilizar la sesión y volver al trabajo (conversación en la consola central) -----

  /** La sesión está lista y se coloca: ¿la persona cambió de vista desde que pidió la apertura?
   *  (seleccionó otro ticket en el tablero) — entonces esa vista prevalece. openRequestTicket
   *  es la selección capturada al pulsar (undefined: nunca se pidió una apertura). */
  viewSwitched() {
    if (this.openRequestTicket === undefined) return false;
    return (shared(SELECTED_TICKET_KEY) ?? null) !== this.openRequestTicket;
  }

  /** ¿El panel de Supervisor sigue siendo el activo del lateral? (layouts ajenos a este:
   *  si no hay stack, se asume activo — un layout custom no debe quedar sin colocación). */
  supervisorShown() {
    try {
      const stack = findNode(layout(), "agents-body");
      if (!stack || typeof stack !== "object") return true;
      return stack.active === "supervisor-panel";
    } catch {
      return true;
    }
  }

  /**
   * Coloca el terminal de la sesión en la consola (openSessionSteps: pane.focus si ya tiene
   * panel; si no, una pestaña propia con terminal.keep — nunca sustituyendo el panel del
   * ticket ni asomando un overlay). Solo con la sesión lista y sin cambio de vista
   * (placeAllowed): nunca se anuncia éxito si no hubo terminal que colocar.
   */
  placeSession(cx, opts = {}) {
    if (!placeAllowed({ session: this.session, shown: this.supervisorShown(), viewSwitched: this.viewSwitched() })) return false;
    const terminal = this.session?.terminal;
    const shown = (panes() ?? []).map((p) => p?.terminal).filter(Boolean);
    for (const { cmd, args } of openSessionSteps(terminal, shown)) {
      try {
        run(cmd, args);
        if (opts.announce) {
          notify({ title: tr("bond-supervisor.toast.session_title"), body: tr("bond-supervisor.toast.session_console", { terminal }), level: "success" });
        }
        return true;
      } catch {
        // Si ningún paso funciona, no hay éxito (sin éxito ficticio).
      }
    }
    return false;
  }

  /** La apertura pedida desde la barra (o «Abrir sesión»): reutilizar la sesión viva,
   *  iniciarla bajo demanda o decir que está desactivado — una decisión pura (openPlan).
   *  refTicket es la selección del tablero al pulsar (referencia de cambio de vista); sin
   *  ella (llamada directa) se toma la selección actual. */
  async requestOpen(cx, refTicket) {
    // La referencia de cambio de vista: la pasada (capturada al pulsar; null = kanban) o,
    // si no se pasa (botón «Abrir sesión»), la selección actual en el momento del clic.
    this.openRequestTicket = refTicket === undefined ? (shared(SELECTED_TICKET_KEY) ?? null) : refTicket;
    const plan = openPlan({ settings: this.settings, session: this.session, busy: this.busy });
    if (plan.action === "ignore") return;
    if (plan.action === "disabled") {
      this.openError = null;
      this.openHint = tr("bond-supervisor.sidebar.disabled_hint");
      notify({ title: tr("bond-supervisor.toast.disabled_title"), body: tr("bond-supervisor.toast.disabled_body"), level: "info" });
      cx.notify();
      return;
    }
    if (plan.action === "place") {
      // La sesión viva se reutiliza: solo se coloca su terminal (sin volver a arrancarla).
      this.openError = null;
      this.openHint = null;
      this.placeSession(cx, { announce: true });
      cx.notify();
      return;
    }
    await this.openSession(cx);
  }

  /** «← Volver al trabajo»: al panel de Agentes y a la disposición previa capturada al entrar
   *  (restoreSteps: consola y tamaño del tablero, espacio y panel previos). Ningún paso cierra
   *  terminales ni toca las sesiones de los runs. Si el espacio o el ticket de origen ya no
   *  siguen, el tablero vuelve solo a kanban (bond-board) y aquí se dice que se volvió al
   *  tablero. */
  returnToWork(cx) {
    const ret = shared(RETURN_KEY);
    for (const { cmd, args } of restoreSteps(ret)) {
      try {
        run(cmd, args);
      } catch {}
    }
    const ticket = ret && typeof ret === "object" ? ret.ticket ?? null : null;
    const space = ret && typeof ret === "object" ? ret.space ?? null : null;
    let spaceGone = false;
    if (space) {
      try {
        spaceGone = !(spaces() ?? []).some((s) => s && s.id === space);
      } catch {
        spaceGone = false;
      }
    }
    if (spaceGone) {
      notify({ title: tr("bond-supervisor.toast.back_board_title"), body: tr("bond-supervisor.toast.back_space_gone"), level: "info" });
    } else if (ticket && (shared(SELECTED_TICKET_KEY) ?? null) === null) {
      notify({ title: tr("bond-supervisor.toast.back_board_title"), body: tr("bond-supervisor.toast.back_ticket_gone"), level: "info" });
    }
    setShared(RETURN_KEY, null);
    if (cx) cx.notify();
  }

  /** «Ir al ticket» desde una propuesta pendiente: se lo pide a bond-board (dueño del dato
   *  run→espacio) con la señal shared bond.supervisor.goto (un timestamp por pulsación; la
   *  atiende una sola vez por valor). Aquí NO se llama a la API, no se aprueba ni se envía
   *  nada: solo navegación. Si el ticket ya no existe, el tablero lo dice sin cambiarse a
   *  otro; para volver al Supervisor se usa el botón de la barra de título (sesión viva). */
  gotoTicket(a) {
    const ticket = a && typeof a === "object" && typeof a.ticket_id === "string" ? a.ticket_id.trim() : "";
    if (!ticket) {
      notify({ title: tr("bond-supervisor.actions.goto.no_ticket_title"), body: tr("bond-supervisor.actions.goto.no_ticket_body"), level: "info" });
      return;
    }
    setShared(GOTO_KEY, { ticket, at: Date.now() });
  }

  /** Abrir/cerrar una sección secundaria (histórico, vigilia, factoría, informes). */
  toggleSection(cx, key) {
    this.expanded = { ...this.expanded, [key]: !this.expanded[key] };
    cx.notify();
  }

  /** El título de una sección plegable (los controles secundarios van detrás, con una nota
   *  de qué hay detrás sin abrirla: estado, «error» o nada). */
  sectionHeader(t, id, key, title, note) {
    const open = this.expanded[key] === true;
    return h_flex().id(id).items_center().gap(6).py(2).cursor_pointer()
      .hover((s) => s.text_color(t.foreground))
      .on_click((_e, cx) => this.toggleSection(cx, key))
      .child(div().flex_none().w(10).text_size(UI.text.tiny).text_color(t.dim).child(open ? "▾" : "▸"))
      .child(div().flex_1().min_w(0).truncate().text_size(UI.text.small).font_semibold().text_color(t.foreground).child(title))
      .when(Boolean(note), (el) => el.child(div().id(`${id}-note`).flex_none().text_size(UI.text.tiny).text_color(t.dim).child(note)));
  }

  /** Las notas de las secciones plegables (qué hay detrás sin abrir: estado, «error» o nada).
   *  Defensivo: la forma cruda nunca se confía (listas ausentes → vacías). */
  sectionNotes() {
    const v = this.vigilia;
    const reports = Array.isArray(this.reports) ? this.reports : [];
    const vigiliaNote = this.vigiliaError && !v
      ? tr("bond-supervisor.note.error")
      : v ? (v.enabled ? (v.running ? tr("bond-supervisor.note.waking") : v.next_run_at ? tr("bond-supervisor.note.next", { time: actionTime(v.next_run_at) }) : tr("bond-supervisor.note.active")) : tr("bond-supervisor.note.inactive"))
        : null;
    // La nota de la factoría también dice cuántos runs llevan una espera reflejada (sin
    // abrir la sección): attentionWaits cuenta solo las kinds con presentación.
    const waits = this.factoria ? attentionWaits(this.factoria.runs) : 0;
    const factoriaNote = this.factoriaError && !this.factoria
      ? tr("bond-supervisor.note.error")
      : this.factoria ? (waits > 0
        ? tr("bond-supervisor.note.runs_waits", { runs: this.factoria.runs.length, stuck: this.factoria.stuck.length, waits })
        : tr("bond-supervisor.note.runs", { runs: this.factoria.runs.length, stuck: this.factoria.stuck.length }))
        : null;
    const reportsNote = this.reportsError && reports.length === 0 ? tr("bond-supervisor.note.error") : reports.length > 0 ? String(reports.length) : null;
    return { vigiliaNote, factoriaNote, reportsNote };
  }

  /**
   * El resumen compacto del lateral — pendientes y factoría de un vistazo, con su
   * incertidumbre: si GET /supervisor/actions o GET /supervisor/status no han podido leerse
   * (o aún no se ha leído nada), el dato es «¿?» — desconocido, no cero.
   */
  renderSummary(t) {
    const sum = compactSummary({
      pendingCount: this.actionsLoaded ? pendingActions(this.actions).length : null,
      actionsError: this.actionsError,
      factoria: this.factoria,
      factoriaError: this.factoriaError,
    });
    return v_flex().id("sup-summary").gap(2).p(8).rounded(UI.radius).border_1().border_color(t.border).bg(t.surface)
      .child(h_flex().items_center().gap(8)
        .child(div().id("sup-summary-pending").text_size(UI.text.small).font_family(UI.fontSans)
          .text_color(sum.pendingUnknown ? t.blocked : sum.pendingCount > 0 ? t.accent : t.dim)
          .child(sum.pendingUnknown
            ? tr("bond-supervisor.summary.pending_unknown")
            : sum.pendingCount === 0 ? tr("bond-supervisor.summary.pending_none") : tr("bond-supervisor.summary.pending_some", { count: sum.pendingCount })))
        .child(div().id("sup-summary-factoria").text_size(UI.text.small).font_family(UI.fontSans)
          .text_color(sum.factoryUnknown || sum.stuck > 0 ? t.blocked : t.dim)
          .child(sum.factoryUnknown ? tr("bond-supervisor.summary.factory_unknown") : tr("bond-supervisor.summary.factory", { runs: sum.runs, stuck: sum.stuck }))))
      .when(Boolean(this.actionsError), (el) => el.child(div().id("sup-summary-actions-error").text_size(UI.text.tiny).text_color(t.blocked)
        .child(tr("bond-supervisor.summary.actions_error", { error: String(this.actionsError) }))))
      .when(Boolean(this.factoriaError), (el) => el.child(div().id("sup-summary-factoria-error").text_size(UI.text.tiny).text_color(t.blocked)
        .child(tr("bond-supervisor.summary.factoria_error", { error: String(this.factoriaError) }))));
  }

  refresh(cx) {
    cx.spawn(async (cx) => {
      try {
        const [settings, session] = await Promise.all([
          api("/supervisor/settings"),
          api("/supervisor/session"),
        ]);
        this.settings = normalizeSettings(settings);
        this.session = session && typeof session === "object" ? session : null;
        this.loadError = null;
      } catch (e) {
        this.loadError = String(e?.message ?? e);
      }
      // Un arranque pendiente («ARRANCANDO») se coloca aquí cuando quede listo — una sola vez
      // y solo si la persona sigue en el panel de Supervisor (placeAllowed); los refrescos
      // posteriores no roban el foco porque awaitingOpen ya se apagó.
      if (this.awaitingOpen && sessionReady(this.session)) {
        this.awaitingOpen = false;
        this.placeSession(cx, { announce: true });
      }
      // Si el mod se montó después del clic de la barra, la señal de apertura pendiente se
      // atiende aquí (con los ajustes ya cargados: desactivado → se dice, no se inicia) y el
      // timer de 1 s la atiende si este refresco no llegara.
      this.handleOpenSignal(cx);
      await this.refreshActions(cx);
      await this.refreshVigilia(cx);
      await this.refreshFactoria(cx);
      await this.refreshReports(cx);
      cx.notify();
    });
  }

  /** GET /supervisor/status (runs en marcha, tickets activos, stuck). Solo lectura. */
  async refreshFactoria(cx) {
    try {
      this.factoria = normalizeSupervisorStatus(await api("/supervisor/status"));
      this.factoriaError = null;
    } catch (e) {
      this.factoriaError = String(e?.message ?? e);
    }
  }

  /** GET /supervisor/reports (índice, más recientes primero, máx 50). El visor conserva
   *  el informe abierto aunque la lista se refresque. */
  async refreshReports(cx) {
    try {
      this.reports = normalizeReportList(await api("/supervisor/reports"));
      this.reportsError = null;
    } catch (e) {
      this.reportsError = String(e?.message ?? e);
    }
  }

  /** Abrir/cerrar un informe en el visor — GET /supervisor/reports/<id> (solo lectura). */
  openReport(cx, id) {
    if (this.reportLoading) return;
    if (this.report && this.report.id === id) {
      this.report = null;
      this.reportError = null;
      cx.notify();
      return;
    }
    this.reportLoading = id;
    this.reportError = null;
    cx.notify();
    cx.spawn(async (cx2) => {
      try {
        const report = normalizeReport(await api(`/supervisor/reports/${encodeURIComponent(id)}`));
        this.report = report;
        if (!report) this.reportError = tr("bond-supervisor.toast.report_bad_shape");
      } catch (e) {
        this.reportError = String(e?.message ?? e);
      } finally {
        this.reportLoading = null;
        cx2.notify();
      }
    });
  }

  /** GET /supervisor/vigilia (estado del ciclo automático y último digest). Si falla,
   *  vigiliaError queda puesto y se conserva el último estado conocido. */
  async refreshVigilia(cx) {
    try {
      this.vigilia = normalizeVigiliaState(await api("/supervisor/vigilia"));
      this.vigiliaError = null;
    } catch (e) {
      this.vigiliaError = String(e?.message ?? e);
    }
  }

  /**
   * «Despertar ahora» — POST /supervisor/vigilia/now (manual, también para pruebas).
   * 409 (ya hay un despertar en curso) se dice sin drama; el resultado se notifica y el
   * panel se recarga (digest, acciones de la noche…). La vigilia exige el on/off global
   * del supervisor (enabled:true): si falta, el orquestador lo dice en el error.
   */
  wakeNow(cx) {
    if (this.busyWake) return;
    this.busyWake = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await api("/supervisor/vigilia/now", { method: "POST", body: {} });
        notify({ title: tr("bond-supervisor.toast.wake_done_title"), body: tr("bond-supervisor.toast.wake_done"), level: "success" });
        this.vigiliaError = null;
      } catch (e) {
        const msg = String(e?.message ?? e);
        notify({
          title: tr("bond-supervisor.toast.wake_failed"),
          body: /409|en curso|in progress/i.test(msg) ? tr("bond-supervisor.toast.wake_busy") : msg,
          level: "error",
        });
      } finally {
        this.busyWake = false;
        await this.refreshVigilia(cx);
        cx.notify();
      }
    });
  }

  /**
   * GET /supervisor/actions?status=all (histórico completo, más recientes primero).
   * El contador de pendientes viaja por shared para el badge del botón «Supervisor» en la
   * barra de título: si la llamada falla el contador se pone «?» (desconocido) en vez de
   * conservar un N rancio — mejor un «?» que un número viejo.
   */
  async refreshActions(cx) {
    try {
      const actions = normalizeActionList(await api("/supervisor/actions?status=all"));
      this.actions = actions;
      this.actionsLoaded = true;
      this.actionsError = null;
      setShared(PENDING_KEY, pendingActions(actions).length);
    } catch (e) {
      this.actionsError = String(e?.message ?? e);
      setShared(PENDING_KEY, PENDING_UNKNOWN);
    }
  }

  /**
   * La persona decide una propuesta — POST /supervisor/actions/<id>/approve o /reject.
   * 409 (ya decidida) y los fallos de ejecución se dicen con su mensaje; la lista se
   * recarga después pase lo que pase. Aprobar una destructiva es la confirmación humana
   * explícita que el contrato exige (nunca se ejecuta sola, ni con YOLO); la UI no ofrece
   * ningún otro camino hacia la ejecución.
   */
  decideAction(cx, action, approve) {
    if (this.busyAction || !action || action.status !== "pending") return;
    this.busyAction = action.id;
    cx.notify();
    cx.spawn(async (cx) => {
      const path = `/supervisor/actions/${encodeURIComponent(action.id)}/${approve ? "approve" : "reject"}`;
      try {
        const updated = await api(path, { method: "POST", body: {} });
        const status = updated && typeof updated === "object" && updated.status ? updated.status : approve ? "executed" : "rejected";
        if (status === "executed") {
          notify({ title: tr("bond-supervisor.toast.action_executed_title", { kind: actionKindLabel(action.kind).toLowerCase() }), body: tr("bond-supervisor.toast.action_executed", { run: action.run_id }), level: "success" });
        } else if (status === "failed") {
          const detail = updated && updated.result && typeof updated.result === "object" && typeof updated.result.error === "string" ? updated.result.error : "";
          notify({ title: tr("bond-supervisor.toast.action_failed"), body: detail ? tr("bond-supervisor.toast.action_failed_detail", { run: action.run_id, detail }) : tr("bond-supervisor.toast.action_failed_plain", { run: action.run_id }), level: "error" });
        } else {
          notify({ title: tr("bond-supervisor.toast.rejected"), body: tr("bond-supervisor.toast.rejected_body", { run: action.run_id }), level: "info" });
        }
        this.actionsError = null;
      } catch (e) {
        const msg = String(e?.message ?? e);
        notify({
          title: approve ? tr("bond-supervisor.toast.approve_failed") : tr("bond-supervisor.toast.reject_failed"),
          body: /409|ya decidida|decidida/i.test(msg) ? tr("bond-supervisor.toast.already_decided", { error: msg }) : msg,
          level: "error",
        });
      } finally {
        this.busyAction = null;
        await this.refreshActions(cx);
        cx.notify();
      }
    });
  }

  /**
   * POST /supervisor/session/start (arranca o reanuda, idempotente) — sin éxito ficticio.
   * Solo se anuncia al colocar un terminal que exista (placeSession). Si la sesión queda
   * «starting», el refresco la colocará cuando esté lista (awaitingOpen); si falla o queda en
   * otro estado, el error se dice y «Reintentar» sigue disponible. busy evita duplicados.
   */
  async openSession(cx) {
    if (this.busy) return false;
    this.busy = true;
    this.openError = null;
    this.openHint = null;
    if (this.openRequestTicket === undefined) this.openRequestTicket = shared(SELECTED_TICKET_KEY) ?? null;
    cx.notify();
    try {
      const session = await api("/supervisor/session/start", { method: "POST", body: {} });
      this.session = session && typeof session === "object" ? session : this.session;
      this.loadError = null;
      if (sessionReady(this.session)) {
        this.awaitingOpen = false;
        return this.placeSession(cx, { announce: true });
      }
      if (this.session?.status === "starting") {
        // Arranque pendiente: se dirá «ARRANCANDO» y el refresco colocará el terminal al
        // quedar listo (una sola vez, y solo si la persona sigue en el panel de Supervisor).
        this.awaitingOpen = true;
        notify({ title: tr("bond-supervisor.toast.starting_title"), body: tr("bond-supervisor.toast.starting_body"), level: "info" });
        return false;
      }
      this.openError = tr("bond-supervisor.toast.not_running", { state: sessionLabel(this.session?.status ?? "stopped") });
      return false;
    } catch (e) {
      const msg = String(e?.message ?? e);
      this.loadError = msg;
      // Sin agente configurado el orquestador responde 400: guiar a Ajustes en vez de reintentar.
      this.openError = /agent|agente/i.test(msg) ? tr("bond-supervisor.toast.open_failed_agent", { error: msg }) : msg;
      notify({ title: tr("bond-supervisor.toast.open_failed"), body: this.openError, level: "error" });
      return false;
    } finally {
      this.busy = false;
    }
  }

  openSettings() {
    openOverlay(supervisorSettingsOverlay());
  }

  // ---- «settings»: agente, modelo y on/off ------------------------------------------------

  initSettings(cx) {
    this.st = defaultSettings();
    this.model = InputState.new({ placeholder: tr("bond-supervisor.settings.model_placeholder") });
    // Los números de la vigilia se editan como texto (los enteros del rango del contrato
    // se validan al guardar: buildVigiliaBody en model.js; vacío → el default del contrato).
    this.vigInterval = InputState.new({ placeholder: `${VIGILIA_INTERVAL_MIN}–${VIGILIA_INTERVAL_MAX} (${VIGILIA_DEFAULT_INTERVAL})` });
    this.vigNightMax = InputState.new({ placeholder: `${VIGILIA_NIGHT_MAX_MIN}–${VIGILIA_NIGHT_MAX_MAX} (${VIGILIA_DEFAULT_NIGHT_MAX})` });
    this.busy = false;
    this.error = null;
    this.loadError = null;
    this.loaded = false;
    // Activar el YOLO cambia el modo de seguridad: primer clic queda «confirmando»
    // (aviso + botón Confirmar); apagarse no pide nada.
    this.yoloConfirm = false;
    this.loadSettings(cx);
  }

  /** GET /supervisor/settings. Si falla, loadError queda puesto y «Guardar» se deshabilita:
   *  sin carga exitosa no se puede mandar { enabled:false, agent:null, model:null } y borrar
   *  lo que el orquestador tiene guardado (fallo de datos silencioso). */
  loadSettings(cx) {
    this.loadError = null;
    cx.spawn(async (cx) => {
      try {
        const saved = normalizeSettings(await api("/supervisor/settings"));
        this.st = saved;
        if (saved.model) this.model.set_value(saved.model);
        // Sembrar los campos de la vigilia con lo guardado (o sus defaults).
        this.vigInterval.set_value(String(saved.vigilia.interval_minutes));
        this.vigNightMax.set_value(String(saved.vigilia.max_actions_per_night));
        this.loadError = null;
      } catch (e) {
        this.loadError = tr("bond-supervisor.settings.load_error", { error: String(e?.message ?? e) });
      }
      this.loaded = true;
      cx.notify();
    });
  }

  saveSettings(cx) {
    if (this.busy || this.loadError) return;
    const built = buildSettingsBody({
      enabled: this.st.enabled,
      agent: this.st.agent,
      model: this.model.value(),
      yolo: this.st.yolo,
      vigilia: { enabled: this.st.vigilia?.enabled === true, interval_minutes: this.vigInterval.value(), max_actions_per_night: this.vigNightMax.value() },
    });
    if (built.error) {
      this.error = built.error;
      cx.notify();
      return;
    }
    this.busy = true;
    this.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const saved = normalizeSettings(await api("/supervisor/settings", { method: "PUT", body: built.body }));
        this.st = saved;
        notify({ title: tr("bond-supervisor.settings.saved"), level: "success" });
        setShared(RELOAD_KEY, Date.now());
        closeOverlay(props().overlay);
      } catch (e) {
        this.error = String(e?.message ?? e);
        this.busy = false;
        cx.notify();
      }
    });
  }

  key(e, cx) {
    if (e.key === "escape") {
      // En el lateral (sin overlay) Esc no cierra nada a lo bruto; el diálogo sí.
      if (props().overlay) {
        closeOverlay(props().overlay);
        cx.stop_propagation();
      }
    }
  }

  // ---- render ------------------------------------------------------------------------------

  render() {
    if (this.view === "settings") return this.renderSettings();
    if (this.view === "sidebar") return this.renderSidebar();
    return this.renderPanel();
  }

  /**
   * El Supervisor vive en el lateral derecho alternando con Agentes (stack «agents-body» del
   * layout). Mismo contenido que el panel —sesión, propuestas, vigilia, factoría e informes—,
   * con chrome de lateral: «← Volver» restaura la disposición previa sin cerrar terminales,
   * ✕ oculta el lateral (las sesiones siguen vivas) y los errores de apertura se reintentan
   * sin éxito ficticio. «Ajustes» solo se abre a petición.
   */
  renderSidebar() {
    const t = theme();
    const mono = (el) => el.font_family(UI.fontFamily);
    const s = this.settings;
    const session = this.session ?? {};
    const state = typeof session.status === "string" ? session.status : "stopped";
    const tone = stateColor(t, sessionTone(state));
    const running = state === "running";
    const button = (id, text, primary, enabled, action) => h_flex().id(id).h(26).px(10).items_center().rounded(UI.radius)
      .text_size(12).font_semibold().border_1()
      .border_color(primary ? t.accent : t.border).bg(primary ? t.accent : t.surface).text_color(primary ? t.chrome : t.foreground)
      .when(!enabled, (el) => el.opacity(0.5))
      .when(enabled, (el) => el.cursor_pointer().on_click((_e, cx) => action(cx)))
      .child(text);
    const { vigiliaNote, factoriaNote, reportsNote } = this.sectionNotes();
    return v_flex().id("bond-supervisor").size_full().p(10).gap(8).bg(t.chrome).text_color(t.foreground).font_family(UI.fontFamily).overflow_y_scrollbar()
      // Cabecera del lateral: título, estado de la sesión con su punto, volver y ocultar.
      .child(h_flex().items_center().justify_between().p(2)
        .child(h_flex().items_center().gap(6)
          .child(div().text_size(UI.text.small).font_semibold().font_family(UI.fontSans).text_color(t.muted).child(tr("bond-supervisor.sidebar.title")))
          .child(mono(h_flex().id("sup-session-state").flex_none().items_center().gap(4).text_size(UI.text.tiny).font_semibold().text_color(tone)
            .child(div().size(6).rounded(3).bg(tone))
            .child(sessionLabel(state)))))
        .child(h_flex().items_center().gap(4)
          .child(div().id("sup-back").flex_none().h(22).px(8).items_center().rounded(UI.radius).border_1().border_color(t.border)
            .bg(t.surface).text_size(UI.text.tiny).font_semibold().text_color(t.foreground).cursor_pointer()
            .hover((s2) => s2.bg(t.hover).text_color(t.foreground))
            .tooltip(tr("bond-supervisor.sidebar.back.tooltip"))
            .on_click((_e, cx) => this.returnToWork(cx))
            .child(tr("bond-supervisor.sidebar.back")))
          .child(div().id("sup-close").w(24).h(22).rounded(UI.radius).flex().items_center().justify_center()
            .text_color(t.muted).cursor_pointer().hover((s2) => s2.bg(t.hover).text_color(t.foreground))
            .tooltip(tr("bond-supervisor.sidebar.close.tooltip"))
            .on_click(() => {
              try {
                run("layout.hide", { id: "agents" });
              } catch {}
            })
            .child("✕"))))
      // Qué agente es y cómo va.
      .child(div().id("sup-settings-line").text_size(UI.text.small).text_color(t.muted)
        .child(!s ? tr("bond-supervisor.panel.checking")
          : s.agent
            ? `${tr("bond-supervisor.panel.agent", { agent: s.agent })}${s.model ? tr("bond-supervisor.panel.model", { model: s.model }) : ""}${s.enabled ? tr("bond-supervisor.panel.on") : tr("bond-supervisor.panel.off")}`
            : tr("bond-supervisor.panel.no_agent")))
      // La sesión: dónde está su terminal, arrancando, o su error; y API caída si la hubo.
      .when(Boolean(session.terminal) && running, (el) => el.child(mono(div().id("sup-session-terminal").text_size(UI.text.small).text_color(t.dim)
        .child(`${tr("bond-supervisor.panel.terminal", { terminal: session.terminal })}${session.startedAt ? tr("bond-supervisor.panel.since", { time: String(session.startedAt).replace("T", " ").slice(0, 16) }) : ""}`))))
      .when(session.status === "starting", (el) => el.child(div().id("sup-session-starting").text_size(UI.text.small).text_color(stateColor(t, "waiting"))
        .child(tr("bond-supervisor.sidebar.starting"))))
      .when(Boolean(session.error), (el) => el.child(div().id("sup-session-error").text_size(UI.text.small).text_color(t.blocked)
        .child(String(session.error))))
      .when(Boolean(this.loadError), (el) => el.child(div().id("sup-load-error").text_size(UI.text.small).text_color(t.blocked)
        .child(tr("bond-supervisor.panel.api_error", { error: String(this.loadError) }))))
      // Desactivado / fallo de apertura con reintento — sin éxito ficticio.
      .when(Boolean(this.openHint), (el) => el.child(div().id("sup-disabled-hint").text_size(UI.text.small).text_color(t.dim)
        .child(String(this.openHint))))
      .when(Boolean(this.openError), (el) => el.child(v_flex().id("sup-open-error-box").gap(4).p(8).rounded(UI.radius).border_1().border_color(t.blocked).bg(t.surface)
        .child(div().id("sup-open-error").text_size(UI.text.small).text_color(t.blocked).child(String(this.openError)))
        .child(h_flex().justify_end()
          .child(button("sup-open-retry", tr("bond-supervisor.common.retry"), false, !this.busy, (cx) => this.requestOpen(cx))))))
      // Resumen compacto, decisiones pendientes siempre delante y los controles secundarios
      // (histórico dentro de las propuestas; vigilia, factoría e informes) plegados tras su
      // título: se ofrecen bajo demanda y sus errores se ven en la nota («error») sin
      // confundirse con «nada que hacer».
      .child(this.renderSummary(t))
      .child(this.renderActions(t, mono))
      .child(this.sectionHeader(t, "sup-section-vigilia", "vigilia", tr("bond-supervisor.vigilia.title"), vigiliaNote))
      .when(this.expanded.vigilia, (el) => el.child(this.renderVigilia(t, mono)))
      .child(this.sectionHeader(t, "sup-section-factoria", "factoria", tr("bond-supervisor.factoria.title"), factoriaNote))
      .when(this.expanded.factoria, (el) => el.child(this.renderFactoria(t, mono)))
      .child(this.sectionHeader(t, "sup-section-informes", "informes", tr("bond-supervisor.section.informes"), reportsNote))
      .when(this.expanded.informes, (el) => el.child(this.renderReports(t, mono)))
      .child(div().text_size(UI.text.small).font_family(UI.fontSans).text_color(t.dim)
        .child(running ? tr("bond-supervisor.sidebar.footer_running") : tr("bond-supervisor.sidebar.footer_idle")))
      .child(h_flex().pt(2).gap(8).justify_end()
        .child(button("sup-settings", tr("bond-supervisor.panel.settings"), false, true, () => this.openSettings()))
        // Sin agente cargado, POST /session/start responde 400: deshabilitar mientras se sabe
        // que no hay agente (mientras carga se deja pulsar; el error llegará con su guía).
        .child(button("sup-open", this.busy ? tr("bond-supervisor.panel.opening") : running ? tr("bond-supervisor.panel.resume") : tr("bond-supervisor.panel.open"), true,
          !this.busy && (this.settings == null || canStartSession(this.settings)), (cx) => this.requestOpen(cx))));
  }

  renderSettings() {
    const t = theme();
    const st = this.st ?? defaultSettings();
    const vig = st.vigilia ?? defaultVigilia();
    const modelApplies = modelAppliesToAgent(st.agent);
    const mono = (el) => el.font_family(UI.fontFamily);
    const label = (text) => div().text_size(UI.text.small).font_medium().text_color(t.muted).child(text);
    const button = (id, text, primary, enabled, action) => h_flex().id(id).h(28).px(14).items_center().rounded(UI.radius)
      .text_size(12.5).font_semibold().border_1()
      .border_color(primary ? t.accent : t.border).bg(primary ? t.accent : t.surface).text_color(primary ? t.chrome : t.foreground)
      .when(!enabled, (el) => el.opacity(0.5))
      .when(enabled, (el) => el.cursor_pointer().on_click((_e, cx) => action(cx)))
      .child(text);
    return v_flex().id("bond-supervisor-settings").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .w_full().p(18).gap(10).bg(t.popover).rounded(UI.radiusLg).border_1().border_color(t.border).text_color(t.foreground).font_family(UI.fontFamily)
      .child(h_flex().items_center()
        .child(div().flex_1().text_size(UI.text.title + 2).font_semibold().child(tr("bond-supervisor.settings.title")))
        .child(div().text_size(UI.text.small).text_color(t.dim).child("Esc")))
      .child(div().text_size(UI.text.small).text_color(t.dim)
        .child(tr("bond-supervisor.settings.intro")))
      // On/off global (el kill switch del contrato).
      .child(h_flex().id("sup-setting-enabled").gap(7).items_center().px(2).py(3).cursor_pointer()
        .text_color(t.foreground).font_family(UI.fontSans).text_size(UI.text.small)
        .on_click((_e, cx) => { this.st = { ...st, enabled: !st.enabled }; cx.notify(); })
        .child(div().w(13).h(13).rounded(3).border_1()
          .border_color(st.enabled ? t.accent : t.border)
          .bg(st.enabled ? t.accent : t.input)
          .child(div().text_size(10).text_center().text_color(t.chrome).child(st.enabled ? "✓" : "")))
        .child(tr("bond-supervisor.settings.enabled")))
      // Modo YOLO — activación explícita con confirmación (cambia el modo de seguridad).
      .child(h_flex().id("sup-setting-yolo").gap(7).items_center().px(2).py(3).cursor_pointer()
        .text_color(st.yolo ? t.foreground : t.muted).font_family(UI.fontSans).text_size(UI.text.small)
        .on_click((_e, cx) => {
          if (st.yolo) this.st = { ...st, yolo: false }; // apagarse no pide confirmación
          else this.yoloConfirm = true; // encender: primero confirmar
          cx.notify();
        })
        .child(div().w(13).h(13).rounded(3).border_1()
          .border_color(st.yolo ? t.blocked : t.border)
          .bg(st.yolo ? t.blocked : t.input)
          .child(div().text_size(10).text_center().text_color(t.chrome).child(st.yolo ? "✓" : "")))
        .child(tr("bond-supervisor.settings.yolo")))
      .when(this.yoloConfirm && !st.yolo, (el) => el.child(v_flex().id("sup-yolo-warning").gap(6).p(10).rounded(UI.radius).border_1().border_color(t.blocked).bg(t.surface)
        .child(div().text_size(UI.text.small).text_color(t.foreground).font_family(UI.fontSans)
          .child(tr("bond-supervisor.settings.yolo_warning")))
        .child(h_flex().gap(8).justify_end()
          .child(button("sup-yolo-cancel", tr("bond-supervisor.common.cancel"), false, !this.busy, (cx2) => { this.yoloConfirm = false; cx2.notify(); }))
          .child(button("sup-yolo-confirm", tr("bond-supervisor.settings.yolo_confirm"), true, !this.busy, (cx2) => {
            this.st = { ...this.st, yolo: true };
            this.yoloConfirm = false;
            cx2.notify();
          })))))
      // La vigilia nocturna (autónoma) — on/off, intervalo y tope de noche contra el
      // contrato (GET/PUT /supervisor/settings, objeto 'vigilia'). Solo toca mecánicamente
      // los tickets supervisables; en autónomo nunca destructivas (se señalan en el digest).
      .child(v_flex().gap(4).pt(4)
        .child(h_flex().items_center().gap(6)
          .child(div().flex_1().text_size(UI.text.small).font_semibold().child(tr("bond-supervisor.settings.vigilia_title")))
          .child(div().text_size(UI.text.tiny).text_color(t.dim).child(tr("bond-supervisor.settings.vigilia_mode"))))
        .child(div().text_size(UI.text.small).text_color(t.dim)
          .child(tr("bond-supervisor.settings.vigilia_desc")))
        .child(h_flex().id("sup-setting-vigilia").gap(7).items_center().px(2).py(3).cursor_pointer()
          .text_color(vig.enabled ? t.foreground : t.muted).font_family(UI.fontSans).text_size(UI.text.small)
          .on_click((_e, cx) => { this.st = { ...st, vigilia: { ...vig, enabled: !vig.enabled } }; cx.notify(); })
          .child(div().w(13).h(13).rounded(3).border_1()
            .border_color(vig.enabled ? t.accent : t.border)
            .bg(vig.enabled ? t.accent : t.input)
            .child(div().text_size(10).text_center().text_color(t.chrome).child(vig.enabled ? "✓" : "")))
          .child(tr("bond-supervisor.settings.vigilia_enable")))
        .child(h_flex().gap(10).items_center().px(2)
          .child(v_flex().id("sup-vigilia-interval").gap(2).flex_1()
            .child(label(tr("bond-supervisor.settings.vigilia_interval", { min: VIGILIA_INTERVAL_MIN, max: VIGILIA_INTERVAL_MAX })))
            .child(mono(div().w_full().child(Input.new(this.vigInterval).h(28).px(9).rounded(UI.radius).border_1().border_color(t.input).bg(t.background).text_size(12)))))
          .child(v_flex().id("sup-vigilia-night-max").gap(2).flex_1()
            .child(label(tr("bond-supervisor.settings.vigilia_night_max", { min: VIGILIA_NIGHT_MAX_MIN, max: VIGILIA_NIGHT_MAX_MAX })))
            .child(mono(div().w_full().child(Input.new(this.vigNightMax).h(28).px(9).rounded(UI.radius).border_1().border_color(t.input).bg(t.background).text_size(12)))))))
      // Agente: los cinco del contrato; pulsar el elegido lo deja «sin agente» (null).
      .child(v_flex().gap(4)
        .child(label(tr("bond-supervisor.settings.agent_label")))
        .child(h_flex().gap(6).flex_wrap()
          .children(SUPERVISOR_AGENTS.map((a) => h_flex().id(`sup-agent-${a}`).flex_none().h(24).px(9).items_center().rounded(UI.radius).border_1()
            .border_color(st.agent === a ? t.accent : t.input).bg(st.agent === a ? t.selected : t.surface)
            .text_size(12).text_color(st.agent === a ? t.foreground : t.muted)
            .cursor_pointer().hover((s) => s.bg(t.hover))
            .on_click((_e, cx) => { this.st = { ...st, agent: st.agent === a ? null : a }; cx.notify(); })
            .child(a)))))
      // Modelo: el orquestador solo lo pasa a pi (--model); para el resto, nota en su lugar.
      .child(v_flex().gap(4)
        .child(label(modelApplies ? tr("bond-supervisor.settings.model") : tr("bond-supervisor.settings.model_pi_only")))
        .when(modelApplies, (el) => el.child(mono(div().w_full().child(Input.new(this.model).h(28).px(9).rounded(UI.radius).border_1().border_color(t.input).bg(t.background).text_size(12)))))
        .when(!modelApplies, (el) => el.child(div().id("sup-model-note").text_size(UI.text.small).text_color(t.dim)
          .child(tr("bond-supervisor.settings.model_note")))))
      .when(Boolean(this.loadError), (el) => el.child(div().id("sup-load-warning").text_size(UI.text.small).text_color(t.blocked)
        .child(String(this.loadError))))
      .when(Boolean(this.error), (el) => el.child(div().id("sup-settings-error").text_size(UI.text.small).text_color(t.blocked).child(String(this.error))))
      .child(h_flex().pt(6).gap(8).justify_end()
        .child(button("sup-cancel", tr("bond-supervisor.common.cancel"), false, !this.busy, () => closeOverlay(props().overlay)))
        .when(Boolean(this.loadError), (el) => el.child(button("sup-retry", tr("bond-supervisor.common.retry"), false, !this.busy, (cx) => this.loadSettings(cx))))
        .child(button("sup-save", this.busy ? tr("bond-supervisor.settings.saving") : tr("bond-supervisor.settings.save"), true, !this.busy && !this.loadError, (cx) => this.saveSettings(cx))));
  }

  renderPanel() {
    const t = theme();
    const mono = (el) => el.font_family(UI.fontFamily);
    const s = this.settings;
    const session = this.session ?? {};
    const state = typeof session.status === "string" ? session.status : "stopped";
    const tone = stateColor(t, sessionTone(state));
    const running = state === "running";
    const button = (id, text, primary, enabled, action) => h_flex().id(id).h(28).px(12).items_center().rounded(UI.radius)
      .text_size(12.5).font_semibold().border_1()
      .border_color(primary ? t.accent : t.border).bg(primary ? t.accent : t.surface).text_color(primary ? t.chrome : t.foreground)
      .when(!enabled, (el) => el.opacity(0.5))
      .when(enabled, (el) => el.cursor_pointer().on_click((_e, cx) => action(cx)))
      .child(text);
    return v_flex().id("bond-supervisor").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .w_full().p(14).gap(10).bg(t.popover).rounded(UI.radiusLg).border_1().border_color(t.border).text_color(t.foreground).font_family(UI.fontFamily)
      // Cabecera: título, estado de la sesión con su punto, y cerrar.
      .child(h_flex().items_center().gap(6)
        .child(div().flex_1().text_size(UI.text.title + 2).font_semibold().child(tr("bond-supervisor.panel.title")))
        .child(mono(h_flex().id("sup-session-state").flex_none().items_center().gap(4).text_size(UI.text.tiny).font_semibold().text_color(tone)
          .child(div().size(6).rounded(3).bg(tone))
          .child(sessionLabel(state))))
        .child(div().id("sup-close").w(24).h(22).rounded(UI.radius).flex().items_center().justify_center()
          .text_color(t.muted).cursor_pointer().hover((s2) => s2.bg(t.hover).text_color(t.foreground))
          .on_click(() => closeOverlay(props().overlay))
          .child("✕")))
      // Qué agente es y cómo va (solo lectura).
      .child(div().id("sup-settings-line").text_size(UI.text.small).text_color(t.muted)
        .child(!s ? tr("bond-supervisor.panel.checking")
          : s.agent
            ? `${tr("bond-supervisor.panel.agent", { agent: s.agent })}${s.model ? tr("bond-supervisor.panel.model", { model: s.model }) : ""}${s.enabled ? tr("bond-supervisor.panel.on") : tr("bond-supervisor.panel.off")}`
            : tr("bond-supervisor.panel.no_agent")))
      // La vigilia nocturna — estado del ciclo automático y último digest.
      .child(this.renderVigilia(t, mono))
      .when(Boolean(session.terminal), (el) => el.child(mono(div().id("sup-session-terminal").text_size(UI.text.small).text_color(t.dim)
        .child(`${tr("bond-supervisor.panel.terminal", { terminal: session.terminal })}${session.startedAt ? tr("bond-supervisor.panel.since", { time: String(session.startedAt).replace("T", " ").slice(0, 16) }) : ""}`))))
      .when(Boolean(session.error), (el) => el.child(div().id("sup-session-error").text_size(UI.text.small).text_color(t.blocked)
        .child(String(session.error))))
      .when(Boolean(this.loadError), (el) => el.child(div().id("sup-load-error").text_size(UI.text.small).text_color(t.blocked)
        .child(tr("bond-supervisor.panel.api_error", { error: String(this.loadError) }))))
      // La cola de propuestas — cada una se aprueba (se ejecuta) o se rechaza.
      .child(this.renderActions(t, mono))
      // La sección «Factoría» — solo lectura (status); los informes son su propia sección.
      .child(this.renderFactoria(t, mono))
      .child(this.renderReports(t, mono))
      .child(div().text_size(UI.text.small).font_family(UI.fontSans).text_color(t.dim)
        .child(running ? tr("bond-supervisor.panel.footer_running") : tr("bond-supervisor.panel.footer_idle")))
      .child(h_flex().pt(4).gap(8).justify_end()
        .child(button("sup-settings", tr("bond-supervisor.panel.settings"), false, true, () => this.openSettings()))
        // Sin agente cargado, POST /session/start responde 400: deshabilitar «Abrir sesión»
        // (mientras carga, settings es null y se deja pulsar; el error llegará con su guía).
        .child(button("sup-open", this.busy ? tr("bond-supervisor.panel.opening") : running ? tr("bond-supervisor.panel.resume") : tr("bond-supervisor.panel.open"), true,
          !this.busy && (this.settings == null || canStartSession(this.settings)), (cx) => this.requestOpen(cx))));
  }

  /**
   * La vigilia nocturna en el panel — si está activa y con el supervisor encendido,
   * último/próximo despertar, acciones de la noche sobre el tope, runs saltados con su
   * motivo, «Despertar ahora» (409 manejado) y el último digest. Nada destructivo aparece
   * aquí: en autónomo las destructivas ni se ejecutan; si las hay, vienen SEÑALADAS en el
   * digest (regla dura del plan).
   */
  renderVigilia(t, mono) {
    const s = this.settings;
    const v = this.vigilia;
    const vig = s?.vigilia ?? defaultVigilia();
    const cap = vig.max_actions_per_night;
    const nowBtn = h_flex().id("sup-vigilia-now").h(24).px(10).items_center().rounded(UI.radius)
      .text_size(12).font_semibold().border_1()
      .border_color(t.border).bg(t.surface).text_color(t.foreground)
      .when(this.busyWake || v === null, (el) => el.opacity(0.5))
      .when(!this.busyWake && v !== null, (el) => el.cursor_pointer().hover((s2) => s2.bg(t.hover)).on_click((_e, cx) => this.wakeNow(cx)))
      .child(this.busyWake ? tr("bond-supervisor.vigilia.waking_btn") : tr("bond-supervisor.vigilia.wake_now"));
    return v_flex().id("sup-vigilia").gap(4)
      .child(h_flex().items_center().gap(6)
        .child(div().flex_1().text_size(UI.text.small).font_semibold().text_color(t.foreground).child(tr("bond-supervisor.vigilia.title")))
        .when(Boolean(v?.running), (el) => el.child(div().id("sup-vigilia-running").flex_none().h(18).px(7).items_center().rounded(UI.radius)
          .bg(stateColor(t, "waiting")).text_color(t.chrome).text_size(UI.text.tiny).font_semibold()
          .child(tr("bond-supervisor.vigilia.waking"))))
        .child(nowBtn))
      .when(Boolean(this.vigiliaError) && v === null, (el) => el.child(div().id("sup-vigilia-error").text_size(UI.text.small).text_color(t.blocked)
        .child(tr("bond-supervisor.vigilia.error", { error: String(this.vigiliaError) }))))
      .when(!s, (el) => el.child(div().id("sup-vigilia-checking").text_size(UI.text.small).text_color(t.dim)
        .child(tr("bond-supervisor.panel.checking"))))
      // La vigilia exige el on/off global del supervisor (enabled:true) para ejecutarse.
      .when(Boolean(s) && !s.enabled, (el) => el.child(div().id("sup-vigilia-needs-enabled").text_size(UI.text.small).text_color(t.dim)
        .child(tr("bond-supervisor.vigilia.needs_enabled"))))
      .when(Boolean(v) && Boolean(s?.enabled) && !v.enabled, (el) => el.child(div().id("sup-vigilia-off").text_size(UI.text.small).text_color(t.dim)
        .child(tr("bond-supervisor.vigilia.off"))))
      .when(Boolean(v) && Boolean(s?.enabled) && v.enabled, (el) => el.child(v_flex().gap(2)
        .child(mono(div().id("sup-vigilia-runs").text_size(UI.text.small).text_color(t.muted)
          .child(tr("bond-supervisor.vigilia.runs", { last: v.last_run_at ? actionTime(v.last_run_at) : tr("bond-supervisor.vigilia.never"), next: v.next_run_at ? actionTime(v.next_run_at) : "—" }))))
        .child(div().id("sup-vigilia-night").text_size(UI.text.small).text_color(v.actions_in_night >= cap ? t.blocked : t.muted)
          .child(tr("bond-supervisor.vigilia.night", { count: v.actions_in_night, cap })))
        .when(v.skipped_runs.length > 0, (el) => el.children(v.skipped_runs.map((sk) => div().id(`sup-vigilia-skipped-${sk.run_id}`).text_size(UI.text.small).text_color(t.dim)
          .child(`${tr("bond-supervisor.vigilia.skipped", { run: sk.run_id })}${sk.reason ? ` (${sk.reason})` : ""}`)))))
      // El último digest del despertar (se conserva lo último cargado si GET falla).
      .child(this.renderDigest(t, mono))
      // La nota se pinta siempre (no gateada con yolo): aclara que la vigilia no lo necesita.
      .child(div().text_size(UI.text.tiny).text_color(t.dim)
        .child(tr("bond-supervisor.vigilia.note"))));
  }

  /** El último digest (campo digest de GET /supervisor/vigilia), a líneas. Las
   *  destructivas SEÑALADAS se pintan en rojo: en autónomo nunca se ejecutan. */
  renderDigest(t, mono) {
    const lines = digestLines(this.vigilia?.digest ?? null);
    return v_flex().id("sup-vigilia-digest").gap(2).p(8).rounded(UI.radius).border_1().border_color(t.border).bg(t.surface)
      .child(div().text_size(UI.text.tiny).font_semibold().text_color(t.dim).child(tr("bond-supervisor.vigilia.digest_title")))
      .when(lines.length === 0, (el) => el.child(div().id("sup-vigilia-digest-empty").text_size(UI.text.small).text_color(t.dim)
        .child(tr("bond-supervisor.vigilia.digest_empty"))))
      .children(lines.map((l, i) => div().id(`sup-digest-line-${i}`).text_size(UI.text.small).font_family(l.header ? UI.fontSans : UI.fontFamily)
        .font_semibold(l.header).text_color(l.flagged ? t.blocked : l.header ? t.muted : t.foreground)
        .child(l.flagged ? `⚠ ${l.text}` : l.text)));
  }

  /**
   * Propuestas pendientes con Aprobar/Rechazar: las decisiones van SIEMPRE delante, cada una
   * con su ticket, motivo, efecto, destino (la delegación: quién, con qué agente y con qué
   * encargo, visibles antes de aprobarla) y su vía de «Ir al ticket» (solo navegación: la
   * atiende bond-board). El histórico queda plegado tras su título (bajo demanda) y cada fila
   * dice su resultado (actionOutcome). Las destructivas llegan como propuestas 'pending' y se
   * MARCAN (bond-supervisor.destructive.label, borde rojo) tanto en la pendiente como en el
   * histórico; su única vía de ejecución es aprobarlas aquí en la cola (esa aprobación es la
   * confirmación humana), incluso con YOLO. Ni YOLO ni la vigilia las ejecutan solas.
   * Los errores parciales se dicen: con GET /supervisor/actions caído no se muestra «sin
   * propuestas» — el dato es desconocido, no cero.
   */
  renderActions(t, mono) {
    const pending = pendingActions(this.actions);
    const history = decidedActions(this.actions, 6);
    const smallBtn = (id, text, enabled, action, tip) => h_flex().id(id).flex_none().h(24).px(10).items_center().rounded(UI.radius)
      .text_size(12).font_semibold().border_1()
      .border_color(t.border).bg(t.surface).text_color(t.foreground)
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .when(!enabled, (el) => el.opacity(0.5))
      .when(enabled, (el) => el.cursor_pointer().hover((s2) => s2.bg(t.hover)).on_click((_e, cx) => action(cx)))
      .child(text);
    return v_flex().id("sup-actions").gap(6)
      .child(h_flex().items_center().gap(6)
        .child(div().flex_1().min_w(0).text_size(UI.text.small).font_semibold().text_color(t.foreground).child(tr("bond-supervisor.actions.title")))
        // Badge del panel: cuántas esperan tu decisión (la barra de título lleva su propio badge).
        .when(pending.length > 0, (el) => el.child(div().id("sup-pending-badge").flex_none().h(18).px(7).items_center().rounded(UI.radius)
          .bg(t.blocked).text_color(t.chrome).text_size(UI.text.tiny).font_semibold()
          .child(tr("bond-supervisor.actions.pending", { count: pending.length })))))
      .when(Boolean(this.actionsError), (el) => el.child(div().id("sup-actions-error").text_size(UI.text.small).text_color(t.blocked)
        .child(tr("bond-supervisor.actions.error", { error: String(this.actionsError) }))))
      // «Comprobando» antes de la primera carga: sin pendientes NO se dice todavía.
      .when(!this.actionsLoaded && !this.actionsError, (el) => el.child(div().id("sup-actions-checking").text_size(UI.text.small).text_color(t.dim)
        .child(tr("bond-supervisor.actions.checking"))))
      // «Cero» solo con la carga hecha y sin error: sin pendientes la vista sigue útil.
      .when(pending.length === 0 && !this.actionsError && this.actionsLoaded, (el) => el.child(div().id("sup-actions-empty").text_size(UI.text.small).text_color(t.dim)
        .child(tr("bond-supervisor.actions.empty_loaded"))))
      .children(pending.map((a) => v_flex().id(`sup-action-${a.id}`).gap(3).p(8).rounded(UI.radius).border_1()
        .border_color(a.destructive ? t.blocked : t.border).bg(t.surface)
        .child(h_flex().items_center().gap(6)
          .child(div().flex_none().px(6).h(18).items_center().rounded(UI.radius).bg(t.selected).text_size(UI.text.tiny).font_semibold()
            .child(`${actionKindLabel(a.kind)}${a.run_id ? ` · ${a.run_id}` : ""}`))
          .child(mono(div().flex_1().text_size(UI.text.tiny).text_color(t.dim)
            .child(a.created_at ? actionTime(a.created_at) : "")))
          .child(smallBtn(`sup-approve-${a.id}`, tr("bond-supervisor.actions.approve"), !this.busyAction, (cx) => this.decideAction(cx, a, true)))
          .child(smallBtn(`sup-reject-${a.id}`, tr("bond-supervisor.actions.reject"), !this.busyAction, (cx) => this.decideAction(cx, a, false))))
        // El ticket de la propuesta y su «Ir al ticket» (solo navegación: bond-board abre la
        // vista de ese ticket o dice que ya no existe; para volver al Supervisor se usa el
        // botón de la barra de título, que reutiliza la sesión viva).
        .child(h_flex().items_center().gap(6)
          .child(mono(div().id(`sup-action-ticket-${a.id}`).flex_1().min_w(0).truncate().text_size(UI.text.tiny).text_color(t.dim)
            .child(a.ticket_id ? tr("bond-supervisor.actions.ticket", { ticket: a.ticket_id }) : tr("bond-supervisor.actions.no_ticket"))))
          .when(Boolean(a.ticket_id), (el) => el.child(smallBtn(`sup-goto-${a.id}`, tr("bond-supervisor.actions.goto"), true,
            (cx) => this.gotoTicket(a),
            tr("bond-supervisor.actions.goto.tooltip")))))
        // Marcado visual de las destructivas (la aprobación de la cola es su confirmación).
        .when(Boolean(a.destructive), (el) => el.child(div().id(`sup-destructive-tag-${a.id}`).text_size(UI.text.tiny).font_semibold().text_color(t.blocked)
          .child(`⚠ ${destructiveLabel()}`)))
        // La delegación (Dockerless): quién, con qué agente y con qué encargo, ANTES de aprobar.
        .when(Boolean(a.delegation), (el) => el.child(div().id(`sup-delegate-${a.id}`).text_size(UI.text.small).text_color(t.foreground)
          .child(a.delegation)))
        .when(Boolean(a.reason), (el) => el.child(div().id(`sup-action-reason-${a.id}`).text_size(UI.text.small).text_color(t.muted).font_family(UI.fontSans)
          .child(a.reason)))))
      // El histórico queda plegado tras su título (bajo demanda); sus filas dicen el resultado
      // de cada decisión (actionOutcome: estado/agente/terminal, o el error del fallo).
      .child(this.sectionHeader(t, "sup-section-historial", "historial", tr("bond-supervisor.actions.history"), history.length > 0 ? String(history.length) : null))
      .when(this.expanded.historial && history.length > 0, (el) => el.child(v_flex().id("sup-history").gap(2)
        .children(history.map((a) => {
          const tone = stateColor(t, actionStatusTone(a.status));
          return h_flex().id(`sup-action-history-${a.id}`).items_center().gap(6).text_size(UI.text.tiny)
            .child(div().flex_none().w(74).text_color(tone).font_semibold().child(actionStatus(a.status)))
            .child(div().flex_none().text_color(t.muted).child(`${actionKindLabel(a.kind)} · ${a.run_id}`))
            // Las destructivas también quedan marcadas en el histórico.
            .when(Boolean(a.destructive), (el) => el.child(div().id(`sup-history-destructive-${a.id}`).flex_none().text_color(t.blocked).font_semibold()
              .child(destructiveWord())))
            .child(div().id(`sup-history-outcome-${a.id}`).flex_1().min_w(0).truncate().text_color(t.dim)
              .child(actionOutcome(a)))
            .child(mono(div().flex_none().text_color(t.dim)
              .child(a.executed_at ? actionTime(a.executed_at) : actionTime(a.created_at))));
        }))))
      .when(Boolean(this.settings?.yolo), (el) => el.child(div().id("sup-yolo-on").text_size(UI.text.small).text_color(t.blocked)
        .child(tr("bond-supervisor.actions.yolo_on"))))
      // Con YOLO las destructivas esperan igual: su aprobación en la cola es la confirmación.
      .when(Boolean(this.settings?.yolo) && pending.some((a) => a.destructive), (el) => el.child(div().id("sup-yolo-destructive-note").text_size(UI.text.small).text_color(t.blocked)
        .child(tr("bond-supervisor.actions.yolo_destructive"))));
  }

  /**
   * La sección «Factoría» — solo lectura: lo que se está trabajando (GET
   * /supervisor/status: runs en marcha con su flag supervisable, tickets activos y runs
   * atascados), un resumen del último digest de la vigilia (el digest completo se lee en
   * «Vigilia nocturna») y los informes del supervisor. Ninguna acción sale de aquí: las
   * decisiones siguen por la cola de propuestas.
   */
  renderFactoria(t, mono) {
    const f = this.factoria;
    const digest = digestLines(this.vigilia?.digest ?? null);
    const flagged = digest.filter((l) => l.flagged).length;
    const title = (id, text) => div().id(id).text_size(UI.text.tiny).font_semibold().text_color(t.dim).child(text);
    const supervisableTag = (ok) => div().flex_none().text_size(UI.text.tiny).text_color(ok ? t.dim : t.blocked)
      .child(ok ? tr("bond-supervisor.factoria.supervisable") : tr("bond-supervisor.factoria.not_supervisable"));
    return v_flex().id("sup-factoria").gap(4)
      .child(h_flex().items_center().gap(6)
        .child(div().flex_1().text_size(UI.text.small).font_semibold().text_color(t.foreground).child(tr("bond-supervisor.factoria.title")))
        .child(div().id("sup-factoria-readonly").text_size(UI.text.tiny).text_color(t.dim)
          .child(tr("bond-supervisor.factoria.readonly"))))
      .when(Boolean(this.factoriaError) && f === null, (el) => el.child(div().id("sup-factoria-error").text_size(UI.text.small).text_color(t.blocked)
        .child(tr("bond-supervisor.factoria.error", { error: String(this.factoriaError) }))))
      .when(!f, (el) => el.child(div().id("sup-factoria-checking").text_size(UI.text.small).text_color(t.dim)
        .child(tr("bond-supervisor.factoria.checking"))))
      .when(Boolean(f), (el) => el
        // Runs en marcha, con su flag supervisable (la vigilia solo toca mecánicamente los suyos).
        .child(title("sup-factoria-runs-title", tr("bond-supervisor.factoria.runs_title", { count: f.runs.length })))
        .when(f.runs.length === 0, (el2) => el2.child(div().id("sup-factoria-runs-empty").text_size(UI.text.small).text_color(t.dim)
          .child(tr("bond-supervisor.factoria.runs_empty"))))
        // Cada run lleva la clasificación de su espera (attention del orquestador: motivo +
        // siguiente paso). La UI solo la refleja: no reclasifica ni actúa desde aquí (la
        // sección sigue siendo solo lectura y la API la autoridad). Un run SIN attention
        // (respuesta anterior o sin clasificación) se pinta exactamente como hoy.
        .children(f.runs.map((r) => {
          const row = h_flex().id(`sup-factoria-run-${r.id}`).items_center().gap(6).text_size(UI.text.small)
            .child(mono(div().flex_none().text_color(t.muted).child(r.id)))
            .child(div().flex_none().text_color(t.dim).child(r.ticket_id))
            .child(div().flex_1().min_w(0).truncate().text_color(t.foreground)
              .child(`${r.state}${r.agent ? ` · ${r.agent}` : ""}`))
            .child(supervisableTag(r.supervisable));
          const att = attentionView(r.attention);
          if (!att) return row;
          const tone = att.color === "waiting" ? stateColor(t, "waiting") : t[att.color];
          return v_flex().id(`sup-factoria-run-${r.id}-att`).gap(1)
            .child(row)
            .child(v_flex().id(`sup-factoria-attention-${r.id}`).gap(1).pl(10)
              .child(div().id(`sup-factoria-attention-label-${r.id}`).text_size(UI.text.tiny).font_semibold().text_color(tone)
                .child(`⏸ ${att.label}${r.attention.reason ? `: ${r.attention.reason}` : ""}`))
              .child(div().id(`sup-factoria-next-${r.id}`).text_size(UI.text.tiny).font_family(UI.fontSans).text_color(t.dim)
                .child(att.nextStep)));
        }))
        // Tickets con al menos un run en marcha.
        .child(title("sup-factoria-tickets-title", tr("bond-supervisor.factoria.tickets_title", { count: f.tickets.length })))
        .when(f.tickets.length === 0, (el2) => el2.child(div().id("sup-factoria-tickets-empty").text_size(UI.text.small).text_color(t.dim)
          .child(tr("bond-supervisor.factoria.tickets_empty"))))
        .children(f.tickets.map((tk) => h_flex().id(`sup-factoria-ticket-${tk.id}`).items_center().gap(6).text_size(UI.text.small)
          .child(mono(div().flex_none().text_color(t.muted).child(tk.id)))
          .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(tk.title))
          .child(supervisableTag(tk.supervisable))))
        // Runs atascados (hallazgos de stuck.ts): el supervisor los señala y propone ayuda.
        .child(title("sup-factoria-stuck-title", tr("bond-supervisor.factoria.stuck_title", { count: f.stuck.length })))
        .when(f.stuck.length === 0, (el2) => el2.child(div().id("sup-factoria-stuck-empty").text_size(UI.text.small).text_color(t.dim)
          .child(tr("bond-supervisor.factoria.stuck_empty"))))
        .children(f.stuck.map((s) => div().id(`sup-factoria-stuck-${s.run_id}`).text_size(UI.text.small).text_color(t.blocked)
          .child(`⚠ ${s.run_id}${s.agent ? ` · ${s.agent}` : ""}${s.kind ? ` · ${s.kind}` : ""}${s.reason ? `: ${s.reason}` : ""}`)))
        // Resumen del último digest de la vigilia (el digest completo se lee en «Vigilia nocturna»).
        // Los informes son su propia sección (renderReports): el panel los pinta detrás y el
        // lateral los tiene plegados tras su título.
        .child(div().id("sup-factoria-digest").text_size(UI.text.small).text_color(t.dim)
          .child(digest.length === 0
            ? tr("bond-supervisor.factoria.digest_none")
            : tr("bond-supervisor.factoria.digest_summary", { count: digest.length, flagged: flagged > 0 ? tr("bond-supervisor.factoria.digest_flagged", { count: flagged }) : "" }))));
  }

  /**
   * Los informes que el supervisor guarda como artefactos (contrato P3): el índice
   * (GET /supervisor/reports, más recientes primero, máx 50) y el visor del body
   * (GET /supervisor/reports/<id> al pulsar una fila). Solo lectura: no hay acciones aquí.
   */
  renderReports(t, mono) {
    // Defensivo: los escenarios de test cortan init antes de los campos de los informes.
    const reports = Array.isArray(this.reports) ? this.reports : [];
    return v_flex().id("sup-reports").gap(3)
      .child(div().id("sup-reports-title").text_size(UI.text.tiny).font_semibold().text_color(t.dim)
        .child(tr("bond-supervisor.reports.title")))
      .when(Boolean(this.reportsError) && reports.length === 0, (el) => el.child(div().id("sup-reports-error").text_size(UI.text.small).text_color(t.blocked)
        .child(tr("bond-supervisor.reports.error", { error: String(this.reportsError) }))))
      .when(reports.length === 0 && !this.reportsError, (el) => el.child(div().id("sup-reports-empty").text_size(UI.text.small).text_color(t.dim)
        .child(tr("bond-supervisor.reports.empty"))))
      .children(reports.map((r) => {
        const open = Boolean(this.report && this.report.id === r.id);
        return h_flex().id(`sup-report-${r.id}`).items_center().gap(6).text_size(UI.text.small)
          .cursor_pointer().hover((s2) => s2.bg(t.hover))
          .on_click((_e, cx) => this.openReport(cx, r.id))
          .child(div().flex_1().min_w(0).truncate().text_color(open ? t.accent : t.foreground).child(r.title))
          .when(Boolean(r.scope), (el) => el.child(div().id(`sup-report-scope-${r.id}`).flex_none().text_size(UI.text.tiny).text_color(t.dim)
            .child(r.scope)))
          .child(mono(div().flex_none().text_size(UI.text.tiny).text_color(t.dim)
            .child(r.created_at ? actionTime(r.created_at) : "")))
          .child(div().flex_none().text_size(UI.text.tiny).text_color(t.dim)
            .child(this.reportLoading === r.id ? "…" : open ? "▾" : "▸"));
      }))
      .when(Boolean(this.reportError), (el) => el.child(div().id("sup-report-load-error").text_size(UI.text.small).text_color(t.blocked)
        .child(tr("bond-supervisor.reports.error", { error: String(this.reportError) }))))
      // El visor: el body markdown del informe abierto (texto tal cual; markdown simple).
      .when(Boolean(this.report), (el) => el.child(v_flex().id("sup-report-body").gap(2).p(8).rounded(UI.radius).border_1().border_color(t.border).bg(t.surface)
        .child(h_flex().items_center().gap(6)
          .child(div().flex_1().min_w(0).text_size(UI.text.small).font_semibold().child(String(this.report.title ?? "")))
          .child(div().id("sup-report-close").flex_none().text_size(UI.text.tiny).text_color(t.muted).cursor_pointer()
            .hover((s2) => s2.text_color(t.foreground))
            .on_click((_e, cx) => { this.report = null; this.reportError = null; cx.notify(); })
            .child(tr("bond-supervisor.reports.close"))))
        .child(mono(div().text_size(UI.text.small).text_color(t.foreground)
          .child(String(this.report.body ?? ""))))));
  }
}