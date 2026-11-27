import { View, div, svg } from "gpui-kit";
import { h_flex, ScrollHandle } from "gpui-base";
import { spaces, panes, run, openOverlay, theme, window, shared, layout, settings, checking, nextCommand } from "herdr";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// Same as the agents mod: drops a status glyph, keeps a leading bracket or quote.
const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();

// A tab Herdr named (unnamed, or after its program) follows its agent's live
// title, as the agents list does; a name the person gave stays.
function label(tab, lead) {
  const prog = lead?.program?.name;
  const base = tab.named ? tab.name : prog ?? "Terminal";
  if (!lead?.program?.agent) return base;
  const live = clean(lead.title);
  // clean() would strip a path's leading ~ or /: test the title with only its status glyph gone.
  const path = /^[~/]|^[A-Za-z]:\\/.test((lead.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== lead.terminal && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== lead.program.key;
  return (tab.name === prog || !tab.named) && telling ? live : base;
}

export default class Tabs extends View {
  init(_props, cx) {
    this.pressed = null;
    this.scroll = ScrollHandle.new();
    try { this.panels = JSON.parse(localStorage.getItem("panels") ?? "{}"); } catch { this.panels = {}; }
    if (!this.panels || typeof this.panels !== "object" || Array.isArray(this.panels)) this.panels = {};
    try { this.lastTabs = JSON.parse(localStorage.getItem("panel.lastTabs") ?? "{}"); } catch { this.lastTabs = {}; }
    if (!this.lastTabs || typeof this.lastTabs !== "object" || Array.isArray(this.lastTabs)) this.lastTabs = {};
    this.lastGlobal = localStorage.getItem("panel.last") || null;
    try { this.spaceMru = JSON.parse(localStorage.getItem("spaces.mru") ?? "[]"); } catch { this.spaceMru = []; }
    if (!Array.isArray(this.spaceMru)) this.spaceMru = [];
    this.swipe = { acc: 0, steps: 0, at: 0, last: 0 };
    if (checking()) return;
    cx.spawn(async (cx) => {
      for (;;) {
        const cmd = await nextCommand();
        if (cmd === "last-space") {
          const all = spaces();
          const live = new Set(all.map((s) => s.id));
          const cur = all.find((s) => s.active)?.id ?? null;
          const prev = this.spaceMru.find((id) => id !== cur && live.has(id));
          if (prev) run("space.select", { id: prev });
        } else if (cmd === "toggle-files") {
          this.togglePanel("files");
        } else if (cmd === "toggle-changes") {
          this.togglePanel("smart-git");
        } else if (cmd === "sidebar-spaces") {
          this.selectSidebarTab("spaces");
        } else if (cmd === "sidebar-inbox") {
          this.selectSidebarTab("inbox");
        } else if (cmd === "sidebar-usage") {
          this.selectSidebarTab("t3-limits");
        }
        cx.notify();
      }
    });
  }

  selectSidebarTab(child) {
    if (find(layout(), "sidebar")?.hidden) run("layout.show", { id: "sidebar" });
    run("layout.select", { stack: "sidebar-stack", child });
  }

  togglePanel(id) {
    const root = layout(), panel = find(root, "panel"), body = find(root, "panel-body");
    const on = panel && !panel.hidden && body?.active === id;
    if (on) run("layout.hide", { id: "panel" });
    else {
      run("layout.select", { stack: "panel-body", child: id });
      run("layout.show", { id: "panel" });
    }
  }

  trackSpace(all, space) {
    if (!space?.id || checking() || this.spaceMru[0] === space.id) return;
    const live = new Set(all.map((s) => s.id));
    this.spaceMru = [space.id, ...this.spaceMru.filter((id) => id !== space.id && live.has(id))].slice(0, 20);
    localStorage.setItem("spaces.mru", JSON.stringify(this.spaceMru));
  }

  // One tab per wheel notch. A touchpad or smooth-scrolling mouse sends many
  // small events per gesture: a short swipe or one smoothed notch (about
  // 25 px) switches one tab, a longer swipe keeps going a tab per 60 px, at
  // most one every 100 ms so each shows.
  wheel(e) {
    if (e.delta_lines) {
      if (e.delta_lines.y) run(e.delta_lines.y > 0 ? "tab.prev" : "tab.next");
      return;
    }
    const s = this.swipe, now = Date.now();
    // Phases often arrive only as moves (a macOS touchpad included): a pause
    // or a turn starts a new gesture.
    if (e.touch_phase === "started" || now - s.at > 250 || e.delta.y * s.acc < 0) Object.assign(s, { acc: 0, steps: 0 });
    s.at = now;
    s.acc += e.delta.y;
    const need = s.steps ? 60 : 20;
    if (Math.abs(s.acc) < need || now - s.last < 100) return;
    s.acc -= Math.sign(s.acc) * need;
    s.steps++;
    s.last = now;
    run(e.delta.y > 0 ? "tab.prev" : "tab.next");
  }

  // The side panel is remembered per space: switching shows that space's choice
  // (closed if it never had one), and opening or closing it records it.
  // The last active panel tab is also remembered per space and globally so
  // layout.toggle:panel reopens on the last panel even after closing or restarting.
  syncPanel(space, panel, body, enabled) {
    if (!space || !panel) return;
    const now = panel.hidden ? null : body?.active ?? null;
    if (space.id !== this.space) {
      const first = this.space === undefined;
      this.space = space.id; this.pending = null;
      const stored = this.panels[space.id] ?? null;
      const want = enabled.includes(stored) ? stored : null;
      const remember = [this.lastTabs[space.id], this.lastGlobal].find((id) => enabled.includes(id)) ?? null;
      if (!(first && !(space.id in this.panels)) && want !== now) {
        this.pending = { want, until: Date.now() + 1000 };
        if (want) { run("layout.select", { stack: "panel-body", child: want }); run("layout.show", { id: "panel" }); }
        else {
          if (remember && body?.active !== remember) run("layout.select", { stack: "panel-body", child: remember });
          run("layout.hide", { id: "panel" });
        }
        return;
      }
      if (!now && remember && body?.active !== remember) run("layout.select", { stack: "panel-body", child: remember });
    }
    // Until the restore lands (or something else won), the old state isn't a choice.
    if (this.pending) {
      if (this.pending.want !== now && Date.now() < this.pending.until) return;
      this.pending = null;
    }
    if (now && enabled.includes(now) && (this.lastTabs[space.id] !== now || this.lastGlobal !== now)) {
      this.lastTabs[space.id] = now;
      this.lastGlobal = now;
      localStorage.setItem("panel.lastTabs", JSON.stringify(this.lastTabs));
      localStorage.setItem("panel.last", now);
    }
    if (this.panels[space.id] === now) return;
    this.panels[space.id] = now;
    localStorage.setItem("panels", JSON.stringify(this.panels));
  }

  render() {
    const t = theme();
    const allSpaces = spaces();
    const space = allSpaces.find(p => p.active);
    this.trackSpace(allSpaces, space);
    const shown = space?.tabs ?? [];
    const active = shown.findIndex(tab => tab.active);
    const selected = shown[active]?.id;
    if (selected !== this.selected || active !== this.selectedIndex) {
      this.selected = selected;
      this.selectedIndex = active;
      if (active >= 0) this.scroll.scroll_to_item(active);
    }
    const stop = (_e, cx) => cx.stop_propagation();
    const fade = (c, alpha = "80") => (typeof c === "string" && c.length === 7 ? `${c}${alpha}` : c);
    const inactiveTabColor = fade(t.dim, "80");
    const button = (id, label, action) => div().id(id).w(28).h_full().flex_none().flex().items_center().justify_center().text_size(13).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", stop).on_click(action).child(label);
    const item = (c, i) => {
      const lead = panes().find(p => p.tab === c.id && p.program?.agent) ?? panes().find(p => p.tab === c.id);
      const name = label(c, lead);
      const text = `${i + 1}:${c.zoomed ? `${name} Z` : name}`;
      const tabColor = c.active ? t.foreground : inactiveTabColor;
      return h_flex().id(`tab-${c.id}`).relative().h_full().px(9).gap(5).items_center().flex_none().text_size(12)
        // A rename or status dot on this or an earlier tab can push the active one out.
        .when(i <= active, el => el.on_size_change((_size, cx) => { this.scroll.scroll_to_item(active); cx.notify(); }))
        .text_color(tabColor)
        .when(c.active, el => el.bg(t.selected))
        .hover(s => s.bg(t.hover).text_color(t.foreground))
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.pressed = i; if (e.click_count === 2) run("tab.rename", { id: c.id }); })
        .on_mouse_up("left", () => {
          const from = this.pressed; this.pressed = null;
          if (from !== null && from !== i) run("tab.move", { id: shown[from].id, index: space.tabs.findIndex(x => x.id === c.id) + 1 });
          else run("tab.select", { id: c.id });
        })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "menu-square", kind: "popup", frame: "none", width: 220, props: { tab: "tab", target: { id: c.id, space: space.id } } }); })
        .child(
          div().max_w(170).truncate().text_color(tabColor)
            .when(c.active, el => el.font_medium())
            .child(text),
        )
        .when(c.status === "working", el => el.child(svg("mods/workspace-chrome/spinner.svg").size(11).flex_none().text_color(t.working).spin(900)))
        .when(c.status === "blocked" || c.status === "done", el => el.child(div().size(5).bg(t[c.status])));
    };
    const root = layout(), sidebar = find(root, "sidebar"), w = window();
    // Old saved rails and a dragged-narrow sidebar can be smaller than the window buttons.
    const lightsPadding = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(0, (root.traffic_lights[0] + 64) / settings().zoom - (sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0))
      : 0;
    const panel = find(root, "panel"), body = find(root, "panel-body");
    const enabled = shared("workspace.panels") ?? ["files", "changes"];
    const panelIds = body?.children?.map((c) => c.id) ?? [];
    const syncEnabled = [...new Set([...enabled, ...panelIds.filter((id) => id === "smart-git" || id === "pull-requests" || id === "issues" || id === "ci")])];
    this.syncPanel(space, panel, body, syncEnabled);
    const panelButton = (id, label, icon) => {
      const on = panel && !panel.hidden && body?.active === id;
      return div().id(`panel-${id}`).w(28).h_full().flex_none().flex().items_center().justify_center()
        .border_l(1).border_color(t.border)
        .bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover).text_color(t.foreground))
        .tooltip(label)
        .on_mouse_down("left", stop)
        .on_click(() => this.togglePanel(id))
        .child(svg(icon).size(13));
    };
    const machineText = space?.machine ?? "local";
    return h_flex().size_full().min_w(0).pl(lightsPadding).items_stretch().bg(t.chrome)
      .on_mouse_up("left", () => { this.pressed = null; })
      .on_scroll_wheel(e => this.wheel(e))
      .when(Boolean(space?.name), el => el.child(
        h_flex().id("space-badge").h_full().flex_none().items_center().bg(t.selected).border_r(1).border_color(t.border)
          .child(h_flex().px(9).items_center().child(
            div().max_w(150).truncate().text_size(12).font_bold().text_color(t.accent).child(space.name),
          )),
      ))
      .child(h_flex().id("tab-scroll").flex_1().min_w(0).h_full().items_stretch().overflow_x_scrollbar().track_scroll(this.scroll)
        .on_size_change((_size, cx) => { if (active >= 0) { this.scroll.scroll_to_item(active); cx.notify(); } })
        .children(shown.map(item))
        .child(button("tab-new", "+", () => openOverlay({ mod: "new-menu-square", kind: "popup", frame: "none", width: 250, height: 512 }))))
      .child(
        h_flex().id("status-meta").h_full().px(10).gap(6).flex_none().items_center().border_l(1).border_color(t.border).text_size(11.5)
          .child(div().max_w(110).truncate().text_color(t.foreground).child(machineText))
          .when(Boolean(space?.branch), el => el.child(div().text_color(inactiveTabColor).child("·")).child(div().max_w(150).truncate().text_color(t.muted).child(space.branch))),
      )
      .when(enabled.includes("files"), el => el.child(panelButton("files", "Files", "mods/files/file.svg")))
      .when(enabled.includes("changes") && panelIds.includes("changes"), el => el.child(panelButton("changes", "Changes", "mods/changes/changes.svg")))
      .when(panelIds.includes("smart-git"), el => el.child(panelButton("smart-git", "Changes", "mods/workspace-chrome/git-branch.svg")))
      .when(panelIds.includes("pull-requests"), el => el.child(panelButton("pull-requests", "PRs", "mods/branch-pr/icons/pull-request.svg")))
      .when(panelIds.includes("issues"), el => el.child(panelButton("issues", "Issues", "mods/branch-issue/icons/issue.svg")))
      .when(panelIds.includes("ci"), el => el.child(panelButton("ci", "CI", "mods/ci-dash/ci.svg")))
      .when(w?.buttons, el => el.child(button("minimize", w.platform === "windows" ? svg("mods/tabs-status/win-min.svg").size(16) : "−", () => run("window.minimize")))
        .child(button("maximize", w.platform === "windows" ? svg(`mods/tabs-status/${w.maximized ? "win-restore" : "win-max"}.svg`).size(16) : "□", () => run("window.maximize")))
        .child(button("close-window", w.platform === "windows" ? svg("mods/tabs-status/win-close.svg").size(16) : svg("mods/pane/close.svg").size(13), () => run("window.close"))));
  }
}
