import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { appHome, checking, closeOverlay, exec, machines, props, readTextFile, run, spaces, theme } from "herdr";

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

export default class T3Search extends View {
  init(_props, cx) {
    this.results = [];
    this.selected = 0;
    this.error = null;
    this.script = null;
    this.generation = 0;
    this.input = InputState.new({ placeholder: "Search T3 Code threads and messages…" });
    this.input.on("change", (_e, cx) => this.scheduleSearch(cx));
    this.input.on("submit", (_e, cx) => this.pick(this.results[this.selected], cx));
    if (checking()) return;
    if (props()?.overlay) this.input.focus();
    this.runSearch("", cx);
  }

  scheduleSearch(cx) {
    const gen = ++this.generation;
    const q = this.input.value();
    cx.timer.after(120, (cx) => {
      if (this.generation === gen) this.runSearch(q, cx);
    });
  }

  runSearch(q, cx) {
    const gen = this.generation;
    const path = `${appHome()}/mods/t3-search/search.py`;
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
            const res = await exec("python3", ["-c", this.script, q], { ...(machine ? { on: machine } : {}), timeout: 5000 });
            if (res.code !== 0 || !res.stdout.trim()) return [];
            const data = JSON.parse(res.stdout);
            return (data.results ?? []).map((item) => ({ ...item, machine, key: `${machine ?? "local"}:${item.id}` }));
          }),
        );
        if (this.generation !== gen) return;
        const merged = [];
        for (const r of settled) {
          if (r.status === "fulfilled") merged.push(...r.value);
        }
        merged.sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
        this.error = null;
        this.results = merged.slice(0, 30);
        this.selected = 0;
      } catch (e) {
        this.error = String(e?.message ?? e).slice(0, 120);
      }
      cx.notify();
    });
  }

  pick(item) {
    if (!item) return;
    if (props()?.overlay) closeOverlay(props().overlay);
    const folder = normPath(item.folder);
    if (!folder) return;
    const sp = spaces().find((s) => {
      if ((s.machine ?? null) !== (item.machine ?? null)) return false;
      const f = normPath(s.folder);
      return f && (f === folder || folder.startsWith(`${f}/`) || f.startsWith(`${folder}/`));
    });
    if (sp) run("space.select", { id: sp.id });
    else run("space.new", { folder, ...(item.machine ? { machine: item.machine } : {}) });
  }

  onKey(e, cx) {
    if (e.key === "escape") {
      cx.stop_propagation();
      if (props()?.overlay) closeOverlay(props().overlay);
      return;
    }
    if (e.key === "down") {
      cx.stop_propagation();
      if (this.results.length) {
        this.selected = Math.min(this.results.length - 1, this.selected + 1);
        cx.notify();
      }
      return;
    }
    if (e.key === "up") {
      cx.stop_propagation();
      if (this.results.length) {
        this.selected = Math.max(0, this.selected - 1);
        cx.notify();
      }
      return;
    }
    if (e.key === "enter") {
      cx.stop_propagation();
      this.pick(this.results[this.selected]);
    }
  }

  render() {
    const t = theme();
    return v_flex()
      .id("t3-search")
      .size_full()
      .min_h(0)
      .p(12)
      .gap(10)
      .bg(t.popover)
      .border_1()
      .border_color(t.border)
      .text_color(t.foreground)
      .text_size(13)
      .on_key_down((e, cx) => this.onKey(e, cx))
      .child(
        h_flex()
          .h(34)
          .px(10)
          .gap(8)
          .flex_none()
          .items_center()
          .bg(t.surface)
          .border_1()
          .border_color(t.accent)
          .child(svg("mods/workspace-chrome/search.svg").size(14).flex_none().text_color(t.muted))
          .child(Input.new(this.input).flex_1().h_full().text_size(13).text_color(t.foreground))
          .child(div().text_size(11).text_color(t.dim).child("Esc")),
      )
      .child(
        v_flex()
          .id("t3-search-results")
          .flex_1()
          .min_h(0)
          .gap(4)
          .overflow_y_scrollbar()
          .when(Boolean(this.error), (el) => el.child(div().p(8).text_size(12).text_color(t.ansi1).child(this.error)))
          .when(!this.error && this.results.length === 0, (el) =>
            el.child(div().p(12).text_size(12).text_color(t.dim).child("No matching T3 threads")),
          )
          .children(
            this.results.map((item, i) => {
              const active = i === this.selected;
              const host = item.machine ? item.machine.replace(/^tc-/, "") : null;
              return v_flex()
                .id(`t3s-${item.key}`)
                .px(10)
                .py(7)
                .gap(2)
                .flex_none()
                .cursor_pointer()
                .when(active, (el) => el.bg(t.selected))
                .hover((s) => s.bg(t.hover))
                .on_click(() => this.pick(item))
                .child(
                  h_flex()
                    .gap(8)
                    .items_center()
                    .child(div().flex_1().min_w(0).truncate().font_medium().text_color(t.foreground).child(item.title))
                    .when(Boolean(host), (el) => el.child(div().text_size(10.5).text_color(t.accent).child(host)))
                    .when(Boolean(item.project), (el) => el.child(div().text_size(11).text_color(t.dim).child(item.project)))
                    .when(Boolean(item.updatedAt), (el) => el.child(div().text_size(11).text_color(t.dim).child(ago(item.updatedAt)))),
                )
                .when(Boolean(item.snippet), (el) =>
                  el.child(div().text_size(11.5).text_color(t.muted).truncate().child(item.snippet)),
                );
            }),
          ),
      )
      .child(
        h_flex()
          .flex_none()
          .justify_between()
          .text_size(11)
          .text_color(t.dim)
          .child("↑↓ select · ↵ open space/tab")
          .child(`${this.results.length} shown`),
      );
  }
}
