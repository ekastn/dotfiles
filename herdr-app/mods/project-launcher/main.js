// Project launcher (sessionizer equivalent): scans local and connected remote
// machines for project directories, caches results per machine for instant open,
// and switches to an existing space at that folder or creates a new one there.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { appHome, checking, closeOverlay, exec, hc, machines, panes, props, readTextFile, run, spaces, theme } from "herdr";

const CACHE_KEY = "project-launcher.cache.v1";
const DEFAULT_DIRS = [
  "",
  "Documents",
  "personal",
  "personal/studs",
  "personal/labs",
  "personal/dev",
  "personal/repos",
  "Public",
  "Public/repos",
  "projects",
  "src",
  "code",
  "work",
];

const SHOWN = 12;
const ROW_H = 32;
const LIST_H = SHOWN * ROW_H;

const SCAN_SCRIPT = `
h=\${HOME%/}
printf "%s\\n" "$h"
for d in "$@"; do
  case "$d" in
    /*) p="$d" ;;
    "~") p="$h" ;;
    "~/"*) p="$h/\${d#~/}" ;;
    "") p="$h" ;;
    *) p="$h/$d" ;;
  esac
  [ -d "$p" ] && find "$p" -mindepth 1 -maxdepth 1 -type d
done
`;

const norm = (p) => (p ?? "").replace(/\/+$/, "");
const mKey = (m) => m ?? "local";

function base(p) {
  const i = p.lastIndexOf("/");
  return i >= 0 ? p.slice(i + 1) : p;
}

function parentTilde(p, userHome) {
  const i = p.lastIndexOf("/");
  const dir = i > 0 ? p.slice(0, i) : "/";
  const h = norm(userHome);
  return h && dir === h ? "~" : h && dir.startsWith(`${h}/`) ? `~${dir.slice(h.length)}` : dir;
}

function fuzzy(q, text) {
  const t = text.toLowerCase();
  let score = 0;
  let at = 0;
  let runLen = 0;
  const hits = [];
  for (const ch of q) {
    const i = t.indexOf(ch, at);
    if (i < 0) return null;
    const start = i === 0 || /[\s:.\-_/]/.test(t[i - 1]);
    runLen = i === at && hits.length ? runLen + 1 : 0;
    score += 1 + (start ? 6 : 0) + runLen * 3 - Math.min(i - at, 6) * 0.3;
    hits.push(i);
    at = i + 1;
  }
  return { score: score - text.length * 0.02, hits };
}

function loadCache() {
  try {
    const raw = JSON.parse(localStorage.getItem(CACHE_KEY) ?? "{}");
    return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  } catch {
    return {};
  }
}

export default class ProjectLauncher extends View {
  init(_props, cx) {
    this.query = "";
    this.at = 0;
    this.scroll = 0;
    this.machineFilter = "all"; // "all" | "local" | <machineName>
    this.cache = loadCache();
    this.remotes = machines().filter((m) => m.name && m.layout === "ready").map((m) => m.name).sort();
    this.refreshing = new Set();
    this.errors = {};
    this.handle = cx.focus_handle();
    this.input = InputState.new({ placeholder: "Open or create space for project…" });
    this.input.on("change", (_e, cx) => {
      this.query = this.input.value();
      this.at = 0;
      this.scroll = 0;
      cx.notify();
    });
    this.input.on("submit", () => this.go(this.rows()[this.at]));
    if (checking()) return;
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());
    this.refreshAll(cx);
  }

  async loadDirsConfig() {
    try {
      const raw = await readTextFile(`${appHome()}/mods/project-launcher/mod.json`);
      const dirs = JSON.parse(raw ?? "{}")?.settings?.dirs ?? {};
      const def = Array.isArray(dirs.default) ? dirs.default.filter((x) => typeof x === "string") : DEFAULT_DIRS;
      const per = dirs.machines && typeof dirs.machines === "object" && !Array.isArray(dirs.machines) ? dirs.machines : {};
      return { def: def.length ? def : DEFAULT_DIRS, per };
    } catch {
      return { def: DEFAULT_DIRS, per: {} };
    }
  }

  refreshAll(cx) {
    cx.spawn(async (cx) => {
      const [{ def, per }, lsRes] = await Promise.all([
        this.loadDirsConfig(),
        hc(["machine", "ls", "--json"]).catch(() => null),
      ]);
      if (lsRes?.code === 0) {
        try {
          this.remotes = (JSON.parse(lsRes.stdout).machines ?? [])
            .filter((m) => m.state === "connected" && !m.temporary)
            .map((m) => m.name)
            .sort();
        } catch {}
      }
      const targets = [null, ...this.remotes];
      for (const m of targets) this.refreshing.add(mKey(m));
      cx.notify();

      await Promise.allSettled(
        targets.map(async (machine) => {
          const key = mKey(machine);
          const custom = machine && Array.isArray(per[machine]) ? per[machine].filter((x) => typeof x === "string") : null;
          const dirs = custom?.length ? custom : !machine && Array.isArray(per.local) ? per.local.filter((x) => typeof x === "string") : def;
          try {
            const res = await exec("sh", ["-c", SCAN_SCRIPT, "sh", ...dirs], { ...(machine ? { on: machine } : {}), timeout: 6000 });
            if (res.code !== 0 && !res.stdout) throw new Error(res.stderr.trim() || "scan failed");
            const lines = res.stdout.split("\n");
            const userHome = norm((lines.shift() ?? "").trim());
            const seen = new Set();
            const items = [];
            for (const raw of lines) {
              const path = norm(raw.trim());
              if (!path || seen.has(path)) continue;
              seen.add(path);
              const name = base(path);
              const parent = parentTilde(path, userHome);
              const rel = userHome && path.startsWith(`${userHome}/`) ? `~/${path.slice(userHome.length + 1)}` : path;
              items.push({ path, name, hidden: name.startsWith("."), parent, rel });
            }
            this.cache[key] = { home: userHome, items, at: Date.now() };
            delete this.errors[key];
            try { localStorage.setItem(CACHE_KEY, JSON.stringify(this.cache)); } catch {}
          } catch (e) {
            this.errors[key] = String(e?.message ?? e);
          } finally {
            this.refreshing.delete(key);
            cx.notify();
          }
        }),
      );
    });
  }

  close() {
    if (props()?.overlay) closeOverlay(props().overlay);
  }

  spacesByTarget() {
    const ps = panes();
    const map = new Map();
    const keyOf = (m, p) => `${mKey(m)}\0${norm(p)}`;
    for (const s of spaces()) {
      const m = s.machine ?? null;
      const folder = norm(s.folder);
      if (folder && !map.has(keyOf(m, folder))) map.set(keyOf(m, folder), s);
      const tabIds = new Set((s.tabs ?? []).map((t) => t.id));
      for (const p of ps) {
        if (!tabIds.has(p.tab) || !p.cwd) continue;
        const cwd = norm(p.cwd);
        if (cwd && !map.has(keyOf(m, cwd))) map.set(keyOf(m, cwd), s);
      }
    }
    return { map, keyOf };
  }

  machineList() {
    const known = new Set(["local", ...this.remotes, ...Object.keys(this.cache)]);
    return ["all", "local", ...[...known].filter((k) => k !== "local").sort()];
  }

  allItems() {
    const activeSet = new Set(["local", ...this.remotes]);
    const list = [];
    for (const [key, entry] of Object.entries(this.cache)) {
      if (this.machineFilter !== "all" && this.machineFilter !== key) continue;
      if (this.machineFilter === "all" && !activeSet.has(key)) continue;
      const machine = key === "local" ? null : key;
      for (const it of entry?.items ?? []) {
        list.push({ ...it, machine, machineKey: key });
      }
    }
    return list;
  }

  rows() {
    const { map, keyOf } = this.spacesByTarget();
    const withSpace = this.allItems().map((d) => ({ ...d, space: map.get(keyOf(d.machine, d.path)) ?? null }));
    const q = this.query.trim().toLowerCase().replace(/\s+/g, "");
    if (!q) {
      return withSpace.sort(
        (a, b) =>
          Number(Boolean(b.space)) - Number(Boolean(a.space)) ||
          Number(a.hidden) - Number(b.hidden) ||
          Number(Boolean(a.machine)) - Number(Boolean(b.machine)) ||
          a.name.localeCompare(b.name) ||
          a.machineKey.localeCompare(b.machineKey),
      );
    }
    return withSpace
      .map((d) => {
        const title = fuzzy(q, d.name);
        const more = fuzzy(q, `${d.machineKey} ${d.name} ${d.rel}`);
        const best = title ?? (more && { score: more.score - 4, hits: [] });
        return best && { ...d, score: best.score, hits: best.hits };
      })
      .filter(Boolean)
      .sort(
        (a, b) =>
          b.score - a.score ||
          Number(Boolean(b.space)) - Number(Boolean(a.space)) ||
          Number(Boolean(a.machine)) - Number(Boolean(b.machine)),
      );
  }

  go(item) {
    if (!item) return;
    this.close();
    const { map, keyOf } = this.spacesByTarget();
    const live = map.get(keyOf(item.machine, item.path)) ?? item.space;
    if (live) run("space.select", { id: live.id });
    else run("space.new", { folder: item.path, machine: item.machine ?? "" });
  }

  cycleMachine(cx) {
    const list = this.machineList();
    const idx = list.indexOf(this.machineFilter);
    this.machineFilter = list[(idx + 1) % list.length];
    this.at = 0;
    this.scroll = 0;
    cx.notify();
  }

  title(t, text, hits, on) {
    const baseColor = on ? t.foreground : t.muted;
    if (!hits?.length) return div().truncate().text_color(baseColor).child(text);
    const parts = [];
    for (let i = 0; i < text.length; i++) {
      const lit = hits.includes(i);
      if (parts.length && parts[parts.length - 1][1] === lit) parts[parts.length - 1][0] += text[i];
      else parts.push([text[i], lit]);
    }
    return h_flex()
      .min_w(0)
      .overflow_hidden()
      .children(
        parts.map(([s, lit]) =>
          div()
            .flex_none()
            .text_color(lit ? t.accent : baseColor)
            .when(lit, (d) => d.font_semibold())
            .child(s.replace(/ /g, "\u00a0")),
        ),
      );
  }

  render() {
    const t = theme();
    const rows = this.rows();
    const chips = this.machineList();
    this.at = Math.min(this.at, Math.max(0, rows.length - 1));
    const total = rows.length * ROW_H;
    const fixed = total > LIST_H;
    const maxScroll = Math.max(0, total - LIST_H);
    const selTop = this.at * ROW_H;
    if (rows.length) {
      if (selTop < this.scroll) this.scroll = selTop;
      if (selTop + ROW_H > this.scroll + LIST_H) this.scroll = selTop + ROW_H - LIST_H;
    }
    this.scroll = Math.max(0, Math.min(this.scroll, maxScroll));

    const place = (el, i) => {
      const top = i * ROW_H;
      return fixed
        ? el.absolute().left(0).right(0).top(top - this.scroll).bottom(LIST_H - (top + ROW_H - this.scroll))
        : el.flex_none().h(ROW_H);
    };
    const visible = (i) => !fixed || ((i + 1) * ROW_H > this.scroll && i * ROW_H < this.scroll + LIST_H);

    const list = [];
    rows.forEach((r, i) => {
      if (!visible(i)) return;
      const on = i === this.at;
      const st = r.space?.status;
      const dot = r.space
        ? div().size(6).flex_none().bg(st ? (t[st] ?? t.accent) : t.accent)
        : div().w(6).flex_none();
      list.push(
        place(h_flex(), i)
          .id(`pl-dir-${i}`)
          .mx(6)
          .px(10)
          .gap(10)
          .items_center()
          .cursor_pointer()
          .text_size(12.8)
          .when(on, (el) => el.bg(t.selected))
          .hover((s) => s.bg(t.hover))
          .on_click(() => this.go(r))
          .child(dot)
          .child(div().flex_shrink_1().min_w(0).child(this.title(t, r.name, r.hits, on)))
          .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(r.parent))
          .when(this.machineFilter === "all" && chips.length > 2, (el) =>
            el.child(div().flex_none().text_size(11).text_color(r.machine ? t.muted : t.dim).child(r.machineKey)),
          )
          .when(Boolean(r.space), (el) => el.child(div().flex_none().text_size(11).text_color(t.accent).child("open"))),
      );
    });

    const scanning = this.refreshing.size > 0;
    const activeErr = this.machineFilter !== "all" ? this.errors[this.machineFilter] : null;

    return v_flex()
      .id("project-launcher")
      .track_focus(this.handle)
      .w_full()
      .min_h(0)
      .p(18)
      .gap(10)
      .bg(t.popover)
      .border_1()
      .border_color(t.border)
      .on_key_down((e, cx) => {
        const k = e.key;
        if (k === "escape") return this.close();
        if (k === "tab") return this.cycleMachine(cx);
        if (k === "down" || (k === "n" && e.modifiers.control)) this.at = Math.min(this.at + 1, Math.max(0, rows.length - 1));
        else if (k === "up" || (k === "p" && e.modifiers.control)) this.at = Math.max(this.at - 1, 0);
        else if (k === "pagedown") this.at = Math.min(this.at + SHOWN, Math.max(0, rows.length - 1));
        else if (k === "pageup") this.at = Math.max(this.at - SHOWN, 0);
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      .child(
        h_flex()
          .h(36)
          .flex_none()
          .px(10)
          .gap(10)
          .items_center()
          .border_1()
          .border_color(t.accent)
          .bg(t.background)
          .child(svg("mods/workspace-chrome/folder.svg").size(15).flex_none().text_color(t.dim))
          .child(Input.new(this.input).flex_1().h_full().text_size(12.8).text_color(t.foreground))
          .child(div().text_size(11).text_color(t.dim).child("Esc")),
      )
      .when(chips.length > 2, (el) =>
        el.child(
          h_flex()
            .flex_wrap()
            .gap(6)
            .children(
              chips.map((m) => {
                const active = this.machineFilter === m;
                const busy = m !== "all" && this.refreshing.has(m);
                const label = m === "all" ? "All" : m;
                return h_flex()
                  .id(`pl-chip-${m}`)
                  .px(8)
                  .py(3)
                  .gap(5)
                  .items_center()
                  .cursor_pointer()
                  .bg(active ? t.raised : "#00000000")
                  .hover((s) => s.bg(t.raised))
                  .on_click((_e, cx) => {
                    this.machineFilter = m;
                    this.at = 0;
                    this.scroll = 0;
                    this.input.focus();
                    cx.notify();
                  })
                  .child(div().text_size(11.5).text_color(active ? t.accent : t.muted).when(active, (d) => d.font_semibold()).child(label))
                  .when(busy, (d) => d.child(svg("mods/workspace-chrome/spinner.svg").size(10).text_color(t.dim).spin(900)));
              }),
            ),
        ),
      )
      .child(
        !rows.length && scanning
          ? div().px(16).py(14).text_size(13).text_color(t.dim).child("Scanning project folders…")
          : !rows.length && activeErr
            ? div().px(16).py(14).text_size(13).text_color(t.blocked).child(activeErr)
            : rows.length
              ? div()
                  .id("pl-list")
                  .relative()
                  .when(fixed, (el) => el.h(LIST_H).overflow_hidden())
                  .on_scroll_wheel((e, cx) => {
                    this.scroll = Math.max(0, Math.min(this.scroll - e.delta.y, maxScroll));
                    while (this.at < rows.length - 1 && this.at * ROW_H < this.scroll) this.at++;
                    while (this.at > 0 && (this.at + 1) * ROW_H > this.scroll + LIST_H) this.at--;
                    cx.notify();
                  })
                  .children(fixed ? list : [v_flex().children(list)])
              : div().px(16).py(14).text_size(13).text_color(t.dim).child(`No project matches "${this.query}".`),
      )
      .child(
        h_flex()
          .px(4)
          .gap(16)
          .text_size(11)
          .text_color(t.dim)
          .child(div().flex_1().child(chips.length > 2 ? "↵ open or create space   ⇥ switch machine" : "↵ open or create space"))
          .when(scanning, (el) => el.child(div().text_color(t.muted).child("refreshing…")))
          .child(div().flex_none().child(`${rows.length} projects`)),
      );
  }
}
