// P2 del port del supervisor (plan 2026-12-18-port-supervisor-bond-app-org): la entrada
// del supervisor en los mods del org.
//
// - bond-titlebar: el botón «Supervisor» junto a «Agentes» —desde el rediseño (P3 del
//   port) pide la apertura con la señal shared «bond.supervisor.open» (la conversación
//   ocurre en la consola central; ya no hay diálogo modal)—, y el badge de propuestas
//   pendientes sobre shared ("bond.supervisor_pending"): con fallo de red el mod del
//   supervisor pone "?" y el badge pasa a «?» — nunca conserva un número rancio.
// - bond-board: el check «Supervisable» del form de alta, marcado por defecto y
//   enviado siempre explícito en el body (body.supervisable, el patrón de docker).
//
// Tests del modelo puro (validateNewTicket), del cableado de los mods (fuentes) y del
// render con `bond-app check`, siguiendo tests/mods/bond-supervisor.test.ts (P1).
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

describe('bond-board model: supervisable always goes out, ticked unless unticked', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let board: any;
  before(async () => {
    board = await import(path.join(modsDir, 'bond-board', 'model.js'));
    board.setTranslator(enT);
  });

  const form = { title: 't', agent: 'pi', base: 'main', budget: '1', timeout: '20', mode: 'repo', repo: 'https://github.com/o/r.git' };

  it('the body carries supervisable: true unless the check is unticked (the docker pattern)', () => {
    assert.strictEqual(board.validateNewTicket(form).body.supervisable, true, 'untouched: on');
    assert.strictEqual(board.validateNewTicket({ ...form, supervisable: true }).body.supervisable, true);
    assert.strictEqual(board.validateNewTicket({ ...form, supervisable: false }).body.supervisable, false);
    // Only strict false unticks it: garbage does not silently disable supervision.
    assert.strictEqual(board.validateNewTicket({ ...form, supervisable: 'no' }).body.supervisable, true);
    assert.strictEqual(board.validateNewTicket({ ...form, supervisable: 0 }).body.supervisable, true);
  });

  it('every kind of ticket carries it: repo, hub, PR and «Sin contenedor»', () => {
    assert.deepStrictEqual(board.validateNewTicket(form).errors, {});
    const hub = board.validateNewTicket({ ...form, mode: 'hub', hub: 'https://github.com/o/hub', repo: undefined });
    assert.strictEqual(hub.body.supervisable, true);
    const pr = board.validateNewTicket({ ...form, kind: 'pr', source_pr_url: 'https://github.com/o/r/pull/1', repo: undefined, supervisable: false });
    assert.strictEqual(pr.body.supervisable, false);
    const host = board.validateNewTicket({ ...form, host: true, supervisable: false });
    assert.strictEqual(host.body.supervisable, false, 'even without a container: the supervisor watches it too');
  });
});

describe('i18n: the new supervisor keys exist in es and en with the same set and variables', () => {
  const read = (ns: string, lang: string) => JSON.parse(fs.readFileSync(path.join(repoRoot, 'defaults', 'i18n', lang, `${ns}.json`), 'utf8'));
  const vars = (s: string) => [...String(s).matchAll(/\{(\w+)\}/g)].map((x) => x[1]).sort().join(',');

  it('bond-titlebar and bond-board keep es and en in lockstep', () => {
    for (const ns of ['bond-titlebar', 'bond-board']) {
      const es = read(ns, 'es');
      const en = read(ns, 'en');
      assert.deepStrictEqual(Object.keys(es).sort(), Object.keys(en).sort(), `${ns}: same key set in es and en`);
      for (const k of Object.keys(es)) assert.strictEqual(vars(es[k]), vars(en[k]), `${ns}.${k}: same {variables} in both languages`);
    }
  });

  it('the supervisor button and the supervisable check bring their keys in both languages', () => {
    const esT = read('bond-titlebar', 'es');
    const enTb = read('bond-titlebar', 'en');
    for (const k of ['supervisor', 'supervisor.tooltip', 'supervisor.tooltip_unknown', 'supervisor.pending_one', 'supervisor.pending_other']) {
      assert.ok(esT[k], `es: bond-titlebar.${k}`);
      assert.ok(enTb[k], `en: bond-titlebar.${k}`);
    }
    assert.strictEqual(esT.supervisor, 'Supervisor');
    assert.strictEqual(enTb.supervisor, 'Supervisor');
    const esB = read('bond-board', 'es');
    const enB = read('bond-board', 'en');
    for (const k of ['create.supervisable', 'create.supervisable.hint', 'create.summary.supervisable_yes', 'create.summary.supervisable_no']) {
      assert.ok(esB[k], `es: bond-board.${k}`);
      assert.ok(enB[k], `en: bond-board.${k}`);
    }
    // The plural pairs exist for the badge tooltip (count 1 vs many).
    assert.match(String(esT['supervisor.pending_one']), /\{count\}/);
    assert.match(String(enTb['supervisor.pending_other']), /\{count\}/);
  });
});

describe('bond-titlebar: the «Supervisor» button and the pending badge (source wiring)', () => {
  const src = fs.readFileSync(path.join(modsDir, 'bond-titlebar', 'main.js'), 'utf8');

  it('asks bond-supervisor to open from the central console (no modal), next to «Agentes»', () => {
    // Rediseño supervisor-de-la-factoria (P3 del port): el botón ya no abre un diálogo modal;
    // captura la disposición previa, lleva el lateral al supervisor, revela la consola y pide
    // la apertura con la señal shared (bond-supervisor la atiende una sola vez por valor).
    assert.match(src, /id\("bt-supervisor"\)/, 'the button has its id');
    assert.ok(!/openOverlay\(\{ mod: "bond-supervisor"/.test(src), 'the supervisor modal is gone');
    assert.match(src, /\.on_click\(\(\) => this\.openSupervisor\(\)\)/);
    assert.match(src, /setShared\("bond\.supervisor\.return", captureReturnState\(/, 'the previous arrangement is captured for «← Volver»');
    assert.match(src, /\["layout\.select", \{ stack: "agents-body", child: "supervisor-panel" \}\]/, 'the sidebar alternates to the supervisor');
    assert.match(src, /\["layout\.show", \{ id: "console" \}\]/, 'the central console is revealed');
    assert.match(src, /\["layout\.resize", \{ id: "board", px: 38 \}\]/, 'the board shrinks as in the session mode');
    assert.match(src, /setShared\("bond\.supervisor\.open", Date\.now\(\)\)/, 'bond-supervisor is asked with a timestamp (double click dedupes by value)');
    assert.ok(src.includes('this.agentsButton()'), 'the Agentes button stays');
    assert.ok(src.indexOf('this.agentsButton()') < src.indexOf('.child(this.supervisorButton())'), 'Supervisor renders right after Agentes');
    assert.ok(fs.existsSync(path.join(modsDir, 'bond-titlebar', 'supervisor.svg')), 'the mod ships its own icon');
  });

  it('the badge reads bond.supervisor_pending and shows «?» on failure — never a stale N', () => {
    assert.match(src, /shared\("bond\.supervisor_pending"\)/);
    assert.match(src, /const unknown = raw === "\?"/, 'the "?" the supervisor mod puts on a failed GET is recognized');
    assert.match(src, /const hasPending = !unknown && Number\.isFinite\(pending\) && pending > 0/);
    assert.match(src, /id\("bt-supervisor-badge"\)/);
    assert.match(src, /\.child\(unknown \? "\?" : String\(pending\)\)/, 'the badge shows ? when unknown, the count otherwise');
    // The three tooltips come from the catalogs (plain, unknown, {count} plural).
    assert.match(src, /tr\("bond-titlebar\.supervisor\.tooltip_unknown"\)/);
    assert.match(src, /tr\("bond-titlebar\.supervisor\.pending", \{ count: pending \}\)/);
    assert.match(src, /tr\("bond-titlebar\.supervisor\.tooltip"\)/);
    assert.match(src, /tr\("bond-titlebar\.supervisor"\)/, 'the label comes from the catalog too');
  });
});

describe('bond-board: the «Supervisable» check in the new-ticket form (source wiring)', () => {
  const src = fs.readFileSync(path.join(modsDir, 'bond-board', 'main.js'), 'utf8');

  it('ticked by default, toggleable, and always sent in the POST body', () => {
    assert.match(src, /this\.supervisable = true;/, 'the create form opens with the check ticked');
    assert.match(src, /id\("ticket-supervisable"\)/, 'the check has its id');
    assert.match(src, /this\.supervisable = !this\.supervisable;/);
    // Both POST paths (repo/issue and PR kinds) carry the field explicitly.
    const passes = src.match(/supervisable: this\.supervisable,/g) ?? [];
    assert.strictEqual(passes.length, 2, 'both validateNewTicket calls send supervisable');
    assert.match(src, /tr\("bond-board\.create\.supervisable"\)/);
    assert.match(src, /tr\("bond-board\.create\.supervisable\.hint"\)/);
    assert.match(src, /create\.summary\.supervisable_yes/, 'the folded summary says supervisable sí/no');
  });
});

describe('supervisor entry (herdr-app check)', { skip: !hasHerdrApp() && 'bond-app not installed' }, () => {
  let scratch: string;

  before(() => {
    scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'supervisor-entry-'));
  });
  after(() => {
    fs.rmSync(scratch, { recursive: true, force: true });
  });

  const check = (dir: string) =>
    execFileSync(BOND_APP, ['check', dir, '--print-spec'], {
      env: { ...process.env, HERDR_APP_HOME: path.join(scratch, 'home'), BOND_LANGUAGE: 'en' },
      encoding: 'utf8',
      stdio: 'pipe',
      timeout: 60_000,
    });

  /** Copies a mod to a scratch dir, patches main.js (and optionally the props) and checks it. */
  const patched = (mod: string, name: string, replacements: Array<[string, string]>, view?: Record<string, unknown>) => {
    const dir = path.join(scratch, `${mod}-${name}`);
    fs.cpSync(path.join(modsDir, mod), dir, { recursive: true, filter: (s) => !/gpui-kit\.d\.ts$|jsconfig\.json$/.test(s) });
    const main = path.join(dir, 'main.js');
    let src = fs.readFileSync(main, 'utf8');
    if (view) src = src.replace(/(import \{[^}]*?)\bprops, /, '$1') + `\nfunction props() { return ${JSON.stringify(view)}; }\n`;
    for (const [find, replace] of replacements) {
      assert.ok(src.includes(find), `${name}: '${find}' found`);
      src = src.replace(find, replace);
    }
    fs.writeFileSync(main, src);
    return check(dir);
  };

  const PENDING = (value: unknown) => [['this.seenStats = null;', `this.seenStats = null; setShared("bond.supervisor_pending", ${JSON.stringify(value)});`]] as Array<[string, string]>;

  it('the bar shows the button; with pending proposals its badge counts them', () => {
    const plain = patched('bond-titlebar', 'bar-plain', []);
    assert.match(plain, /check passed/);
    assert.ok(plain.includes('bt-supervisor') && plain.includes('"Supervisor"'), 'the button is always there');
    assert.ok(!plain.includes('bt-supervisor-badge'), 'without the shared key: no badge');

    const three = patched('bond-titlebar', 'bar-pending', PENDING(3));
    assert.match(three, /check passed/);
    assert.ok(three.includes('bt-supervisor-badge'), 'the badge appears');
    assert.ok(three.includes('3 proposals awaiting approval'), 'the tooltip counts the pending');
  });

  it('a failed network ("?") turns the badge into «?»: no stale number, no pending tooltip', () => {
    const unknown = patched('bond-titlebar', 'bar-unknown', PENDING('?'));
    assert.match(unknown, /check passed/);
    assert.ok(unknown.includes('bt-supervisor-badge'), 'the badge stays, as «?»');
    assert.ok(unknown.includes("couldn't check whether proposals are pending"), 'the unknown tooltip says so');
    assert.ok(!unknown.includes('proposals awaiting approval'), 'a stale count is never shown');
  });

  it('the new-ticket form carries the ticked «Supervisable» check and its summary', () => {
    const plain = patched('bond-board', 'create', [], { view: 'create', overlay: 'o1' });
    assert.match(plain, /check passed/);
    assert.ok(plain.includes('supervisable yes'), 'the folded summary announces it (ticked by default)');

    const opts = patched('bond-board', 'create-opts', [['this.optionsOpen = false;', 'this.optionsOpen = true;']], { view: 'create', overlay: 'o1' });
    assert.match(opts, /check passed/);
    assert.ok(opts.includes('ticket-supervisable'), 'the check is in the options box');
    assert.ok(opts.includes('Supervisable (the factory supervisor watches it)') && opts.includes('the supervisor can help'), 'its label and hint');

    const unticked = patched('bond-board', 'create-unticked', [['this.supervisable = true;', 'this.supervisable = false;']], { view: 'create', overlay: 'o1' });
    assert.match(unticked, /check passed/);
    assert.ok(unticked.includes('supervisable no'), 'unticked: the folded summary says so');
    const untickedOpts = patched('bond-board', 'create-unticked-opts', [
      ['this.optionsOpen = false;', 'this.optionsOpen = true;'],
      ['this.supervisable = true;', 'this.supervisable = false;'],
    ], { view: 'create', overlay: 'o1' });
    assert.match(untickedOpts, /check passed/);
    assert.ok(untickedOpts.includes('ticket-supervisable'), 'the check stays in the box, unticked');
    assert.ok(!untickedOpts.includes('the supervisor can help'), 'unticked: no hint');
  });
});

it('a second entry after hiding the sidebar keeps the original console, size and focus', () => {
  const state = new Map<string, any>([['bond.selected_ticket', 'T'], ['bond.selected_run', 'R']]);
  const tree = { children: [
    { id: 'board', size: { weight: 4 } }, { id: 'console', hidden: true },
    { id: 'agents', hidden: true }, { id: 'main', hidden: true },
  ] };
  let focus = { space: 's1', tab: 'tab1', pane: 'p1' };
  const bar = loadView('bond-titlebar', {
    layout: () => tree, focused: () => focus, run() {},
    shared: (k: string) => structuredClone(state.get(k)),
    setShared: (k: string, v: unknown) => state.set(k, structuredClone(v)),
  });
  bar.openSupervisor();
  const origin = state.get('bond.supervisor.return');
  assert.deepStrictEqual([origin.agentsShown, origin.mainShown, origin.consoleShown], [false, false, false]);
  assert.deepStrictEqual([origin.ticket, origin.run, origin.tab], ['T', 'R', 'tab1']);
  Object.assign(tree.children[0], { size: { px: 38 } });
  tree.children[1].hidden = false;
  focus = { space: 's2', tab: 'tab2', pane: 'p2' };
  bar.openSupervisor();
  assert.deepStrictEqual(state.get('bond.supervisor.return'), origin);
  state.delete('bond.supervisor.return');
  bar.openSupervisor();
  assert.strictEqual(state.get('bond.supervisor.return').pane, 'p2');
});
