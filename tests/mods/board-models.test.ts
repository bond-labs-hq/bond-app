// The board's and agents' models (bond-board, bond-agents), moved from bond-orchestrator's
// tests/unit (azure-repos, azure-run, docker-in-run, jira-p2, loop-ticket, p1-debt, p2-debt)
// when the mods moved into Bond. The orchestrator keeps the server-side halves.
import { describe, it } from 'node:test';
import assert from 'node:assert';
import path from 'node:path';
import { enT } from './i18n-en.ts';
import { loadView } from './mod-handlers.ts';

const mods = path.join(import.meta.dirname, '..', '..', 'defaults', 'mods');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const board: any = await import(path.join(mods, 'bond-board', 'model.js'));
board.setTranslator(enT); // bond-board's texts in English
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const agentsModel: any = await import(path.join(mods, 'bond-agents', 'model.js'));
const boardModel = board;
const SUB_A = '11111111-1111-1111-1111-111111111111';
const SUB_B = '22222222-2222-2222-2222-222222222222';

describe('docker-in-run: the new-ticket form', () => {
  it('el alta manda docker siempre: activado salvo que se desmarque (decisión 2026-11-25)', async () => {
    const form = { title: 't', agent: 'pi', base: 'main', budget: '1', timeout: '20', mode: 'repo', repo: 'https://github.com/o/r.git' };
    assert.strictEqual(board.validateNewTicket({ ...form, docker: true }).body.docker, true);
    assert.strictEqual(board.validateNewTicket({ ...form, docker: false }).body.docker, false);
    assert.strictEqual(board.validateNewTicket(form).body.docker, true, 'sin tocar: activado');
  });

});

describe('host tickets: «Sin contenedor (en este equipo)» (decision 2026-12-09)', () => {
  const form = { title: 't', agent: 'pi', base: 'main', budget: '1', timeout: '20', mode: 'repo', repo: 'https://github.com/o/r.git' };

  it('sends host and nothing that only exists inside a container', () => {
    const { body, errors } = board.validateNewTicket({
      ...form, host: true, docker: true, host_browser: true, compress_context: true, azure_login: true, azure_subscription: SUB_A,
    });
    assert.deepStrictEqual(errors, {});
    assert.strictEqual(body.host, true);
    assert.strictEqual(body.docker, false);
    for (const k of ['host_browser', 'compress_context', 'azure_login', 'azure_subscription']) assert.ok(!(k in body), k);
  });

  it('sends no container memory', () => {
    const r = board.validateNewTicket({ ...form, host: true, memory_gib: '8' });
    assert.deepStrictEqual(r.errors, {});
    assert.ok(!('memory_gib' in r.body));
    assert.strictEqual(board.validateNewTicket({ ...form, memory_gib: '8' }).body.memory_gib, 8);
  });

  it("pi keeps its own model on this computer: Bond's model is not sent", () => {
    assert.ok(!('model' in board.validateNewTicket({ ...form, host: true, model: 'halo/gufo-qwen4' }).body));
    assert.strictEqual(board.validateNewTicket({ ...form, model: 'halo/gufo-qwen4' }).body.model, 'halo/gufo-qwen4');
  });

  it('a normal ticket does not carry host and keeps its options', () => {
    const { body } = board.validateNewTicket({ ...form, host_browser: true });
    assert.ok(!('host' in body));
    assert.strictEqual(body.docker, true);
    assert.strictEqual(body.host_browser, true);
  });

  it('a host run card opens its shell on this computer: no docker exec, tunnels or container upgrade', () => {
    const runs = [
      { id: 'r-h', ticket_id: 't-h', state: 'waiting', hc_machine: 'bond-r-h', host_dir: '/home/p/.bond-app/runs/r-h' },
      { id: 'r-c', ticket_id: 't-c', state: 'waiting', container_name: 'bond-app-r-c', hc_machine: 'bond-r-c' },
    ];
    const tickets = [
      { id: 't-h', title: 'On host', repo_url: 'https://github.com/o/r', host: true },
      { id: 't-c', title: 'In container', repo_url: 'https://github.com/o/r' },
    ];
    const cs = board.buildCards(tickets, runs);
    const h = cs.find((c: { id: string }) => c.id === 't-h');
    const c = cs.find((x: { id: string }) => x.id === 't-c');
    assert.strictEqual(h.host, true);
    assert.strictEqual(h.hostDir, '/home/p/.bond-app/runs/r-h');
    assert.strictEqual(h.canShell, true);
    assert.strictEqual(h.containerCommand, null);
    assert.strictEqual(h.canTunnel, false);
    assert.strictEqual(h.canUpgrade, false);
    assert.strictEqual(c.host, false);
    assert.strictEqual(c.canTunnel, true);
    assert.strictEqual(c.canUpgrade, true);
  });

  it('tildePath shows a folder under the home with «~»; anything else as it is', () => {
    assert.strictEqual(board.tildePath('/home/p/code/app', '/home/p'), '~/code/app');
    assert.strictEqual(board.tildePath('/home/p', '/home/p/'), '~');
    assert.strictEqual(board.tildePath('/home/pp/app', '/home/p'), '/home/pp/app');
    assert.strictEqual(board.tildePath('/srv/app', ''), '/srv/app');
  });

  it('a Dockerless ticket in a host folder (host_path) is on this computer too: its folder, no container', () => {
    const runs = [{ id: 'r-p', ticket_id: 't-p', state: 'waiting', hc_terminal: 'local/t3' }];
    const tickets = [{ id: 't-p', title: 'In a folder', repo_url: '', host_path: '/home/p/code/app' }];
    const [p] = board.buildCards(tickets, runs);
    assert.strictEqual(p.host, true);
    assert.strictEqual(p.hostPath, '/home/p/code/app');
    assert.strictEqual(p.hostDir, '/home/p/code/app');
    assert.strictEqual(p.containerCommand, null);
    assert.strictEqual(p.canTunnel, false);
    assert.strictEqual(p.canUpgrade, false);
  });
});

describe('jira-p2: provider switch', () => {
    it('bond-board resetIssueProviderState clears stale Jira results on provider switch (review F7)', () => {
      const b = {
        assignedPool: [{ key: 'X-1' }],
        issuePanel: 'jira',
        issues: [1, 2],
        reposError: 'x',
        jiraResults: [{ key: 'STALE-1' }],
      };
      board.resetIssueProviderState(b);
      assert.strictEqual(b.assignedPool, null);
      assert.strictEqual(b.issuePanel, null);
      assert.strictEqual(b.issues, null);
      assert.strictEqual(b.reposError, null);
      assert.strictEqual(b.jiraResults, null, 'search results must not survive a provider switch');
    });
});


describe('«Modo loop» in the new-ticket form (LOOP P1)', () => {
  it('sends loop only when ticked, on a hub, with its iterations or «sin límite»', async () => {
    const hub = { title: 't', agent: 'pi', budget: '1', timeout: '0', mode: 'hub', hub: 'https://github.com/o/hub' };
    const repo = { title: 't', agent: 'pi', budget: '1', timeout: '0', mode: 'repo', repo: 'https://github.com/o/r.git' };
    assert.deepEqual(board.validateNewTicket({ ...repo, host: true, loop: true, loop_unlimited: true }).body.loop, { enabled: true, max_iterations: null });
    assert.strictEqual(board.validateNewTicket(hub).body.loop, undefined, 'unticked: not sent');
    assert.deepStrictEqual(board.validateNewTicket({ ...hub, loop: true, loop_max: '12' }).body.loop, { enabled: true, max_iterations: 12 });
    assert.deepStrictEqual(board.validateNewTicket({ ...hub, loop: true, loop_max: 'x', loop_unlimited: true }).body.loop, { enabled: true, max_iterations: null });
    assert.match(board.validateNewTicket({ ...hub, loop: true, loop_max: '0' }).errors.loop, /from 1 to 1000/);
    assert.match(board.validateNewTicket({ ...repo, loop: true, loop_max: '5' }).errors.loop, /on hub tickets/);
    assert.deepStrictEqual(board.validateNewTicket({ ...repo, kind: 'pr', source_pr_url: 'https://github.com/o/hub/pull/1', is_hub: true, loop: true, loop_max: '3' }).body.loop, { enabled: true, max_iterations: 3 });
  });
});

describe('p1-debt: waiting labels and the team engine field', () => {
    it('agents panel model and board card model format as "En espera" and never output "idle-waiting"', () => {
      // 1. Agents model
      const sections = agentsModel.buildAgentsSections(
        [{ id: 'run-1', ticket_id: 't-1', state: 'waiting' }],
        [{ id: 't-1', title: 'Task 1', mode: 'hub' }],
        'run-1',
        {
          'run-1': [
            {
              repo: 'orquestador',
              state: 'bloqueado',
              agent: { name: 'hub leader', status: 'en espera' },
            },
            {
              repo: 'orquestador-legacy',
              state: 'bloqueado',
              agent: { name: 'hub leader', status: 'idle-waiting' },
            },
          ],
        }
      );

      assert.strictEqual(sections[0].rows[0].agentStatus, 'en espera');
      assert.strictEqual(sections[0].rows[0].style.label, 'bond-agents.state.waiting');
      assert.strictEqual(sections[0].rows[0].style.icon, '⏳');

      // Legacy fallback also formats cleanly as en espera
      assert.strictEqual(sections[0].rows[1].agentStatus, 'en espera');
      assert.strictEqual(sections[0].rows[1].style.label, 'bond-agents.state.waiting');

      // 2. Board card label
      const label1 = boardModel.agentStateLabel({ state: 'waiting' }, { status: 'en espera' });
      assert.strictEqual(label1, 'agent: waiting');

      const labelLegacy = boardModel.agentStateLabel({ state: 'waiting' }, { status: 'idle-waiting' });
      assert.strictEqual(labelLegacy, 'agent: waiting');
      assert.ok(!labelLegacy.includes('idle-waiting'));
    });

  describe('Criterion 5: El campo «Motor de equipo» solo aparece en tickets de modo hub', () => {
    it('validateNewTicket ignores team_engine when mode is repo', () => {
      const baseForm = {
        title: 'Single Repo Ticket',
        agent: 'pi',
        base: 'main',
        budget: '10',
        timeout: '30',
      };

      // In repo mode: team_engine is stripped
      const resRepo = boardModel.validateNewTicket({
        ...baseForm,
        mode: 'repo',
        repo: 'https://github.com/org/single.git',
        team_engine: 'hc',
      });
      assert.strictEqual(resRepo.ok, true);
      assert.strictEqual(resRepo.body.team_engine, undefined, 'team_engine must not be present on repo mode tickets');

      // In hub mode: team_engine is preserved
      const resHub = boardModel.validateNewTicket({
        ...baseForm,
        mode: 'hub',
        hub: 'https://github.com/org/hub.git',
        team_engine: 'herdr',
      });
      assert.strictEqual(resHub.ok, true);
      assert.strictEqual(resHub.body.team_engine, 'herdr', 'team_engine is preserved on hub tickets');

      // In list mode: team_engine is preserved
      const resList = boardModel.validateNewTicket({
        ...baseForm,
        mode: 'list',
        repos: 'https://github.com/org/r1.git\nhttps://github.com/org/r2.git',
        team_engine: 'hc',
      });
      assert.strictEqual(resList.ok, true);
      assert.strictEqual(resList.body.team_engine, 'hc', 'team_engine is preserved on list tickets');
    });
  });
});


describe('P2 Acceptance Criterion 6: B-2 (board push destinations for existing hub)', () => {
  const hubTicket = {
    id: 't-hub-p2',
    title: 'Hub Ticket',
    repo_url: 'https://github.com/org/sandbox-hub.git',
    hub_url: 'https://github.com/org/sandbox-hub.git',
    hub_base: 'main',
    mode: 'hub',
    repos: [
      { url: 'https://github.com/org/repo-a.git', base_branch: 'main' },
      { url: 'https://github.com/org/repo-b.git', base_branch: 'develop' },
    ],
    target_branch: 'feat/t-hub-p2',
    base_branch: 'main',
    budget_usd: 1,
    timeout_minutes: 20,
    agent: 'pi',
    verify_commands: [],
    bondify: true,
    repo_agents: {},
    status: 'ready',
    created_at: '2026-11-17T10:00:00Z',
    updated_at: '2026-11-17T10:00:00Z',
  };

  const hubRun = {
    id: 'r-hub-p2',
    ticket_id: 't-hub-p2',
    state: 'running',
    cost_usd: 0,
    created_at: '2026-11-17T10:00:00Z',
    updated_at: '2026-11-17T10:00:00Z',
    hub_analysis: {
      status: 'ready',
      hub: 'sandbox-hub',
      created: false,
      repos: [
        { name: 'repo-a', path: 'repos/repo-a', url: 'https://github.com/org/repo-a.git', base: 'main', link: 'submodule' },
        { name: 'repo-b', path: 'repos/repo-b', url: 'https://github.com/org/repo-b.git', base: 'develop', link: 'submodule' },
      ],
      gaps: [],
      warnings: [],
      agent_summary: 'ok',
      checked_at: '2026-11-17T10:00:00Z',
    },
  };

  it('hubPushDestinations returns destinations fixed by hub.toml for an existing hub', () => {
    const dests = board.hubPushDestinations(hubTicket, hubRun);
    assert.deepStrictEqual(dests, [
      { name: 'repo-a', url: 'https://github.com/org/repo-a.git', base: 'main' },
      { name: 'repo-b', url: 'https://github.com/org/repo-b.git', base: 'develop' },
      { name: 'hub', url: 'https://github.com/org/sandbox-hub.git', base: 'main', hub: true },
    ]);
  });

  it('hubPushDestinations returns empty array for single repo ticket', () => {
    const singleTicket = { ...hubTicket, hub_url: null, mode: 'single', repos: [] };
    assert.deepStrictEqual(board.hubPushDestinations(singleTicket, null), []);
  });

  it('buildCards includes destinations on card for existing hub ticket', () => {
    const cards = board.buildCards([hubTicket], [hubRun]);
    assert.strictEqual(cards.length, 1);
    assert.ok(cards[0].destinations);
    assert.strictEqual(cards[0].destinations.length, 3);
    assert.strictEqual(cards[0].destinations[0].name, 'repo-a');
    assert.strictEqual(cards[0].destinations[2].name, 'hub');
  });
});

describe('azure-repos: the new-ticket form', () => {
  it('el alta acepta URL de Azure Repos', async () => {
    const form = { title: 't', agent: 'pi', base: 'main', budget: '1', timeout: '20', mode: 'repo' };
    assert.strictEqual(board.validateNewTicket({ ...form, repo: 'https://dev.azure.com/acme/Web%20App/_git/front' }).ok, true);
    assert.strictEqual(board.validateNewTicket({ ...form, repo: 'https://dev.azure.com/acme/front' }).ok, false);
    const hub = { ...form, mode: 'hub', hub: 'https://dev.azure.com/veltechai/NAVIS/_git/ismHUB', loop: true, loop_max: '5' };
    const ok = board.validateNewTicket(hub);
    assert.strictEqual(ok.ok, true, JSON.stringify(ok.errors));
    assert.strictEqual(ok.body.hub_url, hub.hub);
    assert.deepStrictEqual(ok.body.loop, { enabled: true, max_iterations: 5 });
    assert.ok(board.validateNewTicket({ ...hub, hub: 'https://dev.azure.com/acme/hub' }).errors.hub);
  });

  it('builds the devcontainer/hub query for GitHub (owner/repo) and Azure Repos (url)', async () => {
    assert.deepStrictEqual(board.repoCheckQuery('https://github.com/o/hub.git', 'dev'), { key: 'o/hub@dev', label: 'o/hub', query: 'owner=o&repo=hub&ref=dev' });
    const az = board.repoCheckQuery('https://dev.azure.com/veltechai/NAVIS/_git/ismHUB');
    assert.deepStrictEqual(az, { key: 'https://dev.azure.com/veltechai/NAVIS/_git/ismHUB@', label: 'ismHUB', query: 'url=https%3A%2F%2Fdev.azure.com%2Fveltechai%2FNAVIS%2F_git%2FismHUB' });
    assert.match(board.repoCheckQuery('https://org.visualstudio.com/Proj/_git/repo', 'main').query, /^url=.*&ref=main$/);
    assert.strictEqual(board.repoCheckQuery('https://gitlab.com/o/r'), null);
    assert.strictEqual(board.repoCheckQuery(''), null);
  });
});

describe('azure-run: the new-ticket form', () => {
  it('the form sends it only when ticked, with the subscription when one was picked', async () => {
    const form = { title: 't', agent: 'pi', base: 'main', budget: '1', timeout: '0', mode: 'repo', repo: 'https://github.com/o/r.git' };
    assert.strictEqual(board.validateNewTicket(form).body.azure_login, undefined);
    assert.strictEqual(board.validateNewTicket({ ...form, azure_login: true }).body.azure_login, true);
    assert.strictEqual(board.validateNewTicket({ ...form, azure_login: true }).body.azure_subscription, undefined, 'the default of Ajustes');
    assert.strictEqual(board.validateNewTicket({ ...form, azure_login: true, azure_subscription: SUB_B }).body.azure_subscription, SUB_B);
    assert.strictEqual(board.validateNewTicket({ ...form, azure_login: false, azure_subscription: SUB_B }).body.azure_subscription, undefined);
  });
  it('groups subscriptions by tenant, defaults to the session’s, and a tenant pick narrows the subscriptions', async () => {
    const T1 = 'aaaaaaaa-0000-0000-0000-000000000001';
    const T2 = 'bbbbbbbb-0000-0000-0000-000000000002';
    const session = {
      configured: true,
      subscription: { id: SUB_B, name: 'Prod' },
      subscriptions: [
        { id: SUB_A, name: 'Dev', tenant_id: T1, tenant_name: 'Contoso' },
        { id: SUB_B, name: 'Prod', tenant_id: T1, tenant_name: 'Contoso' },
        { id: '33333333-3333-3333-3333-333333333333', name: 'Cliente', tenant_id: T2 },
      ],
    };
    const def = board.azureChoices(session);
    assert.deepStrictEqual(def.tenants, [{ id: T1, label: 'Contoso' }, { id: T2, label: 'tenant bbbbbbbb' }]);
    assert.deepStrictEqual([def.tenant, def.subscription, def.subs.length], [T1, SUB_B, 2], 'the session’s default');
    const other = board.azureChoices(session, T2);
    assert.deepStrictEqual([other.tenant, other.subscription, other.subs.map((x: any) => x.name)], [T2, '33333333-3333-3333-3333-333333333333', ['Cliente']]);
    assert.strictEqual(board.azureChoices(session, T1, SUB_A).subscription, SUB_A);
    assert.strictEqual(board.azureChoices(session, T2, SUB_A).subscription, '33333333-3333-3333-3333-333333333333', 'a subscription of another tenant is not kept');
    assert.deepStrictEqual(board.azureChoices({ configured: false }), { tenants: [], tenant: null, subs: [], subscription: null });
  });
});

describe('create handler: manual and PR tickets', () => {
  for (const kind of ['scratch', 'pr']) for (const agent of ['pi', 'claude']) {
    it(`${kind} · ${agent}: validate before saving and ignore a second click while busy`, async () => {
      const posts: any[] = [];
      const tasks: Promise<void>[] = [];
      const cx = { notify() {}, spawn(fn: () => Promise<void>) { tasks.push(fn()); } };
      const form = loadView('bond-board', {
        ...board, tr: enT, props: () => ({}), notify() {}, setShared() {}, closeOverlay() {},
        api: async (route: string, options: any) => { posts.push({ route, ...options }); return {}; },
      });
      const field = (v: string) => ({ value: () => v });
      Object.assign(form, {
        createKind: kind, agent, mode: 'repo', host: true, supervisable: false, selectedModel: 'container/model',
        setup: { models: ['container/model'] }, listRepos: [], story: field('first\nsecond'),
        fields: { title: field(''), repo: field('https://github.com/o/r.git'), issue: field(''),
          hub: field(''), base: field(''), budget: field('2'), memory: field('8'), timeout: field('0'), loopMax: field('10') },
      });
      form.create(cx);
      assert.ok(form.errors.title);
      assert.ok(!form.busy && !posts.length);
      form.fields.title = field('Fix the scroll');
      if (kind === 'pr') {
        form.create(cx);
        assert.ok(form.errors.source_pr_url);
        form.pickedPr = { url: 'https://github.com/o/r/pull/42' };
      }
      form.create(cx);
      form.create(cx);
      await Promise.all(tasks);
      assert.strictEqual(posts.length, 1);
      const { route, method, body } = posts[0];
      assert.deepStrictEqual([route, method, body.agent, body.host, body.story], ['/tickets', 'POST', agent, true, 'first\nsecond']);
      assert.strictEqual(body.source_pr_url, form.pickedPr?.url);
      assert.equal(body.supervisable, false);
      assert.ok(!('model' in body) && !('memory_gib' in body));
    });
  }
});

describe('Local folder tickets', () => {
  const directory = '/tmp/Trabajo de Inés';
  const story = '  first\n' + 'next\n'.repeat(99);

  function dialog(view: string, rejectFirst = false) {
    const posts: Record<string, unknown>[] = [];
    const tasks: Promise<void>[] = [];
    const focus: unknown[] = [];
    const cx = {
      notify() {}, focus_handle() {},
      spawn(fn: (ctx: unknown) => Promise<void>) { tasks.push(fn(this)); },
    };
    const inputs = {
      new({ value = '' } = {}) {
        return {
          on() {}, set_auto_grow() {}, value: () => value,
          set_value(next: string) { value = next; },
          focus() { focus.push(this); },
        };
      },
    };
    const form = loadView('bond-board', {
      ...board, tr: enT, props: () => ({ view }), notify() {}, setShared() {}, closeOverlay() {},
      InputState: inputs, TextareaState: inputs, ScrollHandle: { new: () => ({ scroll_to_item(i: number) { focus.push(i); } }) },
      api: async (route: string, options: any) => {
        if (route !== '/tickets') return {};
        posts.push(options.body);
        if (rejectFirst && posts.length === 1) throw new Error("Field 'host_path' must point to an existing host directory");
        return {};
      },
    });
    form.init({}, cx);
    return { form, cx, posts, focus, settle: () => Promise.all(tasks) };
  }

  for (const agent of ['pi', 'claude']) {
    for (const host of [false, true]) {
      it(agent + ' only sends repository settings for the selected destination, host=' + host, async () => {
        const { form, cx, posts, settle } = dialog('create-dockerless');
        form.agent = agent;
        form.fields.title.set_value('Task');
        form.fields.hostPath.set_value(directory);
        form.changeKind('scratch', cx);
        form.fields.repo.set_value('https://github.com/o/r.git');
        form.fields.memory.set_value('8');
        form.fields.model.set_value('container/model');
        form.host = host;
        form.compressContext = true;
        form.create(cx);
        await settle();
        assert.equal(posts.length, 1);
        const [body] = posts;
        assert.equal(body.repo_url, 'https://github.com/o/r.git');
        assert.equal(body.host, host || undefined);
        assert.equal(body.memory_gib, host ? undefined : 8);
        assert.equal(body.model, !host && agent === 'pi' ? 'container/model' : undefined);
        assert.ok(!('host_path' in body) && !('compress_context' in body));
      });
    }

    it(agent + ' keeps the draft and sends the same six fields from either entry', async () => {
      for (const view of ['create', 'create-dockerless']) {
        const { form, cx, posts, settle } = dialog(view);
        assert.equal(form.createKind, view === 'create' ? 'scratch' : 'folder');
        assert.equal(form.supervisable, true);
        assert.equal(form.fields.timeout.value(), '0');
        form.agent = agent;
        form.fields.title.set_value(' Task ');
        form.story.set_value(story);
        form.fields.timeout.set_value('45');
        form.supervisable = false;
        form.fields.hostPath.set_value(directory);
        form.changeKind('scratch', cx);
        form.fields.repo.set_value('https://github.com/o/r.git');
        form.fields.memory.set_value('invalid');
        form.host = true;
        form.docker = true;
        form.loop = true;
        form.changeKind('folder', cx);
        form.create(cx);
        form.create(cx);
        await settle();
        assert.deepEqual(posts, [{ title: 'Task', agent, story, host_path: directory, timeout_minutes: 45, supervisable: false }]);
      }
    });
  }

  it('submits a folder loop only on request, preserving its limit across type changes', async () => {
    const { form, cx, posts, settle } = dialog('create-dockerless');
    form.fields.title.set_value('Loop');
    form.fields.hostPath.set_value(directory);
    assert.equal(form.loopAvailable(), true);
    assert.equal(form.loop, false);
    form.loop = true;
    form.loopTouched = true;
    form.fields.loopMax.set_value('0');
    form.create(cx);
    assert.match(form.errors.loop, /1 to 1000/);
    form.fields.loopMax.set_value('3');
    form.changeKind('scratch', cx);
    assert.equal(form.loop, false);
    form.host = true;
    assert.equal(form.hostAvailable(), true);
    assert.equal(form.loopAvailable(), true);
    form.changeKind('folder', cx);
    form.create(cx);
    await settle();
    assert.deepEqual(posts[0].loop, { enabled: true, max_iterations: 3 });
    assert.equal(posts[0].host, undefined);
  });

  it('blocks invalid submissions, focuses a rejected path and retries without losing the draft', async () => {
    const { form, cx, posts, focus, settle } = dialog('create-dockerless', true);
    form.create(cx);
    assert.ok(form.errors.title && form.errors.hostPath);
    assert.equal(focus.at(-1), form.fields.title);
    form.fields.title.set_value('Draft');
    form.story.set_value(story);
    form.fields.hostPath.set_value('../relative');
    form.create(cx);
    assert.match(form.errors.hostPath, /absolute/);
    form.fields.hostPath.set_value('/missing');
    form.fields.timeout.set_value('1441');
    form.create(cx);
    assert.deepEqual(focus.slice(-2), [4, form.fields.timeout]);
    assert.equal(form.optionsOpen, false);
    assert.deepEqual(posts, []);
    form.fields.timeout.set_value('0');
    form.create(cx);
    await settle();
    assert.equal(form.busy, false);
    assert.match(form.errors.hostPath, /does not exist/);
    assert.deepEqual(focus.slice(-2), [2, form.fields.hostPath]);
    form.fields.hostPath.set_value(directory);
    form.create(cx);
    await settle();
    assert.equal(posts.length, 2);
    assert.deepEqual(posts[1], { title: 'Draft', agent: 'pi', story, host_path: directory, timeout_minutes: 0, supervisable: true });
  });
});

it('opens advanced options, reveals the bottom of the form and focuses invalid memory', () => {
  const calls: unknown[] = [];
  const form = loadView('bond-board', { ...board, tr: enT });
  form.errors = { memory_gib: 'Invalid memory' };
  form.fields = { memory: { focus: () => calls.push('memory') } };
  form.createScroll = { scroll_to_item: (index: number) => calls.push(index) };
  form.revealCreateError();
  assert.equal(form.optionsOpen, true);
  assert.deepEqual(calls, [4, 'memory']);
});

it('keeps edits while resolving a PR and ignores an older response', async () => {
  const tasks: Promise<void>[] = [];
  const responses: ((value: unknown) => void)[] = [];
  const form = loadView('bond-board', {
    ...board, resolvePullRequest: () => new Promise(resolve => responses.push(resolve)),
    api() {}, tr: enT,
  });
  const control = () => {
    let value = '';
    return { value: () => value, set_value: (next: string) => { value = next; } };
  };
  form.fields = { title: control() };
  form.story = control();
  const cx = { notify() {}, spawn(fn: (ctx: unknown) => Promise<void>) { tasks.push(fn(this)); } };
  form.resolvePr('https://github.com/o/r/pull/41', cx);
  form.resolvePr('https://github.com/o/r/pull/42', cx);
  form.story.set_value('Historia escrita durante la consulta');
  responses[1]({ number: 42, title: 'PR 42', body: 'Descripción remota' });
  await tasks[1];
  responses[0]({ number: 41, title: 'PR anterior', body: 'Descripción anterior' });
  await tasks[0];
  assert.equal(form.pickedPr.number, 42);
  assert.equal(form.fields.title.value(), 'PR 42');
  assert.equal(form.story.value(), 'Historia escrita durante la consulta');
});

it('refreshes untouched source text and preserves an explicitly erased description', () => {
  const form = loadView('bond-board', { ...board, tr: enT });
  const control = () => {
    let value = '';
    return { value: () => value, set_value: (next: string) => { value = next; } };
  };
  form.fields = { title: control() };
  form.story = control();
  form.fillSourceDraft('First', 'Description');
  form.story.set_value('');
  form.fillSourceDraft('Second', 'New description');
  assert.equal(form.fields.title.value(), 'Second');
  assert.equal(form.story.value(), '');
});
