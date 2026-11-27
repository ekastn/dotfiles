import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { appHome, checking, exec, layout, machines, notify, readTextFile, run, spaces, theme, window } from "herdr";

const POLL_MS = 3000;
const COLLAPSED_PX = 37;

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;
const panelCollapsedNow = () => (find(layout(), "t3-threads")?.size?.px ?? Infinity) <= 44;

function ago(iso) {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  const s = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}

function normPath(p) {
  return (p ?? "").replace(/\/+$/, "");
}

function matchesSpace(item, activeSpace) {
  if (!activeSpace) return true;
  if ((item.machine ?? null) !== (activeSpace.machine ?? null)) return false;
  const activeFolder = normPath(activeSpace.folder);
  if (!activeFolder) return true;
  const wr = normPath(item.workspaceRoot);
  const f = normPath(item.folder);
  return (wr && (activeFolder === wr || activeFolder.startsWith(`${wr}/`) || wr.startsWith(`${activeFolder}/`)))
    || (f && (activeFolder === f || activeFolder.startsWith(`${f}/`)));
}

export default class T3Threads extends View {
  init(_props, cx) {
    this.active = [];
    this.working = [];
    this.counts = { pending: 0, working: 0, failed: 0, done: 0, idle: 0, total: 0 };
    this.error = null;
    this.filterSpace = localStorage.getItem("filterSpace") === "true";
    this.workingFolded = localStorage.getItem("workingFolded") === "true";
    this.prevStates = null;
    this.script = null;
    this.busy = false;
    this.timerOn = false;
    if (checking()) return;
    this.startTimer(cx);
    this.refresh(cx);
  }

  startTimer(cx) {
    if (this.timerOn) return;
    this.timerOn = true;
    cx.timer.every(POLL_MS, (cx) => {
      if (window()?.visible === false) {
        this.timerOn = false;
        return false;
      }
      this.refresh(cx);
    });
  }

  refresh(cx) {
    if (this.busy) return;
    this.busy = true;
    const path = `${appHome()}/mods/t3-threads/query.py`;
    cx.spawn(async (cx) => {
      try {
        if (!this.script) this.script = await readTextFile(path);
        const targets = [
          null,
          ...machines()
            .filter((m) => m.name && m.layout === "ready")
            .map((m) => m.name),
        ];
        const settled = await Promise.allSettled(
          targets.map(async (machine) => {
            const res = await exec("python3", ["-c", this.script], { ...(machine ? { on: machine } : {}), timeout: 5000 });
            if (res.code !== 0 || !res.stdout.trim()) return null;
            const parsed = JSON.parse(res.stdout);
            const tag = (item) => ({ ...item, machine, key: `${machine ?? "local"}:${item.id}` });
            return {
              active: (parsed.active ?? []).map(tag),
              working: (parsed.working ?? []).map(tag),
              counts: parsed.counts ?? {},
            };
          }),
        );

        const active = [];
        const working = [];
        const counts = { pending: 0, working: 0, failed: 0, done: 0, idle: 0, total: 0 };
        let ok = false;

        for (const r of settled) {
          if (r.status !== "fulfilled" || !r.value) continue;
          ok = true;
          active.push(...r.value.active);
          working.push(...r.value.working);
          counts.pending += r.value.counts.pending ?? 0;
          counts.working += r.value.counts.working ?? 0;
          counts.failed += r.value.counts.failed ?? 0;
          counts.done += r.value.counts.done ?? 0;
          counts.idle += r.value.counts.idle ?? 0;
        }
        counts.total = active.length + working.length;

        const rank = { pending: 0, failed: 1, done: 2, idle: 3 };
        active.sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
        active.sort((a, b) => (a.pinned === b.pinned ? (rank[a.status] ?? 9) - (rank[b.status] ?? 9) : a.pinned ? -1 : 1));
        working.sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));

        if (ok) {
          this.error = null;
          this.checkTransitions([...active, ...working]);
          this.active = active;
          this.working = working;
          this.counts = counts;
        } else {
          this.error = "Failed to read T3 state";
        }
      } catch (e) {
        this.error = String(e?.message ?? e).slice(0, 120);
      } finally {
        this.busy = false;
      }
      cx.notify();
    });
  }

  checkTransitions(next) {
    const map = new Map(next.map((t) => [t.key, t]));
    if (this.prevStates) {
      for (const t of next) {
        const prev = this.prevStates.get(t.key);
        if (t.status === "pending" && prev?.status !== "pending") {
          notify({ title: "T3 Code needs you", body: t.title, level: "warning" });
        } else if (prev?.status === "working" && t.status === "failed") {
          notify({ title: "T3 run failed", body: t.title, level: "error" });
        } else if (prev?.status === "working" && (t.status === "done" || t.status === "idle")) {
          notify({ title: "T3 run finished", body: t.title, level: "info" });
        }
      }
    }
    this.prevStates = map;
  }

  openThread(item) {
    const folder = normPath(item.folder || item.workspaceRoot);
    if (!folder) return;
    const sp = spaces().find((s) => {
      if ((s.machine ?? null) !== (item.machine ?? null)) return false;
      const f = normPath(s.folder);
      return f && (f === folder || folder.startsWith(`${f}/`) || f.startsWith(`${folder}/`));
    });
    if (sp) run("space.select", { id: sp.id });
    else run("space.new", { folder, ...(item.machine ? { machine: item.machine } : {}) });
  }

  statusIcon(t, item) {
    if (item.status === "pending") {
      return div().size(14).flex_none().bg(t.blocked + "26").text_size(10.5).font_bold().text_color(t.blocked)
        .flex().items_center().justify_center().child("!");
    }
    if (item.status === "working") {
      return svg("mods/workspace-chrome/spinner.svg").size(12).mx(1).flex_none().text_color(t.working).spin(900);
    }
    if (item.status === "failed") {
      return div().size(7).mx(3).flex_none().bg(t.ansi1);
    }
    if (item.status === "done") {
      return div().size(7).mx(3).flex_none().bg(t.done);
    }
    return div().size(7).mx(3).flex_none().border(1.5).border_color(t.idle ?? t.dim);
  }

  threadRow(t, item) {
    const host = item.machine ? item.machine.replace(/^tc-/, "") : null;
    return h_flex()
      .id(`t3-${item.key}`)
      .h(28)
      .px(8)
      .gap(8)
      .flex_none()
      .items_center()
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .tooltip(`${item.project || "T3"}${host ? ` (${host})` : ""} · ${item.status}${item.branch ? ` · ${item.branch}` : ""}${item.folder ? `\n${item.folder}` : ""}`)
      .on_click(() => this.openThread(item))
      .child(this.statusIcon(t, item))
      .child(
        div().flex_1().min_w(0).truncate()
          .text_color(item.status === "idle" ? t.muted : t.foreground)
          .child(item.title),
      )
      .when(Boolean(host), (s) =>
        s.child(div().flex_none().text_size(10).text_color(t.dim).child(host)),
      )
      .when(item.subagents > 0, (s) =>
        s.child(div().text_size(10.5).text_color(t.accent).child(`+${item.subagents}`)),
      )
      .when(Boolean(item.updatedAt), (s) =>
        s.child(div().flex_none().text_size(11).text_color(t.dim).child(ago(item.updatedAt))),
      );
  }

  render(cx) {
    if (!checking() && !this.timerOn && window()?.visible !== false) this.startTimer(cx);
    const t = theme();
    const sidebarCollapsed = narrow();
    const panelCollapsed = !sidebarCollapsed && panelCollapsedNow();
    const togglePanel = () => run("layout.resize", panelCollapsed ? { id: "t3-threads", weight: 1 } : { id: "t3-threads", px: COLLAPSED_PX });

    const activeSpace = spaces().find((s) => s.active);
    const shownActive = this.filterSpace ? this.active.filter((i) => matchesSpace(i, activeSpace)) : this.active;
    const shownWorking = this.filterSpace ? this.working.filter((i) => matchesSpace(i, activeSpace)) : this.working;

    const c = this.counts;
    const attention = (c.pending ?? 0) + (c.failed ?? 0);
    const activeStates = [
      ["attention", attention, "attention", t.blocked],
      ["working", c.working ?? 0, "working", t.working],
      ["done", c.done ?? 0, "done", t.done],
    ].filter(([, n]) => n > 0);
    const fullStatsText = activeStates.length ? activeStates.map(([, n, label]) => `${n} ${label}`).join(" · ") : "0 needing attention";
    const compactStats = activeStates.length > 2;

    if (sidebarCollapsed) {
      const urgent = c.pending > 0 ? t.blocked : c.working > 0 ? t.working : t.dim;
      return v_flex().size_full().min_h(0).bg(t.chrome).border_t(1).border_color(t.border).py(4).items_center()
        .child(div().id("t3-rail").size(28).flex().items_center().justify_center().text_color(urgent)
          .tooltip(`Threads: ${fullStatsText}`).child(svg("mods/t3-threads/t3.svg").size(14)));
    }

    return v_flex()
      .size_full()
      .min_h(0)
      .bg(t.chrome)
      .border_t(1)
      .border_color(t.border)
      .text_size(13)
      .child(
        v_flex()
          .px(6)
          .py(4)
          .flex_none()
          .child(
            h_flex()
              .id("t3-header")
              .h(28)
              .px(8)
              .gap(9)
              .items_center()
              .text_color(t.muted)
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .cursor_pointer()
              .on_click(togglePanel)
              .child(svg("mods/t3-threads/t3.svg").size(14).flex_none())
              .child(div().flex_1().min_w(0).truncate().child("Threads"))
              .when(panelCollapsed, (e) =>
                e.child(
                  h_flex()
                    .gap(6)
                    .items_center()
                    .flex_none()
                    .text_size(11.5)
                    .tooltip(fullStatsText)
                    .when(activeStates.length === 0, (s) => s.child(div().text_color(t.dim).child("0")))
                    .when(activeStates.length > 0, (s) =>
                      s.children(
                        activeStates.map(([k, n, label, color], idx) =>
                          h_flex()
                            .gap(4)
                            .items_center()
                            .when(idx > 0, (d) => d.child(div().text_color(t.dim).child("·")))
                            .child(div().text_color(color).child(compactStats ? `${n}${k[0]}` : `${n} ${label}`)),
                        ),
                      ),
                    ),
                ),
              )
              .when(!panelCollapsed, (e) =>
                e.child(
                  div()
                    .id("t3-filter")
                    .px(5)
                    .h(20)
                    .flex()
                    .items_center()
                    .text_size(10.5)
                    .bg(this.filterSpace ? t.selected : t.chrome)
                    .text_color(this.filterSpace ? t.foreground : t.dim)
                    .hover((s) => s.bg(t.hover).text_color(t.foreground))
                    .tooltip(this.filterSpace ? "Showing current space · click for all" : "Showing all unsettled · click for current space")
                    .on_click((_ev, cx) => {
                      cx.stop_propagation();
                      this.filterSpace = !this.filterSpace;
                      localStorage.setItem("filterSpace", String(this.filterSpace));
                      cx.notify();
                    })
                    .child(this.filterSpace ? "Space" : "All"),
                ),
              )
              .child(svg(`mods/workspace-chrome/chevron-${panelCollapsed ? "right" : "down"}.svg`).size(13).flex_none().text_color(t.dim)),
          ),
      )
      .when(!panelCollapsed, (el) =>
        el
          .child(
            v_flex()
              .id("t3-list")
              .flex_1()
              .min_h(0)
              .px(8)
              .pb(6)
              .gap(2)
              .overflow_y_scrollbar()
              .mode("always")
              .when(Boolean(this.error), (s) => s.child(div().px(8).py(6).text_size(11.5).text_color(t.ansi1).child(this.error)))
              .when(!this.error && shownActive.length === 0 && shownWorking.length === 0, (s) =>
                s.child(div().px(8).py(6).text_size(12).text_color(t.dim).child("All caught up")),
              )
              .children(shownActive.map((item) => this.threadRow(t, item))),
          )
          .when(shownWorking.length > 0, (s) =>
            s.child(
              v_flex()
                .id("t3-working-group")
                .flex_none()
                .border_t(1)
                .border_color(t.border)
                .px(8)
                .py(4)
                .gap(2)
                .child(
                  h_flex()
                    .id("t3-working-header")
                    .h(26)
                    .px(8)
                    .gap(6)
                    .items_center()
                    .cursor_pointer()
                    .text_size(11.5)
                    .text_color(t.dim)
                    .hover((h) => h.bg(t.hover).text_color(t.foreground))
                    .on_click((_ev, cx) => {
                      this.workingFolded = !this.workingFolded;
                      localStorage.setItem("workingFolded", String(this.workingFolded));
                      cx.notify();
                    })
                    .child(svg("mods/workspace-chrome/spinner.svg").size(11).flex_none().text_color(t.working).spin(900))
                    .child(div().flex_1().font_medium().child("Working"))
                    .child(div().text_size(11).child(String(shownWorking.length)))
                    .child(svg(`mods/workspace-chrome/chevron-${this.workingFolded ? "right" : "down"}.svg`).size(11).flex_none()),
                )
                .when(!this.workingFolded, (w) =>
                  w.child(
                    v_flex()
                      .id("t3-working-list")
                      .max_h(120)
                      .gap(2)
                      .overflow_y_scrollbar()
                      .children(shownWorking.map((item) => this.threadRow(t, item))),
                  ),
                ),
            ),
          ),
      );
  }
}
