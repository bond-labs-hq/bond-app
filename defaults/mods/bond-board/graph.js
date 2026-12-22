// A terminal, an agent and a git checkout all have shorter lifetimes than a
// ticket. Only declared ticket IDs create edges. Derive the reverse index once.
export function relationships(tickets) {
  const links = new Map(tickets.map(t => [t.id, {
    requires: t.depends_on ?? [], accepted: t.delivery_accepted === true,
    next: [], waitingFor: [], supportsLinks: Array.isArray(t.depends_on),
  }]));
  for (const [id, link] of links) {
    for (const key of link.requires) {
      const parent = links.get(key);
      if (parent) parent.next.push(id);
      if (!parent?.accepted) link.waitingFor.push(key);
    }
  }
  return links;
}

export function needsReply(run) {
  return run?.state === "waiting" && /^(Esperando respuesta:|gru necesita a una persona|Waiting for (?:a )?(?:reply|response))/i.test(run.failure_reason ?? "");
}

export function locationOf(card) {
  if (card.hostPath) return card.hostPath.split(/[\\/]/).filter(Boolean).pop() || card.hostPath;
  return card.hub?.label || card.repo || card.id;
}

// Weak component of the selection. A join should show both of its inputs even
// when we came from only one branch. Longest-path levels put every arrow forward.
export function ticketGraph(cards, selected) {
  const byId = new Map(cards.map(c => [c.id, c]));
  const component = new Set([selected]);
  for (const id of component) {
    const card = byId.get(id);
    if (!card) continue;
    for (const key of [...card.requires, ...card.next]) if (byId.has(key)) component.add(key);
  }
  const queue = [], depth = new Map(), degree = new Map();
  for (const id of component) {
    const card = byId.get(id);
    if (!card) continue;
    const count = card.requires.filter(key => byId.has(key)).length;
    degree.set(id, count);
    if (!count) queue.push(id);
  }
  const levels = [];
  for (const id of queue) {
    const card = byId.get(id);
    const rank = depth.get(id) || 0;
    (levels[rank] ??= []).push(card);
    for (const child of card.next) {
      depth.set(child, Math.max(rank + 1, depth.get(child) || 0));
      degree.set(child, degree.get(child) - 1);
      if (!degree.get(child)) queue.push(child);
    }
  }
  return levels;
}

// Center the lanes. Long edges go through an empty channel below the nodes
// rather than cutting across the contents of an intermediate ticket.
export function graphLayout(levels, width, zoom, viewportHeight = 0) {
  const gap = 54, pad = 24, h = Math.round(150 * zoom), pitch = h + 24;
  const w = Math.round(Math.max(174, Math.min(244, (width - 2 * pad + gap) / levels.length - gap)) * zoom);
  const height = Math.max(1, ...levels.map(l => l.length)) * pitch;
  const nodes = [], edges = [], pos = new Map();
  levels.forEach((lane, i) => lane.forEach((card, j) => {
    const node = { card, rank: i, x: pad + i * (w + gap), y: pad + (height - pitch * lane.length) / 2 + pitch * j };
    nodes.push(node);
    pos.set(card.id, node);
  }));
  let extra = 0;
  for (const to of nodes) {
    for (const id of to.card.requires) {
      const from = pos.get(id);
      if (!from) continue;
      const via = to.rank - from.rank > 1 ? height + pad + (extra += 12) : null;
      edges.push({ from, to, via });
    }
  }
  const contentWidth = 2 * pad + levels.length * (w + gap) - gap;
  const contentHeight = height + 2 * pad + extra;
  const dx = Math.max(0, Math.floor((width - contentWidth) / 2));
  const dy = Math.max(0, Math.floor((viewportHeight - contentHeight) / 2));
  for (const node of nodes) {
    node.x += dx;
    node.y += dy;
  }
  for (const edge of edges) if (edge.via) edge.via += dy;
  return { nodes, edges, w, h, width: contentWidth + 2 * dx, height: contentHeight + 2 * dy };
}

// Kanvas is untrusted input. Only project IDs and declared prerequisites are
// consumed. No commands, workflow states, agent instructions or approvals.
export function kanvasTasks(text) {
  const data = JSON.parse(text);
  if (!Array.isArray(data?.tasks)) throw new Error("format");
  const tasks = new Map();
  for (const task of data.tasks) {
    const id = typeof task?.id === "string" && task.id.trim().toUpperCase();
    if (!id || tasks.has(id) || !Array.isArray(task.deps ?? [])) throw new Error("format");
    const deps = (task.deps ?? []).map(key => {
      if (typeof key !== "string" || !key.trim()) throw new Error("format");
      return key.trim().toUpperCase();
    });
    tasks.set(id, { id, title: String(task.title ?? id), deps });
  }
  const linked = new Set();
  for (const task of tasks.values()) {
    for (const key of task.deps) {
      if (!tasks.has(key) || key === task.id) throw new Error("format");
      linked.add(key);
      linked.add(task.id);
    }
  }
  return [...tasks.values()].filter(t => linked.has(t.id));
}

export function importChanges(tasks, mapping, tickets) {
  const byId = new Map(tickets.map(t => [t.id, t]));
  const changes = [];
  for (const task of tasks) {
    const ticket = byId.get(mapping.get(task.id));
    if (!ticket) continue;
    const expected = ticket.depends_on ?? [];
    const next = new Set(expected);
    for (const key of task.deps) {
      const id = mapping.get(key);
      if (byId.has(id)) next.add(id);
    }
    if (next.size > expected.length) changes.push({ ticket_id: ticket.id, expected, depends_on: [...next] });
  }
  return changes;
}
