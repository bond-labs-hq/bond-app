// P3 del port del supervisor (plan 2026-12-18-port-supervisor-bond-app-org): el rediseño
// supervisor-de-la-factoria adaptado a los mods del org (referencia legacy: 3382360 consola
// central, 78fecd7 lateral decisiones/estado, bea6bd0 espera por run, d47eb8a delegados
// Dockerless — adaptados, no copiados: i18n es/en, patrón de tests del org).
//
// - conversar con el supervisor desde la consola central: la vista «sidebar» (stack
//   «agents-body» del layout, alternando con Agentes), la señal de apertura
//   «bond.supervisor.open» (una sola vez por valor), la colocación sin éxito ficticio
//   (terminal.keep, nunca show/peek) y «← Volver» (restoreSteps).
// - decisiones y estado de la factoría en el lateral: resumen compacto («?» honesto),
//   propuestas con ticket y «Ir al ticket» (señal «bond.supervisor.goto», la atiende
//   bond-board), histórico plegado con el resultado de cada decisión y la espera de cada
//   run (attention del orquestador: motivo y siguiente paso, sin reclasificar ni actuar).
// - delegados Dockerless: la delegación (agente y encargo) visible antes de aprobarla y el
//   delegado abierto en el espacio del ticket (bond-agents ya lo reconcilea: se fija aquí).
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { enT } from './i18n-en.ts';
import { loadView } from './mod-handlers.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const modsDir = path.join(repoRoot, 'defaults', 'mods');

// bond-app: the app under test: $BOND_APP_BIN, else this checkout's debug build, else `bond-app` on PATH.
const BOND_APP = process.env.BOND_APP_BIN
  || (fs.existsSync(path.join(repoRoot, 'target', 'debug', 'bond-app')) ? path.join(repoRoot, 'target', 'debug', 'bond-app') : 'bond-app');

function hasHerdrApp(): boolean {
  try {
    execFileSync(BOND_APP, ['--version'], { stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let m: any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let board: any;

describe('bond-supervisor model: abrir la sesión desde la consola central (openPlan y compañía)', () => {
  before(async () => {
    m = await import(path.join(modsDir, 'bond-supervisor', 'model.js'));
    m.setTranslator(enT);
  });

  it('sessionReady: solo running con su terminal conocido', () => {
    assert.strictEqual(m.sessionReady({ status: 'running', terminal: 'supervisor' }), true);
    assert.strictEqual(m.sessionReady({ status: 'starting', terminal: 'supervisor' }), false);
    assert.strictEqual(m.sessionReady({ status: 'running', terminal: '  ' }), false, 'terminal en blanco: no');
    assert.strictEqual(m.sessionReady({ status: 'running' }), false);
    assert.strictEqual(m.sessionReady(null), false);
  });

  it('openPlan: reutilizar la viva, iniciar bajo demanda, desactivado sin POST y ocupado sin duplicar', () => {
    assert.deepStrictEqual(m.openPlan({ busy: true }), { action: 'ignore' }, 'el doble clic con una apertura en vuelo no duplica');
    assert.deepStrictEqual(m.openPlan({ settings: { enabled: false }, session: null }), { action: 'disabled' }, 'desactivado: no se inicia (ni POST)');
    assert.deepStrictEqual(m.openPlan({ settings: { enabled: true }, session: { status: 'running', terminal: 'supervisor' } }), { action: 'place' }, 'la sesión viva se reutiliza: solo colocar');
    assert.deepStrictEqual(m.openPlan({ settings: { enabled: true }, session: { status: 'stopped' } }), { action: 'start' });
    assert.deepStrictEqual(m.openPlan({ settings: { enabled: true }, session: { status: 'starting', terminal: null } }), { action: 'start' }, 'arranque pendiente: POST idempotente');
    assert.deepStrictEqual(m.openPlan({ settings: null, session: null }), { action: 'start' }, 'sin ajustes cargados aún: se intenta (el error llegará con su guía)');
    assert.deepStrictEqual(m.openPlan(), { action: 'start' }, 'sin contexto: arranque bajo demanda');
  });

  it('placeAllowed: el terminal solo se coloca con la sesión lista y sin cambio de vista (sin éxito ficticio)', () => {
    const ready = { status: 'running', terminal: 'supervisor' };
    assert.strictEqual(m.placeAllowed({ session: ready, shown: true }), true);
    assert.strictEqual(m.placeAllowed({ session: { status: 'starting', terminal: 'supervisor' }, shown: true }), false, 'arrancando: todavía no hay terminal que colocar');
    assert.strictEqual(m.placeAllowed({ session: { status: 'running', terminal: null }, shown: true }), false, 'sin terminal: nunca se anuncia éxito');
    assert.strictEqual(m.placeAllowed({ session: ready, shown: false }), false, 'cambiar de vista prevalece: el panel ya no está activo');
    assert.strictEqual(m.placeAllowed({ session: ready, shown: true, viewSwitched: true }), false, 'seleccionar otro ticket durante el arranque prevalece');
  });

  it('openReferenceTicket: la referencia de cambio de vista es la selección al pulsar', () => {
    assert.strictEqual(m.openReferenceTicket({ ticket: 't-x' }, 't-y'), 't-x', 'capturada al pulsar: un ticket elegido después también es cambio de vista');
    assert.strictEqual(m.openReferenceTicket({ ticket: null }, 't-y'), null, 'desde kanban: la referencia es «nada»');
    assert.strictEqual(m.openReferenceTicket(null, 't-y'), 't-y', 'sin captura (botón): la selección actual');
    assert.strictEqual(m.openReferenceTicket({}, 't-y'), 't-y', 'captura sin ticket: la selección actual');
    assert.strictEqual(m.openReferenceTicket(null, null), null);
  });

  it('restoreSteps: «← Volver» restaura tamaños, espacio y panel — sin cerrar nada', async () => {
    const { restoreSteps } = await import(path.join(modsDir, 'bond-board', 'model.js'));
    assert.deepStrictEqual(restoreSteps(null), [], 'sin captura: no se toca nada');
    assert.deepStrictEqual(restoreSteps('basura'), []);
    // Desde kanban (consola oculta, tablero con peso): volver a ocultar y devolver el peso.
    assert.deepStrictEqual(restoreSteps({ consoleShown: false, board: { weight: 3 } }), [
      { cmd: 'layout.select', args: { stack: 'agents-body', child: 'agents-panel' } },
      { cmd: 'layout.hide', args: { id: 'console' } },
      { cmd: 'layout.resize', args: { id: 'board', weight: 3 } },
    ]);
    // Desde un ticket (consola visible, tablero en 38 px): el tablero crece y se vuelven al
    // espacio y al panel previos.
    assert.deepStrictEqual(restoreSteps({ consoleShown: true, board: { px: 38 }, space: 'sp-1', pane: 'p-9' }), [
      { cmd: 'layout.select', args: { stack: 'agents-body', child: 'agents-panel' } },
      { cmd: 'layout.show', args: { id: 'console' } },
      { cmd: 'layout.resize', args: { id: 'board', px: 38 } },
      { cmd: 'space.select', args: { id: 'sp-1' } },
      { cmd: 'pane.focus', args: { pane: 'p-9' } },
    ]);
    for (const step of restoreSteps({ consoleShown: false, board: { px: 38 }, space: 'sp-1', pane: 'p-9' })) {
      assert.ok(!/kill|close/.test(step.cmd), `${step.cmd} no cierra nada`);
    }
    assert.deepStrictEqual(restoreSteps({ consoleShown: true, board: null }), [
      { cmd: 'layout.select', args: { stack: 'agents-body', child: 'agents-panel' } },
      { cmd: 'layout.show', args: { id: 'console' } },
    ]);
    assert.deepStrictEqual(restoreSteps({ consoleShown: true, board: null, space: 7, pane: {} }), [
      { cmd: 'layout.select', args: { stack: 'agents-body', child: 'agents-panel' } },
      { cmd: 'layout.show', args: { id: 'console' } },
    ], 'espacio/panel con basura: se ignoran');
  });
});

describe('bond-supervisor model: decisiones y estado de la factoría en el lateral', () => {
  before(async () => {
    m = await import(path.join(modsDir, 'bond-supervisor', 'model.js'));
    m.setTranslator(enT);
  });

  it('cada propuesta lleva su ticket (saneado: basura → cadena vacía, sin romper la cola)', () => {
    assert.strictEqual(m.normalizeAction({ id: 'a', kind: 'nudge', run_id: 'r', ticket_id: 't-x' }).ticket_id, 't-x');
    assert.strictEqual(m.normalizeAction({ id: 'a', kind: 'nudge' }).ticket_id, '', 'ausente: sin ticket que ofrecer');
    assert.strictEqual(m.normalizeAction({ id: 'a', kind: 'nudge', ticket_id: 7 }).ticket_id, '');
    assert.strictEqual(m.normalizeAction({ id: 'a', kind: 'nudge', ticket_id: null }).ticket_id, '');
  });

  it('la delegación Dockerless muestra agente y encargo antes de aprobarla', () => {
    const a = m.normalizeAction({ id: 'd1', kind: 'delegate', params: { name: 'codex-diseno', agent: 'codex', message: 'Revisa el diseño' } });
    assert.strictEqual(a.delegation, 'codex-diseno · codex · Revisa el diseño');
    assert.strictEqual(m.actionKindLabel('delegate'), 'Delegate in the ticket');
    // Sin params completos no se inventa la delegación.
    assert.strictEqual(m.normalizeAction({ id: 'd2', kind: 'delegate', params: { name: 'x' } }).delegation, undefined);
    assert.strictEqual(m.normalizeAction({ id: 'd3', kind: 'nudge', params: { name: 'x', agent: 'y', message: 'z' } }).delegation, undefined);
  });

  it('el resultado de cada decisión se dice (ejecutada con detalle, fallida con su error, rechazada)', () => {
    assert.strictEqual(m.actionOutcome({ status: 'pending' }), '', 'pendiente: todavía sin resultado');
    assert.strictEqual(m.actionOutcome({ status: 'rejected' }), 'It will not run.');
    assert.strictEqual(m.actionOutcome({ status: 'failed', result: { error: 'el run ya no existe' } }), 'Failure: el run ya no existe');
    assert.strictEqual(m.actionOutcome({ status: 'failed' }), 'Failure: the orchestrator left no detail.', 'sin detalle: honesto, no inventado');
    assert.strictEqual(m.actionOutcome({ status: 'executed', result: { state: 'waiting', agent: 'pi' } }), 'Result: state: waiting · agent: pi');
    assert.strictEqual(m.actionOutcome({ status: 'executed' }), 'Executed (no orchestrator detail).');
    assert.strictEqual(m.actionOutcome(null), '');
  });

  it('el resumen compacto no confunde «cero» con «no se sabe»', () => {
    const f = { runs: [{}, {}], tickets: [], stuck: [{}] };
    const known = m.compactSummary({ pendingCount: 0, actionsError: null, factoria: f, factoriaError: null });
    assert.deepStrictEqual([known.pendingUnknown, known.pendingCount, known.factoryUnknown, known.runs, known.stuck], [false, 0, false, 2, 1]);
    const redCaida = m.compactSummary({ pendingCount: 2, actionsError: 'fetch failed', factoria: f, factoriaError: null });
    assert.strictEqual(redCaida.pendingUnknown, true, 'con GET /actions caído, los pendientes son desconocidos');
    assert.strictEqual(redCaida.pendingCount, null);
    assert.strictEqual(redCaida.factoryUnknown, false, 'el fallo de acciones no contamina la factoría');
    const sinCargar = m.compactSummary({ pendingCount: null, actionsError: null, factoria: null, factoriaError: null });
    assert.strictEqual(sinCargar.pendingUnknown, true, 'antes de la primera carga, «no se sabe»');
    assert.strictEqual(sinCargar.factoryUnknown, true);
    const factoriaCaida = m.compactSummary({ pendingCount: 0, actionsError: null, factoria: f, factoriaError: 'HTTP 500' });
    assert.strictEqual(factoriaCaida.factoryUnknown, true, 'status caído: factoría desconocida');
    assert.strictEqual(factoriaCaida.pendingUnknown, false);
  });

  it('el digest renderiza sus escalares legibles («clave: valor», horas ISO en hora local)', () => {
    // El digest del orquestador (GET /supervisor/vigilia) trae generated_at/trigger como
    // escalares: antes se volcaban crudos (un ISO timestamp suelto); ahora se leen con su
    // clave y la hora sale corta — mismo contenido que muestra el orquestador.
    const lines = m.digestLines({ generated_at: '2026-12-18T03:00:00Z', trigger: 'auto', notes: ['todo en verde'] });
    assert.ok(lines.some((l: { text: string }) => l.text === `generated_at: ${m.actionTime('2026-12-18T03:00:00Z')}`), 'el ISO sale legible con su clave');
    assert.ok(lines.some((l: { text: string }) => l.text === 'trigger: auto'), 'el escalar viaja con su clave');
    assert.ok(lines.some((l: { header: boolean; text: string }) => l.header && l.text === 'notes'), 'las listas siguen con su clave de encabezado');
    assert.ok(lines.some((l: { text: string }) => l.text === 'todo en verde'));
    // Un escalar vacío no pinta línea; las señalizadas siguen marcadas.
    assert.deepStrictEqual(m.digestLines({ nota: '' }), []);
    assert.ok(m.digestLines({ flagged_destructive: 'r-2: borrar' }).some((l: { flagged: boolean }) => l.flagged));
  });
});

describe('bond-supervisor model: la espera de cada run (attention del orquestador)', () => {
  before(async () => {
    m = await import(path.join(modsDir, 'bond-supervisor', 'model.js'));
    m.setTranslator(enT);
  });

  it('el attention se sanea por kind del contrato (human|scheduled|mechanical|unknown|none; basura fuera)', () => {
    for (const kind of ['human', 'scheduled', 'mechanical', 'unknown', 'none']) {
      assert.deepStrictEqual(m.normalizeAttention({ kind, reason: '  Gru pregunta algo  ' }), { kind, reason: 'Gru pregunta algo' });
    }
    assert.strictEqual(m.normalizeAttention({ kind: 'weird', reason: 'x' }), null, 'kind desconocida: sin clasificación');
    assert.strictEqual(m.normalizeAttention({ reason: 'x' }), null, 'sin kind: sin clasificación');
    assert.strictEqual(m.normalizeAttention(null), null);
    assert.strictEqual(m.normalizeAttention('human'), null);
    assert.strictEqual(m.normalizeAttention({ kind: 'human' }).reason, '', 'reason ausente: texto vacío');
    assert.strictEqual(m.normalizeAttention({ kind: 'human', reason: 7 }).reason, '');
    assert.deepStrictEqual([...m.ATTENTION_KINDS], ['human', 'scheduled', 'mechanical', 'unknown', 'none'], 'los kinds del contrato');
  });

  it('normalizeSupervisorStatus lleva el attention de cada run (sin él, el comportamiento de hoy)', () => {
    const s = m.normalizeSupervisorStatus({ runs: [
      { id: 'r-a', state: 'waiting', attention: { kind: 'human', reason: 'Gru pregunta' } },
      { id: 'r-b', state: 'waiting' },
      { id: 'r-c', attention: { kind: 'x' } },
      { id: 'r-d', attention: { kind: 'none' } },
    ] });
    assert.deepStrictEqual(s.runs[0].attention, { kind: 'human', reason: 'Gru pregunta' });
    assert.strictEqual(s.runs[1].attention, null, 'respuesta anterior (run sin attention): sin clasificación');
    assert.strictEqual(s.runs[2].attention, null, 'kind inválida: sin clasificación');
    assert.strictEqual(s.runs[3].attention.kind, 'none', 'none viaja tal cual (actividad normal)');
  });

  it('cada kind dice su motivo y su siguiente paso (por el catálogo); none y sin clasificación no pintan nada', () => {
    assert.strictEqual(m.attentionView(null), null, 'sin atención: nada nuevo (compatibilidad)');
    assert.strictEqual(m.attentionView({ kind: 'none', reason: '' }), null, 'actividad normal: como hoy');
    const human = m.attentionView({ kind: 'human', reason: 'x' });
    assert.match(human.label, /Waiting for a person/);
    assert.match(human.nextStep, /neither an automatic message nor a direct request reactivates it/);
    const scheduled = m.attentionView({ kind: 'scheduled', reason: '' });
    assert.match(scheduled.label, /Scheduled resume/);
    assert.match(scheduled.nextStep, /nothing intervenes before/);
    const mechanical = m.attentionView({ kind: 'mechanical', reason: '' });
    assert.match(mechanical.label, /Mechanical incident/);
    assert.match(mechanical.nextStep, /existing guards/);
    const unknown = m.attentionView({ kind: 'unknown', reason: '' });
    assert.match(unknown.label, /Uncertain cause/);
    assert.match(unknown.nextStep, /without a confirmed mechanical cause there is no automation/);
  });

  it('el conteo de esperas para la nota plegada cuenta solo las que se reflejan', () => {
    const runs = [
      { attention: { kind: 'human', reason: 'x' } },
      { attention: { kind: 'scheduled', reason: '' } },
      { attention: { kind: 'none' } },
      { attention: null },
      null,
    ];
    assert.strictEqual(m.attentionWaits(runs), 2, 'human y scheduled cuentan; none, sin atención y basura no');
    assert.strictEqual(m.attentionWaits('basura'), 0);
    assert.strictEqual(m.attentionWaits(undefined), 0);
  });
});

describe('bond-board model: «ir al ticket» del Supervisor (gotoResolution)', () => {
  before(async () => {
    board = await import(path.join(modsDir, 'bond-board', 'model.js'));
  });

  it('el ticket se abre, se dice que ya no existe o no se comprueba — sin cambiarse a otro', () => {
    assert.strictEqual(board.gotoResolution(true, ['t-a', 't-b'], 't-a'), 'open');
    assert.strictEqual(board.gotoResolution(true, ['t-a'], 't-z'), 'missing', 'ticket que ya no existe: se indica');
    assert.strictEqual(board.gotoResolution(false, ['t-a'], 't-a'), 'unknown', 'sin carga no se dice «ya no existe»: no se sabe');
    assert.strictEqual(board.gotoResolution(true, [], 't-a'), 'missing');
    assert.strictEqual(board.gotoResolution(true, ['t-a'], null), 'missing');
  });
});

describe('el layout bond: el lateral alternante Agentes/Supervisor (stack agents-body)', () => {
  it('«agents» es una columna con el stack; empieza en Agentes y el supervisor vive en sidebar', () => {
    const layout = JSON.parse(fs.readFileSync(path.join(repoRoot, 'defaults', 'layouts', 'bond.json'), 'utf8'));
    const find = (n: { id?: string; children?: unknown[] }, id: string): Record<string, any> | null => {
      if (n.id === id) return n as never;
      for (const c of n.children ?? []) {
        const f = find(c as never, id);
        if (f) return f;
      }
      return null;
    };
    const agents = find(layout, 'agents');
    assert.strictEqual(agents.type, 'column');
    assert.strictEqual(agents.size.px, 240);
    assert.ok(Number(agents.min) >= 160 && Number(agents.max) <= 420, 'mismos límites que el bloque anterior');
    const stack = find(layout, 'agents-body');
    assert.strictEqual(stack.type, 'stack');
    assert.strictEqual(stack.active, 'agents-panel', 'el lateral empieza en Agentes');
    assert.deepStrictEqual(stack.children.map((c: { id: string }) => c.id), ['agents-panel', 'supervisor-panel']);
    assert.deepStrictEqual(find(layout, 'agents-panel').content, { mod: 'bond-agents' });
    assert.deepStrictEqual(find(layout, 'supervisor-panel').content, { mod: 'bond-supervisor', props: { view: 'sidebar' } });
  });
});

describe('bond-titlebar: captureReturnState captura la disposición previa sin cerrar nada', () => {
  // La función es pura y autónoma (no importa herdr): se carga del fuente como el resto
  // de helpers exportados (mismo patrón que mods.test.ts con withAppearance).
  const bar = fs.readFileSync(path.join(modsDir, 'bond-titlebar', 'main.js'), 'utf8');
  const fnSrc = /export function captureReturnState\([^)]*\) \{[\s\S]*?\n\}/.source;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const capture: any = new Function(`${new RegExp(fnSrc).exec(bar)![0].replace('export ', '')}; return captureReturnState;`)();

  it('consola, tablero, selección, espacio y panel previos — con supuestos defensivos', () => {
    const tree = {
      id: 'root', type: 'column', children: [
        { id: 'body', type: 'row', children: [
          { id: 'work', type: 'column', children: [
            { id: 'board', type: 'block', size: { weight: 3 } },
            { id: 'console', type: 'column', hidden: true },
          ] },
          { id: 'agents', type: 'column' },
        ] },
      ],
    };
    const kanban = capture(tree, null, null);
    assert.strictEqual(kanban.consoleShown, false, 'la consola oculta se recuerda oculta');
    assert.deepStrictEqual(kanban.board, { weight: 3 }, 'el tamaño del tablero se captura tal cual');
    assert.strictEqual(kanban.ticket, null);
    const session = capture(tree, 't-run', 'r-run', { space: 'sp-1', pane: 'p-9', terminal: 'bond-r-run/t1' });
    assert.strictEqual(session.ticket, 't-run');
    assert.strictEqual(session.run, 'r-run');
    assert.strictEqual(session.space, 'sp-1', 'el espacio previo se captura para restaurarlo');
    assert.strictEqual(session.pane, 'p-9', 'y el panel previo (el terminal anterior)');
    assert.ok(typeof session.at === 'number', 'la captura lleva su timestamp');
    assert.strictEqual(capture(null, undefined, undefined).consoleShown, true);
    assert.strictEqual(capture({}, 't', 'r').board, null);
    assert.strictEqual(capture(tree, null, null, null).space, null, 'sin foco: sin espacio ni panel');
    assert.strictEqual(capture(tree, null, null, { space: 3, pane: null }).space, null, 'basura en focused(): fuera');
  });
});

describe('el cableado del rediseño en los mods (fuentes)', () => {
  const supSrc = fs.readFileSync(path.join(modsDir, 'bond-supervisor', 'main.js'), 'utf8');
  const barSrc = fs.readFileSync(path.join(modsDir, 'bond-titlebar', 'main.js'), 'utf8');
  const boardSrc = fs.readFileSync(path.join(modsDir, 'bond-board', 'main.js'), 'utf8');
  const agentsSrc = fs.readFileSync(path.join(modsDir, 'bond-agents', 'main.js'), 'utf8');

  it('la señal de apertura se atiende una sola vez por valor, también si el mod se montó después del clic', () => {
    assert.match(supSrc, /shared\(OPEN_KEY\)/);
    assert.match(supSrc, /setShared\(OPEN_HANDLED_KEY, sig\)/, 'la señal se reclama antes de procesar: refresco y timer la atienden una sola vez');
    assert.match(supSrc, /this\.handleOpenSignal\(cx\);\n      await this\.refreshActions/, 'si el mod se montó después del clic, el primer refresco atiende la señal pendiente');
    assert.match(supSrc, /openReferenceTicket\(shared\(RETURN_KEY\), shared\(SELECTED_TICKET_KEY\)\)/, 'la referencia de cambio de vista es la selección al pulsar');
    assert.match(supSrc, /openPlan\(\{ settings: this\.settings, session: this\.session, busy: this\.busy \}\)/, 'reutilizar/iniciar/desactivado es una decisión pura');
    assert.match(supSrc, /placeAllowed\(\{ session: this\.session, shown: this\.supervisorShown\(\), viewSwitched: this\.viewSwitched\(\) \}\)/, 'colocar solo con la sesión lista y la vista intacta');
    assert.match(supSrc, /if \(this\.awaitingOpen && sessionReady\(this\.session\)\)/, 'un arranque pendiente se coloca una sola vez al quedar listo');
    assert.ok(!/anchorSession/.test(supSrc), 'el anclaje antiguo con éxito incondicional desapareció');
    assert.ok(!/terminal\.show|terminal\.peek/.test(supSrc), 'ni sustitución de panel ni overlay: la colocación pasa por openSessionSteps (terminal.keep)');
    assert.match(supSrc, /setShared\(RELOAD_KEY/, 'el mod sigue su ciclo de refresco');
  });

  it('«← Volver» restaura la disposición capturada, la consume y dice cuando el destino desapareció', () => {
    assert.match(boardSrc, /restoreSteps\(ret\)/);
    assert.match(boardSrc, /setShared\(RETURN_KEY, null\)/, 'la captura se consume al volver');
    assert.match(boardSrc, /tr\("bond-supervisor\.toast\.back_space_gone"\)/, 'espacio desaparecido: se ofrece la vuelta al tablero');
    assert.match(boardSrc, /tr\("bond-supervisor\.toast\.back_ticket_gone"\)/, 'ticket desaparecido: se dice, sin cambiarse a otro');
    assert.match(supSrc, /setShared\("bond\.supervisor\.back", origin\.at\)/);
    assert.match(barSrc, /setShared\("bond\.supervisor\.back", origin\.at\)/);
    assert.match(barSrc, /setShared\("bond\.supervisor\.return", captureReturnState\(/, 'la barra captura al pulsar');
  });

  it('el lateral pone el resumen y las decisiones delante; lo secundario nace plegado', () => {
    const side = supSrc.slice(supSrc.indexOf('  renderSidebar() {'), supSrc.indexOf('  renderSettings() {'));
    assert.ok(side.length > 0, 'renderSidebar existe');
    const iSum = side.indexOf('this.renderSummary(t)');
    const iAct = side.indexOf('this.renderActions(t, mono)');
    const iVig = side.indexOf('this.sectionHeader(t, "sup-section-vigilia"');
    const iFac = side.indexOf('this.sectionHeader(t, "sup-section-factoria"');
    const iInf = side.indexOf('this.sectionHeader(t, "sup-section-informes"');
    assert.ok(iSum > -1 && iAct > iSum, 'el resumen va antes de las decisiones');
    assert.ok(iVig > iAct && iFac > iVig && iInf > iFac, 'vigilia, factoría e informes van detrás, plegados');
    assert.match(supSrc, /this\.expanded = \{ historial: false, vigilia: false, factoria: false, informes: false \};/, 'las secundarias nacen plegadas');
    assert.match(supSrc, /this\.sectionHeader\(t, "sup-section-historial", "historial"/, 'el histórico también se pide (dentro de las propuestas)');
    assert.match(supSrc, /this\.expanded\.historial && history\.length > 0/, 'su contenido solo pinta al pedirlo');
    assert.match(supSrc, /!this\.actionsLoaded && !this\.actionsError/, 'antes de la primera carga: «comprobando», no «sin pendientes»');
    assert.match(supSrc, /pending\.length === 0 && !this\.actionsError && this\.actionsLoaded/, '«sin propuestas» solo con carga buena y sin error');
  });

  it('cada propuesta dice su ticket y ofrece «Ir al ticket» — solo navegación, sin API ni aprobaciones', () => {
    assert.match(supSrc, /id\(`sup-action-ticket-\$\{a\.id\}`\)/, 'el ticket de la propuesta es visible');
    assert.match(supSrc, /tr\("bond-supervisor\.actions\.ticket", \{ ticket: a\.ticket_id \}\)/);
    assert.match(supSrc, /smallBtn\(`sup-goto-\$\{a\.id\}`, tr\("bond-supervisor\.actions\.goto"\)/);
    assert.match(supSrc, /tr\("bond-supervisor\.actions\.goto\.tooltip"\)/, 'el tooltip (solo navegación) sale del catálogo');
    const goto = supSrc.slice(supSrc.indexOf('  gotoTicket(a) {'), supSrc.indexOf('  /** Abrir/cerrar una sección'));
    assert.ok(goto.length > 0, 'el método gotoTicket existe');
    assert.ok(!goto.includes('api('), 'ir al ticket no llama a la API: solo la señal shared');
    assert.match(goto, /setShared\(GOTO_KEY, \{ ticket, at: Date\.now\(\) \}\)/, 'un timestamp por pulsación (el doble clic se deduplica al otro lado)');
    assert.match(goto, /tr\("bond-supervisor\.actions\.goto\.no_ticket_title"\)/, 'sin ticket: se dice, no se abre nada');
    // La delegación (agente y encargo) se pinta ANTES de aprobarla.
    assert.match(supSrc, /id\(`sup-delegate-\$\{a\.id\}`\)/);
  });

  it('bond-board atiende «ir al ticket» una sola vez por valor y sin cambiar a otro ticket', () => {
    assert.match(boardSrc, /const GOTO_KEY = "bond\.supervisor\.goto";/);
    assert.match(boardSrc, /setShared\(GOTO_HANDLED_KEY, goto\)/, 'la señal se reclama antes de procesar (doble clic no duplica)');
    assert.match(boardSrc, /tr\("bond-board\.goto\.missing_title"\)/, 'ticket que ya no existe: se indica…');
    assert.match(boardSrc, /tr\("bond-board\.goto\.missing_body", \{ id \}\)/, '…sin cambiarse a otro');
    assert.match(boardSrc, /tr\("bond-board\.goto\.unchecked_title"\)/, 'sin carga (red caída): «no se pudo comprobar»');
    assert.match(boardSrc, /this\.selectCard\(card, cx\)/, 'ticket existente: la navegación normal del tablero');
    const handler = boardSrc.slice(boardSrc.indexOf('  handleGotoTicket(ticketId, cx) {'), boardSrc.indexOf('  checkSetup(cx) {'));
    assert.ok(handler.length > 0 && handler.length < 1200, 'el manejador existe y es el método completo');
    assert.ok(!/api\(|approve|reject/.test(handler), 'abrir un ticket no aprueba ni envía nada');
  });

  it('el lateral refleja el motivo y el siguiente paso de la espera; un run sin attention queda como hoy', () => {
    assert.match(supSrc, /attentionView\(r\.attention\)/, 'la presentación sale del modelo (no se duplica en la vista)');
    assert.match(supSrc, /id\(`sup-factoria-attention-\$\{r\.id\}`\)/, 'bloque de la espera por run');
    assert.match(supSrc, /id\(`sup-factoria-next-\$\{r\.id\}`\)/);
    assert.match(supSrc, /att\.nextStep/, 'el siguiente paso correspondiente se muestra');
    assert.match(supSrc, /if \(!att\) return row;/, 'run sin clasificación: exactamente la fila de hoy');
    // La nota de la sección plegada dice cuántas esperas hay sin abrirla.
    assert.match(supSrc, /attentionWaits\(this\.factoria\.runs\)/);
    assert.match(supSrc, /tr\("bond-supervisor\.note\.runs_waits"/);
  });

  it('la espera no dispara nada: la sección Factoría sigue solo lectura (sin automatización por defecto)', () => {
    const fac = supSrc.slice(supSrc.indexOf('  renderFactoria(t, mono) {'), supSrc.indexOf('  /**\n   * Los informes'));
    assert.ok(fac.length > 0, 'renderFactoria existe');
    assert.ok(!/on_click/.test(fac), 'ningún clic sale de la sección factoría');
    assert.ok(!/api\(/.test(fac), 'ni lecturas nuevas ni acciones: solo pinta lo ya cargado');
    assert.match(supSrc, /cx\.timer\.every\(POLL_MS/, 'el refresco periódico reconsultar el estado (la API es la autoridad)');
    assert.ok(!/attention[^;]*approve|approve[^;]*attention/.test(supSrc), 'ningún attention termina en aprobar nada');
  });

  it('los delegados Dockerless se abren en el espacio del ticket (bond-agents)', () => {
    // Un delegado sin panel (dirección pelada de un run Dockerless) se abre en el espacio
    // del run —nunca en el espacio activo, que puede ser el del supervisor—: focusAgent lo
    // enruta al reconcileLocalRun, que da su pestaña en el espacio del ticket (y lo crea si
    // falta). El reconciler local ya está probado en local-run-space.test.ts.
    assert.match(agentsSrc, /if \(!addr\.includes\("\/"\) && isLocalRun\(target\)\) \{\s*this\.setHidden\(addr, false\);[\s\S]*?this\.reconcileLocalRun\(target, \[addr\]\);/);
    assert.match(agentsSrc, /reconcileLocalRun\(targetRun, agentAddrs\)/, 'el refresco mantiene los agentes del run como pestañas de su espacio');
  });

  it('todo el texto nuevo pasa por los catálogos es/en (sin cadenas duras en lo portado)', () => {
    const read = (ns: string, lang: string) => JSON.parse(fs.readFileSync(path.join(repoRoot, 'defaults', 'i18n', lang, `${ns}.json`), 'utf8'));
    for (const ns of ['bond-supervisor', 'bond-titlebar', 'bond-board']) {
      const es = read(ns, 'es');
      const en = read(ns, 'en');
      assert.deepStrictEqual(Object.keys(es).sort(), Object.keys(en).sort(), `${ns}: mismo conjunto de claves en es y en`);
    }
    const esSup = read('bond-supervisor', 'es');
    for (const k of [
      'sidebar.back_board', 'sidebar.back_ticket', 'summary.pending_unknown', 'actions.goto', 'actions.goto.tooltip', 'kind.delegate',
      'note.runs_waits', 'outcome.executed', 'attention.human.label', 'attention.unknown.next',
      'toast.session_console', 'toast.not_running', 'actions.checking', 'actions.empty_loaded',
    ]) assert.ok(esSup[k], `es: bond-supervisor.${k}`);
    assert.ok(read('bond-titlebar', 'es')['agents.tooltip']);
    for (const k of ['goto.unchecked_title', 'goto.missing_title', 'goto.missing_body']) assert.ok(read('bond-board', 'es')[k], `es: bond-board.${k}`);
  });
});

describe('el lateral del supervisor (herdr-app check)', { skip: !hasHerdrApp() && 'bond-app not installed' }, () => {
  let scratch: string;

  before(() => {
    scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'bond-supervisor-p3-'));
  });
  after(() => {
    fs.rmSync(scratch, { recursive: true, force: true });
  });

  const check = (dir: string, printSpec = false) =>
    execFileSync(BOND_APP, ['check', dir, ...(printSpec ? ['--print-spec'] : [])], {
      env: { ...process.env, HERDR_APP_HOME: path.join(scratch, 'home'), BOND_LANGUAGE: 'en' },
      encoding: 'utf8',
      stdio: 'pipe',
      timeout: 60_000,
    });

  /** Copies the mod to a scratch dir, patches main.js and checks it (view «sidebar»). */
  const patched = (name: string, replacements: Array<[string, string]>) => {
    const dir = path.join(scratch, name);
    fs.cpSync(path.join(modsDir, 'bond-supervisor'), dir, { recursive: true });
    const main = path.join(dir, 'main.js');
    let src = fs.readFileSync(main, 'utf8');
    src = src.replace(/(import \{[^}]*?)\bprops, /, '$1') + `\nfunction props() { return { view: "sidebar" }; }\n`;
    for (const [find, replace] of replacements) {
      assert.ok(src.includes(find), `${name}: '${find}' found`);
      src = src.replace(find, replace);
    }
    fs.writeFileSync(main, src);
    return dir;
  };

  const NO_REFRESH: Array<[string, string]> = [['    this.refresh(cx);\n    cx.timer', '    cx.timer']];
  const SESSION_ON = [
    ['this.settings = null;', `this.settings = ${JSON.stringify({ enabled: true, agent: 'pi', model: null, yolo: false, vigilia: { enabled: false, interval_minutes: 60, max_actions_per_night: 10 } })};`],
    ['this.session = null;', `this.session = ${JSON.stringify({ status: 'running', terminal: 'supervisor', startedAt: '2026-12-18T10:00:00Z' })};`],
  ];

  it('el lateral: decisiones delante con ticket, delegación e «Ir al ticket»; histórico plegado con resultado', () => {
    const spec = check(patched('sidebar-pending', [
      ...NO_REFRESH,
      ...SESSION_ON,
      // Las dos líneas van juntas: el original resetea actionsLoaded justo después.
      ['this.actions = [];\n    this.actionsLoaded = false;', `this.actions = ${JSON.stringify([
        { id: 'a1', kind: 'delegate', run_id: 'r-run', ticket_id: 't-run', reason: 'falta revisión de diseño', delegation: 'codex-diseno · codex · Revisa el diseño', status: 'pending', destructive: false, created_at: '2026-12-18T10:00:00Z' },
        { id: 'a2', kind: 'nudge', run_id: 'r-b', ticket_id: 't-b', status: 'pending', destructive: false, created_at: '2026-12-18T09:30:00Z' },
        { id: 'a3', kind: 'relaunch', run_id: 'r-c', ticket_id: 't-c', status: 'executed', destructive: false, created_at: '2026-12-18T08:00:00Z', executed_at: '2026-12-18T08:00:05Z', result: { state: 'waiting' } },
      ])};\n    this.actionsLoaded = true;`],
      ['this.expanded = { historial: false, vigilia: false, factoria: false, informes: false };', 'this.expanded = { historial: true, vigilia: false, factoria: false, informes: false };'],
    ]), true);
    assert.match(spec, /check passed/);
    // Resumen y decisiones delante.
    assert.ok(spec.includes('sup-summary') && spec.includes('Pending decisions: 2'), 'el resumen cuenta las decisiones');
    // Cada propuesta con su ticket y su vía de navegación.
    assert.ok(spec.includes('sup-goto-a1') && spec.includes('sup-goto-a2'), '«Ir al ticket» en cada propuesta con ticket');
    assert.ok(spec.includes('Ticket: t-run') && spec.includes('Ticket: t-b'));
    // La delegación: agente y encargo visibles antes de aprobar.
    assert.ok(spec.includes('sup-delegate-a1') && spec.includes('codex-diseno · codex · Revisa el diseño'), 'la delegación se muestra antes de aprobarla');
    assert.ok(spec.includes('Delegate in the ticket'), 'el kind de la delegación, por catálogo');
    // El histórico plegado (abierto) dice el resultado.
    assert.ok(spec.includes('sup-history-outcome-a3') && spec.includes('Result: state: waiting'), 'la fila del histórico lleva su resultado');
    // «← Volver» y ocultar acompañan al lateral.
    assert.ok(spec.includes('sup-back') && spec.includes('sup-close'));
    assert.ok(spec.includes('Back to board'));
    assert.ok(spec.indexOf('sup-body') > spec.indexOf('sup-back'), 'return is outside the scrolling content');
  });

  it('el lateral con la red caída: «?» honesto, nunca ceros que mienten', () => {
    const spec = check(patched('sidebar-redown', [
      ...NO_REFRESH,
      ...SESSION_ON,
      ['this.actionsError = null;', 'this.actionsError = "connection refused";'],
      ['this.factoriaError = null;', 'this.factoriaError = "HTTP 500";'],
    ]), true);
    assert.match(spec, /check passed/);
    assert.ok(spec.includes('sup-summary') && spec.includes("Pending: ? — couldn't check (not zero)"), 'pendientes desconocidos: «?»');
    assert.ok(spec.includes('Factory: ?'), 'factoría desconocida: «?»');
    assert.ok(spec.includes('sup-summary-actions-error') && spec.includes('sup-summary-factoria-error'), 'los errores parciales se dicen');
    assert.ok(!spec.includes('sup-actions-empty'), 'un fallo de red nunca se pinta como «cero pendientes»');
  });

  it('el lateral refleja la espera de cada run (attention): motivo, siguiente paso y nota plegada', () => {
    const spec = check(patched('sidebar-attention', [
      ...NO_REFRESH,
      ...SESSION_ON,
      ['this.factoria = null;', `this.factoria = ${JSON.stringify({ runs: [
        { id: 'r-a', ticket_id: 't-a', state: 'waiting', agent: 'pi', supervisable: true, attention: { kind: 'human', reason: 'Gru pregunta algo' } },
        { id: 'r-b', ticket_id: 't-b', state: 'running', agent: 'pi', supervisable: true },
      ], tickets: [], stuck: [] })};`],
      ['this.expanded = { historial: false, vigilia: false, factoria: false, informes: false };', 'this.expanded = { historial: false, vigilia: false, factoria: true, informes: false };'],
    ]), true);
    assert.match(spec, /check passed/);
    // El run con espera: su motivo (reason del orquestador) y su siguiente paso.
    assert.ok(spec.includes('sup-factoria-attention-r-a'), 'bloque de la espera por run');
    assert.ok(spec.includes('Waiting for a person: Gru pregunta algo'), 'la etiqueta del kind con el reason del orquestador');
    assert.ok(spec.includes('sup-factoria-next-r-a'), 'el siguiente paso correspondiente');
    // Un run SIN attention se pinta como hoy (sin bloque).
    assert.ok(!spec.includes('sup-factoria-attention-r-b'), 'run sin clasificación: la fila de hoy');
    // La nota de la sección plegada dice cuántas esperas hay sin abrirla… y aquí está abierta.
    assert.ok(spec.includes('sup-section-factoria-note'), 'la nota acompaña al título');
  });

  it('el lateral arranque/desactivado: se dice, sin éxito ficticio', () => {
    const starting = check(patched('sidebar-starting', [
      ...NO_REFRESH,
      ['this.settings = null;', `this.settings = ${JSON.stringify({ enabled: true, agent: 'pi', model: null, yolo: false, vigilia: { enabled: false, interval_minutes: 60, max_actions_per_night: 10 } })};`],
      ['this.session = null;', `this.session = ${JSON.stringify({ status: 'starting', terminal: null })}; this.awaitingOpen = true;`],
    ]), true);
    assert.match(starting, /check passed/);
    assert.ok(starting.includes('sup-session-starting'), 'arrancando: se dice que la sesión abrirá la consola en cuanto esté lista');

    const disabled = check(patched('sidebar-disabled', [
      ...NO_REFRESH,
      ['this.settings = null;', `this.settings = ${JSON.stringify({ enabled: false, agent: null, model: null, yolo: false, vigilia: { enabled: false, interval_minutes: 60, max_actions_per_night: 10 } })};`],
      ['this.session = null;', `this.session = ${JSON.stringify({ status: 'stopped' })}; this.openHint = "El supervisor está desactivado: actívalo en Ajustes para abrir su sesión.";`],
    ]), true);
    assert.match(disabled, /check passed/);
    assert.ok(disabled.includes('sup-disabled-hint'), 'desactivado: se dice y se guía a Ajustes (que solo se abre a petición)');
  });
});
describe('return from the supervisor', () => {
  async function visit(paneList: Array<{terminal: string}> = []) {
    const model = await import(path.join(modsDir, 'bond-board', 'model.js'));
    const origin = { at: 41, ticket: 't', run: 'r', consoleShown: true, mainShown: false,
      agentsShown: false, board: { px: 84 }, space: 's', tab: 'a', pane: 'p' };
    const state = new Map<string, any>([['bond.supervisor.return', origin], ['bond.supervisor.open', 41]]);
    const steps: any[] = [];
    const notices: any[] = [];
    const host = {
      shared: (key: string) => structuredClone(state.get(key)),
      setShared: (key: string, value: unknown) => state.set(key, structuredClone(value)),
      panes: () => paneList, spaces: () => [{ id: 's' }], run: (cmd: string, args: any) => steps.push([cmd, args]),
      notify: (n: unknown) => notices.push(n), tr: enT,
    };
    const board = loadView('bond-board', { ...model, ...host });
    board.loaded = true;
    board.tickets = [{ id: 't' }, { id: 'next' }];
    board.runs = [{ id: 'r', ticket_id: 't' }, { id: 'new', ticket_id: 'next', state: 'running', hc_terminal: 'm/t1', hc_machine: 'm' }];
    const cards = model.buildCards(board.tickets, board.runs);
    return { board, state, steps, notices, cards, host };
  }

  it('consumes only the current return, restoring hidden panels, tab and pane once', async () => {
    const { board, state, steps, cards } = await visit();
    state.set('bond.supervisor.back', 40);
    board.supervisorNavigation(cards);
    assert.strictEqual(steps.length, 0);
    state.set('bond.supervisor.back', 41);
    board.supervisorNavigation(cards);
    board.supervisorNavigation(cards);
    assert.deepStrictEqual(steps, [
      ['layout.select', { stack: 'agents-body', child: 'agents-panel' }],
      ['layout.hide', { id: 'agents' }], ['layout.show', { id: 'console' }], ['layout.hide', { id: 'main' }],
      ['layout.resize', { id: 'board', px: 84 }], ['space.select', { id: 's' }],
      ['tab.select', { id: 'a' }], ['pane.focus', { pane: 'p' }],
    ]);
    assert.deepStrictEqual([board.boardMode, board.selectedCardId, state.get('bond.selected_run')], ['session', 't', 'r']);
    assert.strictEqual(state.get('bond.supervisor.return'), null);
    assert.strictEqual(state.get('bond.supervisor.open'), null);
  });

  for (const lost of ['ticket', 'space']) it(`returns to kanban if the ${lost} disappeared`, async () => {
    const { board, state, steps, notices, cards } = await visit();
    state.set('bond.supervisor.back', 41);
    if (lost === 'space') state.get('bond.supervisor.return').space = 'gone';
    board.supervisorNavigation(lost === 'ticket' ? [] : cards);
    assert.strictEqual(notices.length, 1);
    assert.deepStrictEqual([board.boardMode, board.selectedCardId, state.get('bond.selected_run')], ['kanban', null, null]);
    assert.ok(steps.some(([cmd, args]) => cmd === 'layout.hide' && args.id === 'console'));
    assert.ok(steps.every(([cmd]) => cmd.startsWith('layout.')));
  });

  it('Go to ticket changes the next origin only on successful navigation', async () => {
    const { board, state, steps, cards, notices } = await visit();
    state.set('bond.supervisor.goto', { at: 42, ticket: 'gone' });
    board.supervisorNavigation(cards);
    board.supervisorNavigation(cards);
    assert.strictEqual(notices.length, 1);
    assert.ok(state.get('bond.supervisor.return'));
    state.set('bond.supervisor.goto', { at: 43, ticket: 'next' });
    board.supervisorNavigation(cards);
    const count = steps.length;
    board.supervisorNavigation(cards);
    assert.strictEqual(steps.length, count);
    assert.strictEqual(state.get('bond.supervisor.return'), null);
    assert.strictEqual(state.get('bond.selected_ticket'), 'next');
    assert.strictEqual(state.get('bond.selected_run'), 'new');
  });

  for (const terminal of ['m/t1', 't1']) it(`Go to ticket focuses ${terminal} even when the supervisor shares its space`, async () => {
    const { board, state, steps, cards } = await visit([{ terminal: 'supervisor' }, { terminal }]);
    board.runs[1].hc_terminal = terminal;
    if (terminal === 't1') delete board.runs[1].hc_machine;
    state.set('bond.supervisor.goto', { at: 44, ticket: 'next' });
    board.supervisorNavigation(cards);
    board.supervisorNavigation(cards);
    assert.deepStrictEqual(steps.filter(([cmd]) => !cmd.startsWith('layout.')), [
      ['pane.focus', { terminal }],
    ]);
    assert.strictEqual(state.get('bond.selected_run'), 'new');
    assert.strictEqual(state.get('bond.supervisor.return'), null);
  });

  it('Go to ticket restores only the requested hidden terminal and leaves placement to the agents panel', async () => {
    const { board, state, steps, cards } = await visit();
    state.set('bond.agents.hidden', ['m/t1', 'm/t2']);
    state.set('bond.supervisor.goto', { at: 45, ticket: 'next' });
    board.supervisorNavigation(cards);
    assert.deepStrictEqual(state.get('bond.agents.hidden'), ['m/t2']);
    assert.strictEqual(steps.filter(([cmd]) => cmd === 'space.new').length, 1);
  });

  it('stays on the supervisor without launching anything if a ticket has no terminal', async () => {
    const { board, state, steps, notices, cards } = await visit();
    board.runs[1].hc_terminal = null;
    state.set('bond.supervisor.goto', { at: 46, ticket: 'next' });
    board.supervisorNavigation(cards);
    board.supervisorNavigation(cards);
    assert.deepStrictEqual(steps, []);
    assert.strictEqual(notices.length, 1);
    assert.match(notices[0].body, /next.*terminal/);
    assert.ok(state.get('bond.supervisor.return'));
  });

  it('a delayed session cannot steal focus after returning', async () => {
    const { board, state, cards, steps, host } = await visit();
    const model = await import(path.join(modsDir, 'bond-supervisor', 'model.js'));
    let starts = 0;
    let finish!: (v: unknown) => void;
    const pending = new Promise((resolve) => { finish = resolve; });
    const sup = loadView('bond-supervisor', {
      ...model, ...host, layout: () => null, panes: () => [],
      api: () => { starts++; return pending; },
    });
    sup.embedded = true;
    const cx = { notify() {} };
    const opening = sup.requestOpen(cx);
    await sup.requestOpen(cx);
    assert.strictEqual(starts, 1);
    state.set('bond.supervisor.back', 41);
    board.supervisorNavigation(cards);
    const count = steps.length;
    finish({ status: 'running', terminal: 'supervisor' });
    await opening;
    assert.strictEqual(steps.length, count);
  });
});
