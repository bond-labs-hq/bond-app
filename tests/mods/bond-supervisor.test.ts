// bond-supervisor (port of the supervisor mod to the org's conventions): the pure model
// (defaults/mods/bond-supervisor/model.js) against fake orchestrator data — settings
// normalization, agent validation, the proposal queue with the orchestrator's destructive
// flag, vigilia, factoría and reports — plus the panel and settings contracts rendered by
// `bond-app check`, and the 409 / destructive handling kept in the view's source.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { enT } from './i18n-en.ts';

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

describe('bond-supervisor model (settings, agent, vigilia)', () => {
  before(async () => {
    m = await import(path.join(modsDir, 'bond-supervisor', 'model.js'));
    m.setTranslator(enT); // bond-supervisor's texts in English
  });

  it('normalizeSettings never trusts the raw shape: garbage falls to the contract defaults', () => {
    const d = m.normalizeSettings(null);
    assert.deepStrictEqual(d, { enabled: false, agent: null, model: null, yolo: false, vigilia: { enabled: false, interval_minutes: 60, max_actions_per_night: 10 } });
    const junk = m.normalizeSettings({ enabled: 'yes', agent: 'gpt', model: '   ', yolo: 1, vigilia: { enabled: 'true', interval_minutes: 'nope', max_actions_per_night: 3.5 } });
    assert.strictEqual(junk.enabled, false, 'only strict booleans');
    assert.strictEqual(junk.agent, null, 'an agent outside the contract is dropped');
    assert.strictEqual(junk.model, null);
    assert.strictEqual(junk.yolo, false);
    assert.deepStrictEqual(junk.vigilia, { enabled: false, interval_minutes: 60, max_actions_per_night: 10 }, 'bad vigilia fields fall to their defaults');
    const saved = m.normalizeSettings({ enabled: true, agent: 'pi', model: ' llamaswap/gufo-qwen4 ', yolo: true, vigilia: { enabled: true, interval_minutes: '120', max_actions_per_night: '5' } });
    assert.deepStrictEqual(saved, { enabled: true, agent: 'pi', model: 'llamaswap/gufo-qwen4', yolo: true, vigilia: { enabled: true, interval_minutes: 120, max_actions_per_night: 5 } });
  });

  it('agent validation: the five of the contract; the model only applies to pi', () => {
    assert.deepStrictEqual([...m.SUPERVISOR_AGENTS], ['pi', 'claude', 'codex', 'agy', 'copilot']);
    assert.strictEqual(m.isValidAgent('pi'), true);
    assert.strictEqual(m.isValidAgent('gpt'), false);
    assert.strictEqual(m.canStartSession({ agent: 'claude' }), true);
    assert.strictEqual(m.canStartSession({ agent: null }), false, 'without agent, POST /session/start answers 400');
    assert.strictEqual(m.MODEL_AGENT, 'pi');
    assert.strictEqual(m.modelAppliesToAgent('pi'), true);
    assert.strictEqual(m.modelAppliesToAgent('claude'), false);
  });

  it('buildSettingsBody validates before spending the call (the orchestrator answers 400)', () => {
    const ok = m.buildSettingsBody({ enabled: true, agent: 'pi', model: '  halo/gufo-qwen4  ', yolo: false, vigilia: {} });
    assert.deepStrictEqual(ok.body, { enabled: true, yolo: false, agent: 'pi', model: 'halo/gufo-qwen4', vigilia: { enabled: false, interval_minutes: 60, max_actions_per_night: 10 } });
    const bad = m.buildSettingsBody({ agent: 'gpt' });
    assert.ok(bad.error, 'unknown agent refused before the PUT');
    assert.match(bad.error, /gpt/);
    // YOLO: only strict true goes out (the UI sends it after the explicit confirmation).
    assert.strictEqual(m.buildSettingsBody({ yolo: 'yes' }).body.yolo, false);
    assert.strictEqual(m.buildSettingsBody({ yolo: true }).body.yolo, true);
  });

  it('vigilia: interval 15–720 min and night cap 1–50, empty fields to the defaults', () => {
    const ok = m.buildVigiliaBody({ enabled: true, interval_minutes: '720', max_actions_per_night: '50' });
    assert.deepStrictEqual(ok.vigilia, { enabled: true, interval_minutes: 720, max_actions_per_night: 50 });
    assert.ok(m.buildVigiliaBody({ interval_minutes: '14' }).error, 'below the range is refused');
    assert.ok(m.buildVigiliaBody({ interval_minutes: '721' }).error);
    assert.ok(m.buildVigiliaBody({ max_actions_per_night: '0' }).error, 'cap below 1 is refused');
    assert.ok(m.buildVigiliaBody({ max_actions_per_night: '51' }).error);
    assert.ok(m.buildVigiliaBody({ interval_minutes: '60.5' }).error, 'no decimals');
    const empty = m.buildVigiliaBody({});
    assert.deepStrictEqual(empty.vigilia, { enabled: false, interval_minutes: 60, max_actions_per_night: 10 }, 'empty: the contract defaults');
    assert.strictEqual(m.parseVigiliaInt(' 60 '), 60);
    assert.strictEqual(m.parseVigiliaInt('6o'), null);
  });

  it('settings body carries the vigilia built from the form', () => {
    const built = m.buildSettingsBody({ enabled: true, agent: 'claude', vigilia: { enabled: true, interval_minutes: '90', max_actions_per_night: '7' } });
    assert.deepStrictEqual(built.body.vigilia, { enabled: true, interval_minutes: 90, max_actions_per_night: 7 });
    assert.ok(m.buildSettingsBody({ vigilia: { interval_minutes: '5' } }).error, 'a bad vigilia blocks the whole PUT');
  });
});

describe('bond-supervisor model (proposal queue, destructive flag, history)', () => {
  before(async () => {
    m = await import(path.join(modsDir, 'bond-supervisor', 'model.js'));
    m.setTranslator(enT);
  });

  it('normalizeActionList drops malformed rows and keeps the queue honest', () => {
    const raw = [
      { id: 'a1', kind: 'nudge', run_id: 'r-1', status: 'pending', created_at: '2026-12-18T10:00:00Z' },
      { id: '', kind: 'nudge' },
      null,
      { kind: 'nudge' },
      { id: 'a2', kind: 'delete', status: 'executed', destructive: true, executed_at: '2026-12-18T10:05:00Z', result: { state: 'finished' } },
    ];
    const list = m.normalizeActionList(raw);
    assert.deepStrictEqual(list.map((a: { id: string }) => a.id), ['a1', 'a2']);
    assert.deepStrictEqual(m.pendingActions(list).map((a: { id: string }) => a.id), ['a1']);
    assert.deepStrictEqual(m.decidedActions(list).map((a: { id: string }) => a.id), ['a2']);
    assert.deepStrictEqual(m.normalizeActionList('nope'), []);
  });

  it('destructive comes from the orchestrator flag only: strict booleans, no kind list in the UI', () => {
    assert.strictEqual(m.normalizeAction({ id: 'a', destructive: true }).destructive, true);
    assert.strictEqual(m.normalizeAction({ id: 'a', destructive: 'yes' }).destructive, false);
    assert.strictEqual(m.normalizeAction({ id: 'a', destructive: 1 }).destructive, false);
    assert.strictEqual(m.normalizeAction({ id: 'a' }).destructive, false, 'absent: not destructive');
    // The UI does not duplicate the orchestrator's destructive kinds list.
    assert.ok(!('DESTRUCTIVE_ACTION_KINDS' in m) && !('isDestructiveActionKind' in m), 'the kind list is the orchestrator\'s, not the UI\'s');
  });

  it('labels come from i18n; unknown kinds and statuses pass through as-is', () => {
    assert.strictEqual(m.actionKindLabel('nudge'), 'Nudge');
    assert.strictEqual(m.actionKindLabel('relaunch'), 'Relaunch with summary');
    assert.strictEqual(m.actionKindLabel('weird-kind'), 'weird-kind');
    assert.strictEqual(m.actionStatus('pending'), 'PENDING');
    assert.strictEqual(m.actionStatus('executed'), 'EXECUTED');
    assert.strictEqual(m.sessionLabel('running'), 'RUNNING');
    assert.strictEqual(m.sessionLabel('stopped'), 'STOPPED');
    assert.match(m.destructiveLabel(), /destructive/);
    assert.strictEqual(m.actionStatusTone('pending'), 'waiting');
    assert.strictEqual(m.actionStatusTone('executed'), 'running');
    assert.strictEqual(m.sessionTone('error'), 'error');
  });

  it('the session opens like an agent terminal: focus when shown, else its own tab — never replacing the ticket panel', () => {
    // Rediseño supervisor-de-la-factoria (P3 del port): la sesión viva se reutiliza (solo
    // enfocar); sin panel, una pestaña propia (terminal.keep). Ni terminal.show (sustituiría
    // «por ahora» el panel del ticket o de Gru) ni terminal.peek (overlay sobre la pestaña).
    assert.deepStrictEqual(m.openSessionSteps('sup', ['sup']), [{ cmd: 'pane.focus', args: { terminal: 'sup' } }]);
    assert.deepStrictEqual(m.openSessionSteps('sup', ['other']), [{ cmd: 'terminal.keep', args: { terminal: 'sup', place: 'tab' } }]);
    for (const steps of [m.openSessionSteps('sup', ['other']), m.openSessionSteps('sup', [])]) {
      for (const s of steps) {
        assert.ok(!['terminal.show', 'terminal.peek'].includes(s.cmd), `${s.cmd} no sustituye ni tapa el panel`);
        assert.ok(!/kill|close/.test(s.cmd), `${s.cmd} no cierra nada`);
      }
    }
    assert.deepStrictEqual(m.openSessionSteps(''), []);
  });

  it('digestLines accepts any digest shape and flags destructive sections', () => {
    assert.deepStrictEqual(m.digestLines('one\ntwo').map((l: { text: string }) => l.text), ['one', 'two']);
    const obj = m.digestLines({ resumen: 'todo en orden', 'destructivas señalizadas': [{ run_id: 'r-9', reason: 'merge' }] });
    assert.strictEqual(obj.find((l: { header: boolean }) => l.header).text, 'destructivas señalizadas');
    assert.ok(obj.some((l: { flagged: boolean; text: string }) => l.flagged && l.text === 'r-9: merge'), 'flagged sections mark their lines');
    assert.deepStrictEqual(m.digestLines(null), []);
  });
});

describe('bond-supervisor model (factoría, reports, vigilia state)', () => {
  before(async () => {
    m = await import(path.join(modsDir, 'bond-supervisor', 'model.js'));
    m.setTranslator(enT);
  });

  it('normalizeSupervisorStatus keeps runs with their supervisable flag, tickets and stuck', () => {
    const f = m.normalizeSupervisorStatus({
      runs: [
        { id: 'r-1', ticket_id: 't-1', state: 'running', agent: 'pi', supervisable: true },
        { id: 'r-2', supervisable: 'yes' },
        { ticket_id: 't-x' },
        null,
      ],
      tickets: [{ id: 't-1', title: 'Una historia', supervisable: true }, { id: 't-2' }],
      stuck: [{ run_id: 'r-2', agent: 'claude', kind: 'timeout', reason: 'sin cambios' }, { agent: 'pi' }],
    });
    // P3 del port: cada run lleva además su attention saneado (aquí, sin clasificación).
    assert.deepStrictEqual(f.runs, [
      { id: 'r-1', ticket_id: 't-1', state: 'running', agent: 'pi', supervisable: true, attention: null },
      { id: 'r-2', ticket_id: '', state: '', agent: null, supervisable: false, attention: null },
    ]);
    assert.deepStrictEqual(f.tickets, [
      { id: 't-1', title: 'Una historia', supervisable: true },
      { id: 't-2', title: '', supervisable: false },
    ]);
    assert.deepStrictEqual(f.stuck, [{ run_id: 'r-2', agent: 'claude', kind: 'timeout', reason: 'sin cambios' }]);
    assert.deepStrictEqual(m.normalizeSupervisorStatus(null), { runs: [], tickets: [], stuck: [] });
  });

  it('reports: the index drops malformed rows and caps at 50; the viewer keeps the body', () => {
    const list = Array.from({ length: 60 }, (_, i) => ({ id: `r${i}`, title: `Informe ${i}` }));
    const out = m.normalizeReportList([...list, null, { id: '' }]);
    assert.strictEqual(out.length, 50);
    const one = m.normalizeReport({ id: 'r1', title: 'T', scope: '  noche  ', created_at: '2026-12-18T03:00:00Z', body: '# T' });
    assert.deepStrictEqual(one, { id: 'r1', title: 'T', scope: 'noche', created_at: '2026-12-18T03:00:00Z', body: '# T' });
    assert.strictEqual(m.normalizeReport({ id: '' }), null);
  });

  it('normalizeVigiliaState: strict booleans, ISO strings or null, sane night counters', () => {
    const v = m.normalizeVigiliaState({
      enabled: true, running: 'yes', last_run_at: ' 2026-12-18T03:00:00Z ', next_run_at: '',
      actions_in_night: -3, skipped_runs: [{ run_id: 'r-1', reason: 'tope' }, { reason: 'sin run' }],
      digest: { flagged: ['x'] },
    });
    assert.deepStrictEqual(v, {
      enabled: true, running: false, last_run_at: '2026-12-18T03:00:00Z', next_run_at: null,
      actions_in_night: 0, skipped_runs: [{ run_id: 'r-1', reason: 'tope' }], digest: { flagged: ['x'] },
    });
  });
});

describe('bond-supervisor i18n and view wiring', () => {
  it('es and en carry the same keys with the same variables (the Rust test\'s npm twin)', () => {
    const read = (lang: string) => JSON.parse(fs.readFileSync(path.join(repoRoot, 'defaults', 'i18n', lang, 'bond-supervisor.json'), 'utf8'));
    const es = read('es');
    const en = read('en');
    assert.deepStrictEqual(Object.keys(es).sort(), Object.keys(en).sort(), 'same key set in es and en');
    const vars = (s: string) => [...String(s).matchAll(/\{(\w+)\}/g)].map((x) => x[1]).sort().join(',');
    for (const k of Object.keys(es)) assert.strictEqual(vars(es[k]), vars(en[k]), `${k}: same {variables} in both languages`);
    // Every text the model renders goes through the catalogs (no Spanish hardcoded).
    const model = fs.readFileSync(path.join(modsDir, 'bond-supervisor', 'model.js'), 'utf8');
    assert.ok(!/"[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+"|\(`[A-ZÁÉÍÓÚÑ]/.test(model.replace(/\/\*[\s\S]*?\*\/|\/\/.*|\/\*\*[\s\S]*?\*\//g, '')), 'model.js carries no hardcoded UI prose');
  });

  it('the view handles 409 on decide, sends destructive approval as the confirmation, and the badge never keeps a stale N', () => {
    const src = fs.readFileSync(path.join(modsDir, 'bond-supervisor', 'main.js'), 'utf8');
    // 409 (already decided) is told without drama, on approve/reject and on wake.
    assert.match(src, /409\|ya decidida\|decidida/i, 'decideAction recognizes an already-decided proposal');
    assert.match(src, /409\|en curso\|in progress/i, 'wakeNow recognizes a wake in progress');
    // The queue is the only way to the execution of a destructive: approve/reject by id.
    assert.match(src, /\/supervisor\/actions\/\$\{encodeURIComponent\(action\.id\)\}\/\$\{approve \? "approve" : "reject"\}/);
    // Destructive marking comes from the orchestrator flag, never from a kind list.
    assert.match(src, /a\.destructive \? t\.blocked : t\.border/, 'the pending card border follows the flag');
    assert.ok(!/cancel.*delete.*merge|"delete", "merge"/.test(src), 'the view does not enumerate destructive kinds');
    // The badge to the title bar: the count, or «?» on failure — never a stale number.
    assert.match(src, /setShared\(PENDING_KEY, pendingActions\(actions\)\.length\)/);
    assert.match(src, /setShared\(PENDING_KEY, PENDING_UNKNOWN\)/);
    // All UI prose of the view goes through i18n (the catalogs are the only source).
    assert.ok(!/notify\(\s*"/.test(src), 'notify receives {title, body, level} from the catalogs');
    assert.match(src, /setTranslator\(tr\)/, 'the model renders through the app\'s t');
  });
});

describe('bond-supervisor panel and settings (herdr-app check)', { skip: !hasHerdrApp() && 'bond-app not installed' }, () => {
  let scratch: string;

  before(() => {
    scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'bond-supervisor-'));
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

  /** Copies the mod to a scratch dir, patches main.js and checks it. */
  const patched = (name: string, replacements: Array<[string, string]>, view?: Record<string, unknown>) => {
    const dir = path.join(scratch, name);
    fs.cpSync(path.join(modsDir, 'bond-supervisor'), dir, { recursive: true });
    const main = path.join(dir, 'main.js');
    let src = fs.readFileSync(main, 'utf8');
    if (view) {
      src = src.replace(/(import \{[^}]*?)\bprops, /, '$1') + `\nfunction props() { return ${JSON.stringify(view)}; }\n`;
    }
    for (const [find, replace] of replacements) {
      assert.ok(src.includes(find), `${name}: '${find}' found`);
      src = src.replace(find, replace);
    }
    fs.writeFileSync(main, src);
    return dir;
  };

  const NO_REFRESH: Array<[string, string]> = [['    this.refresh(cx);\n    cx.timer', '    cx.timer']];
  const SETTINGS_OF = (over: Record<string, unknown>) => `this.st = ${JSON.stringify({ enabled: true, agent: 'claude', model: null, yolo: false, vigilia: { enabled: true, interval_minutes: 90, max_actions_per_night: 7 }, ...over })};`;

  it('the panel: session state, the queue with approve/reject, destructive marked, history, factoría and reports', () => {
    const spec = check(patched('panel', [
      ...NO_REFRESH,
      ['this.settings = null;', `this.settings = ${JSON.stringify({ enabled: true, agent: 'pi', model: 'llamaswap/gufo-qwen4', yolo: true, vigilia: { enabled: true, interval_minutes: 60, max_actions_per_night: 10 } })};`],
      ['this.session = null;', `this.session = ${JSON.stringify({ status: 'running', terminal: 'supervisor', startedAt: '2026-12-18T10:00:00Z' })};`],
      ['this.actions = [];', `this.actions = ${JSON.stringify([
        { id: 'a-1', kind: 'nudge', run_id: 'r-1', reason: 'lleva 20 min sin mensajes', status: 'pending', destructive: false, created_at: '2026-12-18T10:01:00Z', executed_at: null, result: null },
        { id: 'a-2', kind: 'delete', run_id: 'r-2', status: 'pending', destructive: true, created_at: '2026-12-18T10:02:00Z', executed_at: null, result: null },
        { id: 'a-3', kind: 'relaunch', run_id: 'r-3', status: 'executed', destructive: false, created_at: '2026-12-18T09:00:00Z', executed_at: '2026-12-18T09:05:00Z', result: { state: 'running' } },
      ])};`],
      ['this.vigilia = null;', `this.vigilia = ${JSON.stringify({ enabled: true, running: false, last_run_at: '2026-12-18T03:00:00Z', next_run_at: '2026-12-19T03:00:00Z', actions_in_night: 3, skipped_runs: [{ run_id: 'r-9', reason: 'tope de noche' }], digest: { 'runs atendidos': ['r-1: nutrido'], 'destructivas señalizadas': ['r-2: borrar tras merge'] } })};`],
      ['this.factoria = null;', `this.factoria = ${JSON.stringify({ runs: [{ id: 'r-1', ticket_id: 't-1', state: 'running', agent: 'pi', supervisable: true }], tickets: [{ id: 't-1', title: 'Una historia', supervisable: true }], stuck: [{ run_id: 'r-8', agent: 'claude', kind: 'timeout', reason: 'sin cambios' }] })};`],
      ['this.reports = [];', `this.reports = ${JSON.stringify([{ id: 'rep-1', title: 'Digest de la noche', scope: 'vigilia', created_at: '2026-12-18T03:10:00Z', body: null }])};`],
      ['this.report = null;', `this.report = ${JSON.stringify({ id: 'rep-1', title: 'Digest de la noche', scope: 'vigilia', created_at: '2026-12-18T03:10:00Z', body: '# Digest\\n\\nTodo en orden.' })};`],
      // Rediseño (P3 del port): el histórico nace plegado tras su título; se abre para verlo.
      ['this.expanded = { historial: false, vigilia: false, factoria: false, informes: false };', 'this.expanded = { historial: true, vigilia: false, factoria: false, informes: false };'],
    ], { overlay: 'o1' }), true);
    assert.match(spec, /check passed/);
    // Session state and its terminal.
    assert.ok(spec.includes('sup-session-state') && spec.includes('RUNNING'), 'session state in Bond\'s language');
    assert.ok(spec.includes('sup-session-terminal') && spec.includes('Terminal: supervisor'), 'the session terminal is shown');
    // The queue: pending proposals with their Approve/Reject buttons.
    assert.ok(spec.includes('sup-action-a-1') && spec.includes('sup-approve-a-1') && spec.includes('sup-reject-a-1'));
    assert.ok(spec.includes('"Nudge · r-1"') && spec.includes('"Approve"') && spec.includes('"Reject"'), 'queue in Bond\'s language');
    assert.ok(spec.includes('sup-pending-badge') && spec.includes('2 pending'), 'the badge counts the pending');
    // Destructive: marked in the pending card (its approval IS the confirmation).
    assert.ok(spec.includes('sup-destructive-tag-a-2'), 'the destructive proposal is marked');
    assert.match(spec, /destructive — needs your confirmation/);
    // YOLO notes: mechanical ones run on their own, destructive ones still wait.
    assert.ok(spec.includes('sup-yolo-on') && spec.includes('sup-yolo-destructive-note'));
    // History with the executed one.
    assert.ok(spec.includes('sup-history') && spec.includes('sup-action-history-a-3') && spec.includes('EXECUTED'));
    // Vigilia: night counters, skipped run and the digest with its flagged line.
    assert.ok(spec.includes('sup-vigilia-night') && spec.includes('3/10'));
    assert.ok(spec.includes('sup-vigilia-skipped-r-9'));
    assert.ok(spec.includes('sup-digest-line-0'), 'the digest renders its lines');
    // Factoría: read-only, runs with the supervisable flag, tickets and stuck.
    assert.ok(spec.includes('sup-factoria') && spec.includes('sup-factoria-run-r-1') && spec.includes('"supervisable"'));
    assert.ok(spec.includes('sup-factoria-ticket-t-1') && spec.includes('sup-factoria-stuck-r-8'));
    // Reports: the index and the viewer with the body.
    assert.ok(spec.includes('sup-report-rep-1') && spec.includes('sup-report-body') && spec.includes('Todo en orden.'));
  });

  it('the panel says what it could not load: an actions failure is not «sin propuestas» (the badge goes to «?»)', () => {
    const src = fs.readFileSync(path.join(modsDir, 'bond-supervisor', 'main.js'), 'utf8');
    assert.match(src, /actionsError = String\(e\?\.message \?\? e\);\n      setShared\(PENDING_KEY, PENDING_UNKNOWN\)/, 'a failed GET puts «?» in the badge');
    const spec = check(patched('panel-error', [
      ...NO_REFRESH,
      ['this.actionsError = null;', 'this.actionsError = "connection refused";'],
    ], { overlay: 'o1' }), true);
    assert.match(spec, /check passed/);
    assert.ok(spec.includes('sup-actions-error') && spec.includes('connection refused'), 'the failure is told');
    assert.ok(!spec.includes('sup-actions-empty'), 'an error is never «no pending proposals»');
  });

  it('settings: on/off, agent chips, the model only for pi, YOLO behind an explicit confirmation', () => {
    const noLoad: Array<[string, string]> = [['    this.loadSettings(cx);\n', '']];
    const spec = check(patched('settings-claude', [...noLoad, ['this.st = defaultSettings();', SETTINGS_OF({})]], { view: 'settings', overlay: 'o1' }), true);
    assert.match(spec, /check passed/);
    for (const a of ['pi', 'claude', 'codex', 'agy', 'copilot']) assert.ok(spec.includes(`sup-agent-${a}`), `agent chip ${a}`);
    assert.ok(spec.includes('sup-model-note'), 'another agent: the model note instead of the input');
    assert.ok(!spec.includes('sup-yolo-warning'), 'YOLO off: no warning shown');
    // With pi selected the model input appears.
    const pi = check(patched('settings-pi', [
      ...noLoad,
      ['this.st = defaultSettings();', SETTINGS_OF({ agent: 'pi' })],
      ['this.yoloConfirm = false;', 'this.yoloConfirm = true;'],
    ], { view: 'settings', overlay: 'o1' }), true);
    assert.match(pi, /check passed/);
    assert.ok(!pi.includes('sup-model-note'), 'pi: the model input, not the note');
    assert.ok(pi.includes('sup-yolo-warning') && pi.includes('I understand, enable YOLO'), 'enabling YOLO asks for the explicit confirmation first');
    assert.ok(pi.includes('sup-yolo-confirm') && pi.includes('sup-yolo-cancel'));
  });

  it('settings: a failed GET disables Save (never overwrites the stored settings with defaults)', () => {
    const spec = check(patched('settings-load-error', [
      ['    this.loadSettings(cx);\n', '    this.loadError = "GET /supervisor/settings failed"; this.loaded = true; return;\n'],
    ], { view: 'settings', overlay: 'o1' }), true);
    assert.match(spec, /check passed/);
    assert.ok(spec.includes('sup-load-warning') && spec.includes('sup-retry'), 'the failure is told with a retry');
    // «Guardar» refuses to run while the load failed (the guard in saveSettings).
    const src = fs.readFileSync(path.join(modsDir, 'bond-supervisor', 'main.js'), 'utf8');
    assert.match(src, /saveSettings\(cx\) \{\n    if \(this\.busy \|\| this\.loadError\) return;/);
  });

  it('the mod ships its icon and its settings overlay for the title bar (P2 will open it)', () => {
    assert.ok(fs.existsSync(path.join(modsDir, 'bond-supervisor', 'supervisor.svg')), 'supervisor.svg ships with the mod');
    const src = fs.readFileSync(path.join(modsDir, 'bond-supervisor', 'main.js'), 'utf8');
    assert.match(src, /mod: "bond-supervisor", kind: "dialog", modal: true/, 'the settings dialog keeps its own overlay spec');
    const modJson = JSON.parse(fs.readFileSync(path.join(modsDir, 'bond-supervisor', 'mod.json'), 'utf8'));
    assert.strictEqual(modJson.place, 'none');
  });
});