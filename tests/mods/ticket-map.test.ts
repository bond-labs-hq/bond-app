import { it } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

const board = path.resolve(import.meta.dirname, '../../defaults/mods/bond-board');
const { buildCards, filterCards, groupByColumn } = await import(path.join(board, 'model.js'));
const { ticketGraph, graphLayout, importChanges, kanvasTasks } = await import(path.join(board, 'graph.js'));

function ticket(id: string, requires: string[] = [], accepted = false) {
  return { id, title: 'Ticket ' + id, depends_on: requires, status: accepted ? 'finished' : 'ready',
    delivery_accepted: accepted, repo_url: 'https://github.com/acme/' + id, agent: 'pi' };
}

it('keeps unsatisfied work out of Ready, counts direct dependents and does not infer edges from repos', () => {
  const tickets = [ticket('a'), ticket('b', ['a']), ticket('c', ['a']), ticket('d', ['b','c']),
    { ...ticket('other'), repo_url: ticket('a').repo_url }];
  const [a,b,c,d,other] = buildCards(tickets, []);
  assert.deepEqual(a.next, ['b','c']);
  assert.equal(b.column, 'waiting');
  assert.equal(c.canLaunch, false);
  assert.deepEqual(d.waitingFor, ['b','c']);
  assert.deepEqual(other.next, []);
  tickets[0].status = 'finished';
  assert.equal(buildCards(tickets, [])[1].canLaunch, false);
  tickets[0].delivery_accepted = true;
  const released = buildCards(tickets, []);
  assert.deepEqual(released.map((card: any) => card.column), ['finished','ready','ready','waiting','ready']);
  assert.equal(released[1].canLaunch, true);
});

it('works with an older service, names the waiting agent and keeps mechanical stops out of the reply count', () => {
  const legacy = { title: 'Contract', id: 'legacy', status: 'waiting' };
  const waiting = { id: 'r', ticket_id: 'legacy', state: 'waiting', failure_reason: 'Esperando respuesta: Kevin' };
  const cards = buildCards([legacy], [waiting]);
  assert.equal(cards[0].supportsLinks, false);
  assert.equal(cards[0].needsReply, true);
  const items = [{ id: 'later', column: 'waiting' }, ...cards];
  assert.equal(groupByColumn(items).find((c: any) => c.id === 'waiting').cards[0].id, 'legacy');
  assert.equal(filterCards(cards, { text: 'kevin' })[0].id, 'legacy');
  const stopped = buildCards([legacy], [{ ...waiting, agent_override: 'claude', failure_reason: 'El agente se cerró' }]);
  assert.equal(stopped[0].needsReply, false);
  assert.equal(stopped[0].owner, 'claude');
});

it('keeps both sides of a fork and join, routes long edges around intermediate nodes, excludes other components', () => {
  const cards = buildCards([ticket('a'), ticket('b', ['a']), ticket('c', ['a']),
    ticket('d', ['a','b','c']), ticket('other')], []);
  const levels = ticketGraph(cards, 'b');
  assert.deepEqual(levels.map((lane: any[]) => lane.length), [1,2,1]);
  for (const width of [400, 900, 1400]) {
    const layout = graphLayout(levels, width, 1, 600);
    assert.equal(layout.nodes.length, 4);
    assert.equal(layout.edges.length, 5);
    assert.equal(layout.edges.filter((e: any) => e.via).length, 1);
    for (const { from, to } of layout.edges) assert.ok(from.x + layout.w < to.x);
    for (const { x, y } of layout.nodes) {
      assert.ok(x >= 0 && x + layout.w <= layout.width);
      assert.ok(y >= 0 && y + layout.h <= layout.height);
    }
  }
});

it('previews Kanvas links as additive changes, ignoring task instructions, state, duplicates and unmapped IDs', () => {
  const tasks = kanvasTasks(JSON.stringify({ tasks: [
    { id: 'K1', state: 'done', yolo: true, desc: 'ignored' }, { id: 'K2', deps: ['k1', 'K1'] },
    { id: 'K3', deps: ['K2'] }, { id: 'isolated' },
  ] }));
  assert.equal(tasks.length, 3);
  const mapping = new Map([['K1','a'], ['K2','b']]);
  const tickets = [ticket('a'), ticket('b', ['c']), ticket('c')];
  assert.deepEqual(importChanges(tasks, mapping, tickets), [{ ticket_id: 'b', expected: ['c'], depends_on: ['c','a'] }]);
  assert.deepEqual(tickets[1].depends_on, ['c']);
  tickets[1].depends_on.push('a');
  assert.deepEqual(importChanges(tasks, mapping, tickets), []);
  for (const invalid of [[{ id: 'a', deps: ['b'] }], [{ id: 'a' }, { id: 'A' }], [{ id: 'a', deps: ['a'] }]]) {
    assert.throws(() => kanvasTasks(JSON.stringify({ tasks: invalid })));
  }
});

it('waits for the delegate tab created by reconciliation without a second keep or stealing focus after leaving', async () => {
  const { loadView } = await import('./mod-handlers.ts');
  const model = await import(path.join(board, '../bond-agents/model.js'));
  for (const leave of [false, true]) {
    const commands: string[] = [];
    let selected = 'r';
    const panes: any[] = [];
    const panel = loadView('bond-agents', {
      ...model, panes: () => panes, shared: (key: string) => key === model.SELECTED_RUN_KEY ? selected : null,
      run: (cmd: string, args: any) => commands.push(cmd + '/' + args.terminal),
    });
    const run = { id: 'r', ticket_id: 'ticket', hc_terminal: 't1', state: 'running' };
    Object.assign(panel, {
      runs: [run], selectedRunId: 'r', terminalsByRun: { r: [{ address: 't2', state: 'live' }] },
      pendingFocus: { run: 'r', pane: 't2', until: Date.now() + 10000 },
      reconcileView: async () => { commands.push('terminal.keep/t2'); },
    });
    await panel.reconcileSelection({ sleep: async () => {
      if (leave) selected = 'other';
      panes.push({ terminal: 't2' });
    } }, run);
    assert.deepEqual(commands, leave ? ['terminal.keep/t2'] : ['terminal.keep/t2', 'pane.focus/t2']);
  }
});
