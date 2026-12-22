import { div, PathBuilder } from "gpui-kit";
import { h_flex, v_flex, Input, InputState } from "gpui-base";
import { t as tr, shared, setShared, theme, openOverlay, closeOverlay, pickFiles, readTextFile, run, settings } from "herdr";
import { api } from "./api.js";
import { UI, stateColor, focusable } from "./brand.js";
import { ticketGraph, graphLayout, locationOf, kanvasTasks, importChanges } from "./graph.js";

const label = (name, args) => tr("bond-board.map." + name, args);

function linkError(error) {
  const message = String(error.message ?? error);
  const known = new Map([
    ["Dependency cycle", "cycle"],
    ["Dependencies cannot connect different hubs", "hubs"],
    ["Dependencies changed. Reload the ticket and retry.", "changed"],
    ["Only ready or failed tickets can acquire new prerequisites", "removeOnly"],
    ["Review the latest finished delivery before accepting", "review"],
  ]);
  return known.has(message) ? label(known.get(message)) : message;
}

function connector(edge, layout, selected, t) {
  const { from, to, via } = edge;
  const x = from.x + layout.w, y = from.y + layout.h / 2;
  const end = to.x - 3, bottom = to.y + layout.h / 2;
  const active = selected === from.card.id || selected === to.card.id;
  const color = from.card.accepted ? stateColor(t, "running") : active ? t.accent : t.dim;
  const path = PathBuilder.stroke(active ? 2 : 1.4).move_to(x, y);
  if (via) {
    path.cubic_bezier_to(x + 24, via, x + 24, y, x, via)
      .line_to(end - 24, via).cubic_bezier_to(end, bottom, end, via, end - 24, bottom);
  } else {
    path.cubic_bezier_to(end, bottom, x + 28, y, end - 28, bottom);
  }
  path.move_to(end - 6, bottom - 4).line_to(end, bottom).line_to(end - 6, bottom + 4);
  return window.paint_path(path.build(), color).absolute().inset_0();
}

export const mapMethods = {
  // Inspecting a ticket must never select a terminal, open a launch dialog or
  // switch spaces. The sidebar fetches its own team for this preview.
  inspect(card, cx, map = this.mapOpen) {
    this.mapOpen = map;
    this.inspected = card.id;
    setShared("bond.board.inspect", card.id);
    try { run("layout.show", { id: "agents" }); } catch {}
    cx?.notify();
  },

  boardRequests(cards) {
    const request = shared("bond.board.request");
    if (!request || !this.loaded) return;
    setShared("bond.board.request", null);
    const card = cards.find(c => c.id === request.id);
    if (!card || shared("bond.supervisor.return")) return;
    if (request.action === "close") {
      this.inspected = null;
      this.mapOpen = false;
      setShared("bond.board.inspect", null);
    } else if (request.action === "session") this.selectCard(card);
    else if (request.action === "edit" || request.action === "accept") this.editLinks(request.action, card);
    else this.inspect(card, null, request.action === "map" || this.mapOpen);
  },

  editLinks(action, card) {
    openOverlay({ mod: "bond-board", kind: "dialog", modal: true, width: 580, height: action === "accept" ? 280 : 0.8,
      props: { view: "links", action, ticketId: card?.id } });
  },

  boardTools(cards, selected) {
    const t = theme();
    const replies = cards.filter(c => c.needsReply);
    const next = replies[(replies.indexOf(selected) + 1) % replies.length];
    const focus = selected || next || cards.find(c => c.next.length) || cards[0];
    return h_flex().flex_none().items_center().flex_wrap().gap(6).min_w(0)
      .child(this.choice("show-board", label("board"), !this.mapOpen, () => { this.mapOpen = false; }))
      .when(Boolean(focus), el => el.child(this.choice("show-map", label("map"), this.mapOpen, cx => this.inspect(focus, cx, true))))
      .when(Boolean(next), el => el.child(this.button("show-questions", label("replies", { count: replies.length }), "plain",
        cx => this.inspect(next, cx)).text_color(stateColor(t, "waiting")).border_color(stateColor(t, "waiting"))))
      .when(this.mapOpen, el => el
        .child(div().flex_1())
        .child(this.choice("map-tickets", label("tickets"), !this.repoFirst, () => { this.repoFirst = false; }))
        .child(this.choice("map-repos", label("repos"), this.repoFirst, () => { this.repoFirst = true; }))
        .child(this.button("map-smaller", "−", "plain", cx => { this.mapZoom = Math.max(0.75, this.mapZoom - 0.125); cx.notify(); }))
        .child(this.button("map-fit", Math.round(this.mapZoom * 100) + "%", "plain", cx => { this.mapZoom = 1; cx.notify(); }))
        .child(this.button("map-larger", "+", "plain", cx => { this.mapZoom = Math.min(1.75, this.mapZoom + 0.125); cx.notify(); }))
        .when(Boolean(focus?.supportsLinks), row => row.child(this.button("kanvas", label("import"), "plain", () => this.editLinks("import")))));
  },

  renderMap(cards, selected) {
    const t = theme();
    const levels = ticketGraph(cards, selected.id);
    const zoom = settings().zoom;
    const scale = this.mapZoom;
    const layout = graphLayout(levels, (this.mapWidth ?? 900) / zoom - 4, scale, (this.mapHeight ?? 0) / zoom - 4);
    const nodes = layout.nodes.map(({ card, x, y }) => {
      const current = selected.id === card.id;
      const place = locationOf(card);
      const state = card.accepted ? label("accepted") : card.needsReply ? label("reply")
        : card.waitingFor.length ? label("waiting", { count: card.waitingFor.length }) : tr("bond-board.state." + card.column).toLowerCase();
      return focusable(v_flex().id("map-node-" + card.id), t)
        .absolute().left(x).top(y).w(layout.w).h(layout.h).p(10 * scale).gap(4 * scale).rounded(UI.radiusLg)
        .bg(t.surface).border_1().border_color(current ? t.accent : t.border)
        .when(current, el => el.border_2()).cursor_pointer().hover(s => s.bg(t.hover))
        .tooltip(card.title + " · " + place + " · " + card.id)
        .on_click((_e, cx) => this.inspect(card, cx))
        .child(div().truncate().text_size(12 * scale).text_color(t.muted).child(this.repoFirst ? card.title : place))
        .child(div().flex_1().min_h(0).overflow_hidden().font_semibold().text_size(15 * scale).line_height(Math.round(19 * scale) + "px").child(this.repoFirst ? place : card.title))
        .child(div().truncate().text_size(12 * scale).text_color(stateColor(t, card.accepted ? "running" : card.column)).child("●  " + state))
        .child(h_flex().gap(6).items_center().child(this.avatar(card)).child(div().truncate().text_size(12 * scale).child(card.owner)));
    });
    return v_flex().flex_1().min_h(0).gap(8).font_family(UI.fontSans)
      .child(h_flex().items_center().flex_wrap().flex_none().gap(8)
        .child(div().flex_1().min_w(0).truncate().text_size(15).font_semibold().child(selected.title))
        .when(selected.supportsLinks, el => el.child(this.button("edit-links", label("edit"), "plain", () => this.editLinks("edit", selected)))))
      .child(div().id("map-viewport").flex_1().min_h(0).w_full().overflow_scrollbar()
        .on_size_change(({ width, height }, cx) => { this.mapWidth = width; this.mapHeight = height; cx.notify(); })
        .bg(t.canvas).rounded(UI.radiusLg).border_1().border_color(t.border)
        .child(div().relative().flex_none().w(layout.width).h(layout.height)
          .children(layout.edges.map(edge => connector(edge, layout, selected.id, t)))
          .children(nodes)))
      .child(div().flex_none().text_size(UI.text.small).text_color(t.muted)
        .child(!selected.supportsLinks ? label("upgrade") : !layout.edges.length ? label("empty") : label("legend", { count: nodes.length })));
  },

  initLinks(cx, p) {
    this.linkQuery = InputState.new({ placeholder: label("search") });
    this.linkQuery.on("change", (_event, cx) => cx.notify());
    this.choices = new Set();
    this.mapping = new Map();
    this.tasks = [];
    cx.spawn(async cx => {
      try {
        this.linkTickets = await api("/tickets");
        this.linkTicket = this.linkTickets.find(t => t.id === p.ticketId);
        if (p.ticketId && !this.linkTicket) throw new Error(label("missing"));
        this.choices = new Set(this.linkTicket?.depends_on ?? []);
      } catch (e) { this.error = linkError(e); }
      cx.notify();
    });
  },

  chooseKanvas(cx) {
    cx.spawn(async cx => {
      try {
        const files = await pickFiles({ prompt: label("file") });
        if (!files?.length) return;
        this.tasks = kanvasTasks(await readTextFile(files[0]));
        this.linkQuery.set_value("");
        this.mapping = new Map();
        for (const task of this.tasks) {
          const exact = this.linkTickets.find(t => t.id.toUpperCase() === task.id);
          if (exact) this.mapping.set(task.id, exact.id);
        }
        this.mappingTask = null;
        this.error = this.tasks.length ? null : label("noLinks");
      } catch {
        this.tasks = [];
        this.error = label("invalid");
      }
      cx.notify();
    });
  },

  linkPicker() {
    const t = theme();
    const query = this.linkQuery.value().trim().toLowerCase();
    const candidates = this.linkTickets.filter(item => item.id !== this.linkTicket?.id &&
      [item.title, item.id, item.repo_url, item.host_path].join(" ").toLowerCase().includes(query));
    const mapped = new Set(this.mapping.values());
    const canAdd = !this.linkTicket || ["ready", "failed"].includes(this.linkTicket.status);
    return v_flex().gap(6).flex_none()
      .child(div().flex_none().child(Input.new(this.linkQuery).h(32).px(8).rounded(UI.radius).bg(t.background).border_1().border_color(t.input)))
      .when(!canAdd, el => el.child(div().text_size(UI.text.small).text_color(t.muted).child(label("removeOnly"))))
      .child(v_flex().id("link-list").max_h(245).overflow_y_scrollbar().gap(3)
        .children(candidates.filter(item => canAdd || this.linkTicket.depends_on.includes(item.id)).map(item => {
          const checked = this.mappingTask ? this.mapping.get(this.mappingTask) === item.id : this.choices.has(item.id);
          const disabled = this.mappingTask && mapped.has(item.id) && !checked;
          return focusable(h_flex().id("pick-link-" + item.id), t).gap(8).items_center().p(7).flex_none().rounded(UI.radius)
            .bg(checked ? t.selected : t.surface).text_size(12).tooltip(item.id)
            .when(Boolean(disabled), el => el.opacity(0.45))
            .when(!disabled, el => el.cursor_pointer().hover(st => st.bg(t.hover)).on_click((_e, cx) => {
              if (this.mappingTask) {
                if (checked) this.mapping.delete(this.mappingTask);
                else this.mapping.set(this.mappingTask, item.id);
                this.mappingTask = null;
                this.linkQuery.set_value("");
              } else if (checked) this.choices.delete(item.id);
              else this.choices.add(item.id);
              cx.notify();
            }))
            .child(div().text_color(t.accent).child(checked ? "✓" : "○"))
            .child(div().flex_1().min_w(0).truncate().child(item.title))
            .child(div().max_w(150).truncate().text_color(t.muted).child(item.id));
        })));
  },

  renderLinks(p) {
    const t = theme();
    const ticket = this.linkTicket;
    const importing = p.action === "import";
    const accepting = p.action === "accept";
    const body = [];
    const actions = [this.button("links-back", tr("bond-board.dialog.back"), "plain", () => closeOverlay(p.overlay))];
    const title = label(importing ? "import" : accepting ? "accept" : "edit");
    if (this.linkTickets && (importing || ticket)) {
      let changes = [];
      if (importing) {
        body.push(div().text_size(12).child(label("explain")), this.button("load-kanvas", label("file"), "plain", cx => this.chooseKanvas(cx)));
        const names = new Map(this.linkTickets.map(item => [item.id, item.title]));
        if (this.mappingTask) {
          body.push(div().child(this.mappingTask), this.linkPicker(),
            this.button("end-map-pick", label("back"), "plain", cx => { this.mappingTask = null; cx.notify(); }));
        } else {
          for (const task of this.tasks) {
            const name = names.get(this.mapping.get(task.id)) || label("match");
            body.push(this.button("map-task-" + task.id, task.id + " · " + task.title + " → " + name, "plain",
              cx => { this.mappingTask = task.id; cx.notify(); }).flex_none().truncate());
          }
          changes = importChanges(this.tasks, this.mapping, this.linkTickets);
          for (const change of changes) {
            for (const id of change.depends_on.filter(key => !change.expected.includes(key))) {
              body.push(div().text_size(12).text_color(t.accent).child(names.get(id) + "  →  " + names.get(change.ticket_id)));
            }
          }
        }
      } else {
        body.push(div().font_semibold().child(ticket.title));
        if (accepting) body.push(div().text_size(12).child(label("confirm")));
        else {
          body.push(this.linkPicker());
          changes = [{ ticket_id: ticket.id, expected: ticket.depends_on, depends_on: [...this.choices] }];
        }
      }
      if (accepting || changes.length) {
        actions.push(this.button("save-links", label(accepting ? "accept" : "save"), "primary", cx => {
          if (this.busy) return;
          this.busy = true;
          cx.spawn(async cx => {
            try {
              if (accepting) await api("/tickets/" + encodeURIComponent(ticket.id) + "/accept-delivery",
                { method: "POST", body: { updated_at: ticket.updated_at } });
              else await api("/ticket-dependencies", { method: "PUT", body: { changes } });
              setShared("bond.board.refresh", Date.now());
              closeOverlay(p.overlay);
            } catch (e) {
              this.error = linkError(e);
              this.busy = false;
              cx.notify();
            }
          });
        }));
      }
    }
    return this.renderDialog(title, body, actions);
  },
};
