// Unified Inbox: T3-style 3-line cards merging T3 Code threads and Herdr terminal agents.

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import {
  agents,
  appHome,
  checking,
  exec,
  focused,
  home,
  layout,
  machines,
  notify,
  panes,
  readTextFile,
  run,
  setAgentOrder,
  setShared,
  shared,
  spaces,
  terminals,
  theme,
  window,
} from "herdr";

const POLL_MS = 3000;
const RANK = { blocked: 4, pending: 4, failed: 4, working: 3, done: 2, idle: 1 };
const SECTION = { 4: "Needs you", 3: "Working", 2: "Done", 1: "Idle" };
const SECTION_STATUS = { 4: "blocked", 3: "working", 2: "done" };
const SOURCE_FILTERS = [
  { id: "all", label: "All" },
  { id: "t3", label: "T3" },
  { id: "cli", label: "CLI" },
];

const PROVIDERS = {
  antigravity: { icon: "icons/antigravity.svg", tint: false, label: "Antigravity" },
  claude: { icon: "icons/claude.svg", tint: false, label: "Claude" },
  claudeagent: { icon: "icons/claude.svg", tint: false, label: "Claude" },
  codex: { icon: "icons/codex.svg", tint: false, label: "Codex" },
  opencode: { icon: "icons/opencode.svg", tint: true, color: "#5b9bbd", label: "OpenCode" },
  cursor: { icon: "icons/cursor.svg", tint: true, color: "#8b8b8b", label: "Cursor" },
  grok: { icon: "icons/grok.svg", tint: true, label: "Grok" },
};

const MONO_TONES = ["ansi4", "ansi5", "ansi6", "ansi2", "ansi3", "ansi1"];

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

function toggleSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  if (!narrow()) setShared("sidebar.width", width);
  setShared("sidebar.collapsed", !narrow());
  run("layout.resize", { id: "sidebar", px: narrow() ? (shared("sidebar.width") ?? 268) : window()?.platform === "macos" ? 76 : 44 });
}

const clean = (s) => (s ?? "").replace(/^(?:\[ [!.] \] |[✋⏳]\uFE0F?(?=\s)|(?!(?:\p{Emoji}\uFE0F|[#*]\u20E3))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u, "").trim();

function leadPanes(all) {
  const leads = new Map();
  for (const p of all) {
    if (!p.terminal) continue;
    const current = leads.get(p.tab);
    if (!current || (!current.program?.agent && (p.program?.agent || (!current.focused && p.focused)))) leads.set(p.tab, p);
  }
  return leads;
}

function tabTitle(tab, l) {
  const prog = l?.program?.name;
  const live = clean(l?.title);
  const path = /^[~/]|^[A-Za-z]:\\/.test((l?.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== (l?.terminal ?? l?.address) && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== l?.program?.key;
  return (tab.name === prog || !tab.named) && telling ? live : tab.name;
}

const kidStatus = (k, listed) => {
  if (listed.has(k.address)) return listed.get(k.address);
  const s = k.status;
  return s === "error" ? "blocked" : s === "done" ? "idle" : s;
};

function agoMs(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return s < 10 ? "now" : `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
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
    || (f && (activeFolder === f || activeFolder.startsWith(`${f}/`) || f.startsWith(`${activeFolder}/`)));
}

function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

function providerSpec(raw, t) {
  const norm = String(raw ?? "").toLowerCase().split("_")[0];
  const spec = PROVIDERS[norm];
  if (!spec) return null;
  return {
    icon: spec.icon,
    tint: spec.tint,
    color: spec.color ?? t.muted,
    label: spec.label,
  };
}

function monogramText(name) {
  const cleanName = String(name ?? "").trim();
  if (!cleanName) return "T3";
  const tail = cleanName.includes("/") ? cleanName.split("/").pop() : cleanName;
  const parts = tail.split(/[-_.\s]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  const letters = tail.replace(/[^a-zA-Z0-9]/g, "");
  return (letters.slice(0, 2) || cleanName.slice(0, 2)).toUpperCase();
}

function hashColor(name, t) {
  let h = 0;
  const s = String(name ?? "");
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  const key = MONO_TONES[Math.abs(h) % MONO_TONES.length];
  return t[key] ?? t.accent;
}

export default class Inbox extends View {
  init(_props, cx) {
    this.t3Items = [];
    this.t3Counts = { pending: 0, working: 0, failed: 0, done: 0, idle: 0, total: 0 };
    this.t3Error = null;
    this.script = null;
    this.busy = false;
    this.timerOn = false;
    this.prevT3 = null;
    this.hovered = null;

    this.folded = new Set();
    this.source = localStorage.getItem("source") || "all";
    if (!SOURCE_FILTERS.some((f) => f.id === this.source)) this.source = "all";
    this.filterSpace = localStorage.getItem("filterSpace") === "true";
    this.sortBySpace = localStorage.getItem("sortBySpace") === "true";
    this.workingFolded = localStorage.getItem("workingFolded") === "true";

    try { this.changed = JSON.parse(localStorage.getItem("changed") ?? "{}"); } catch { this.changed = {}; }
    if (!this.changed || typeof this.changed !== "object" || Array.isArray(this.changed)) this.changed = {};

    if (checking()) return;
    this.startTimers(cx);
    this.refreshT3(cx);
  }

  startTimers(cx) {
    if (this.timerOn) return;
    this.timerOn = true;
    cx.timer.every(POLL_MS, (cx) => {
      if (window()?.visible === false) {
        this.timerOn = false;
        return false;
      }
      this.refreshT3(cx);
    });
    cx.timer.every(30000, (cx) => {
      if (window()?.visible === false) return false;
      cx.notify();
    });
  }

  publishT3Counts(counts) {
    const prev = shared("inbox.t3Counts");
    const next = {
      pending: counts.pending ?? 0,
      failed: counts.failed ?? 0,
      working: counts.working ?? 0,
      done: counts.done ?? 0,
      idle: counts.idle ?? 0,
      total: counts.total ?? 0,
      at: Date.now(),
    };
    if (
      prev &&
      prev.pending === next.pending &&
      prev.failed === next.failed &&
      prev.working === next.working &&
      prev.done === next.done &&
      prev.total === next.total &&
      Date.now() - (prev.at ?? 0) < 2500
    ) {
      return;
    }
    setShared("inbox.t3Counts", next);
  }

  refreshT3(cx) {
    if (this.busy) return;
    this.busy = true;
    const path = `${appHome()}/mods/inbox/query.py`;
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

        const combined = [];
        const counts = { pending: 0, working: 0, failed: 0, done: 0, idle: 0, total: 0 };
        let ok = false;

        for (const r of settled) {
          if (r.status !== "fulfilled" || !r.value) continue;
          ok = true;
          combined.push(...r.value.active, ...r.value.working);
          counts.pending += r.value.counts.pending ?? 0;
          counts.working += r.value.counts.working ?? 0;
          counts.failed += r.value.counts.failed ?? 0;
          counts.done += r.value.counts.done ?? 0;
          counts.idle += r.value.counts.idle ?? 0;
        }
        counts.total = combined.length;

        if (ok) {
          this.t3Error = null;
          this.checkT3Transitions(combined);
          this.t3Items = combined;
          this.t3Counts = counts;
          this.publishT3Counts(counts);
        } else {
          this.t3Error = "Failed to read T3 state";
        }
      } catch (e) {
        this.t3Error = String(e?.message ?? e).slice(0, 120);
      } finally {
        this.busy = false;
      }
      cx.notify();
    });
  }

  checkT3Transitions(next) {
    const map = new Map(next.map((t) => [t.key, t]));
    if (this.prevT3) {
      for (const t of next) {
        const prev = this.prevT3.get(t.key);
        if (t.status === "pending" && prev?.status !== "pending") {
          notify({ title: "T3 Code needs you", body: t.title, level: "warning" });
        } else if (prev?.status === "working" && t.status === "failed") {
          notify({ title: "T3 run failed", body: t.title, level: "error" });
        } else if (prev?.status === "working" && (t.status === "done" || t.status === "idle")) {
          notify({ title: "T3 run finished", body: t.title, level: "info" });
        }
      }
    }
    this.prevT3 = map;
  }

  trackAgents(list, now) {
    let dirty = false;
    for (const a of list) {
      const s = a.status === "done" ? "idle" : a.status;
      if (this.changed[a.address]?.s === s) continue;
      this.changed[a.address] = { s, at: now };
      dirty = true;
    }
    if (!dirty) return;
    const listed = new Set(list.map((a) => a.address));
    for (const [k, c] of Object.entries(this.changed)) {
      if (!listed.has(k) && now - c.at > 30 * 86400000) delete this.changed[k];
    }
    localStorage.setItem("changed", JSON.stringify(this.changed));
  }

  tree(all, addr, lead = []) {
    const kids = all.filter((k) => k.parent === addr && k.state === "live");
    return kids.flatMap((k, i) => {
      const last = i === kids.length - 1;
      return [
        { t: k, lines: [...lead, last ? "└" : "├"] },
        ...this.tree(all, k.address, [...lead, last ? "" : "│"]),
      ];
    });
  }

  openThread(item) {
    const folder = normPath(item.folder || item.workspaceRoot);
    if (!folder) return;
    const machine = item.machine ?? null;
    const homeDir = normPath(home());
    const ps = panes();
    const candidates = spaces().filter((s) => (s.machine ?? null) === machine);
    const pathsOf = (s) => {
      const tabIds = new Set((s.tabs ?? []).map((tb) => tb.id));
      const list = [normPath(s.folder), ...ps.filter((p) => tabIds.has(p.tab) && p.cwd).map((p) => normPath(p.cwd))];
      return [...new Set(list.filter(Boolean))];
    };

    // 1. Exact folder or live pane cwd match on that machine.
    let sp = candidates.find((s) => pathsOf(s).includes(folder));
    // 2. Fallback to project subpath match, never letting home (~) swallow subprojects.
    if (!sp) {
      sp = candidates.find((s) =>
        pathsOf(s).some((f) => f !== homeDir && (folder.startsWith(`${f}/`) || f.startsWith(`${folder}/`))),
      );
    }

    if (sp) run("space.select", { id: sp.id });
    else run("space.new", { folder, machine: machine ?? "" });
  }

  statusPill(t, status) {
    if (status === "pending" || status === "blocked") {
      return h_flex()
        .h(16)
        .px(4)
        .gap(3)
        .flex_none()
        .items_center()
        .bg(t.blocked + "26")
        .text_size(9.5)
        .font_semibold()
        .text_color(t.blocked)
        .child("! Needs you");
    }
    if (status === "failed") {
      return h_flex()
        .h(16)
        .px(4)
        .flex_none()
        .items_center()
        .bg(t.ansi1 + "26")
        .text_size(9.5)
        .font_semibold()
        .text_color(t.ansi1)
        .child("× Failed");
    }
    if (status === "working") {
      return svg("mods/workspace-chrome/spinner.svg").size(11).flex_none().text_color(t.working).spin(900);
    }
    if (status === "done") {
      return div().size(6).flex_none().bg(t.done);
    }
    return null;
  }

  prBadge(t, pr) {
    if (!pr?.number) return null;
    const state = String(pr.state ?? "open").toLowerCase();
    const checksFail = pr.checksState === "failure" || pr.checksState === "error";
    let iconName = "pull-request";
    let color = t.ansi6 ?? t.done;
    if (state === "merged") {
      iconName = "merged";
      color = t.ansi5 ?? t.accent;
    } else if (state === "closed") {
      iconName = "closed";
      color = t.ansi1;
    } else if (pr.isDraft) {
      iconName = "draft";
      color = t.dim;
    } else if (checksFail) {
      color = t.blocked;
    }
    return h_flex()
      .gap(3)
      .flex_none()
      .items_center()
      .text_size(10)
      .text_color(color)
      .child(svg(`mods/branch-pr/icons/${iconName}.svg`).size(11).flex_none())
      .child(String(pr.number));
  }

  monogram(label, t) {
    const fg = hashColor(label, t);
    return div()
      .size(16)
      .flex_none()
      .flex()
      .items_center()
      .justify_center()
      .bg(fg + "26")
      .text_size(8.5)
      .font_bold()
      .text_color(fg)
      .child(monogramText(label));
  }

  cardAccent(t, status) {
    if (status === "pending" || status === "blocked") return t.blocked;
    if (status === "failed") return t.ansi1;
    return null;
  }

  t3Card(t, item) {
    const host = item.machine ? item.machine.replace(/^tc-/, "") : null;
    const ms = Date.parse(item.updatedAt);
    const timeStr = Number.isFinite(ms) ? agoMs(Math.max(0, Date.now() - ms)) : "";
    const repoLabel = item.repository || item.project || "T3";
    const branchLabel = item.branch || (item.isWorktree ? "worktree" : "");
    const prov = providerSpec(item.provider, t);
    const pill = this.statusPill(t, item.status);
    const prEl = this.prBadge(t, item.pr);
    const accent = this.cardAccent(t, item.status);

    const tipLines = [
      `${repoLabel}${host ? ` (${host})` : ""}`,
      `${item.status}${item.model ? ` · ${item.model}` : ""}${item.runtimeMode ? ` · ${item.runtimeMode}` : ""}`,
      item.pr?.number ? `PR #${item.pr.number}${item.pr.title ? `: ${item.pr.title}` : ""}` : null,
      item.folder || null,
    ].filter(Boolean);

    return h_flex()
      .id(`inb-t3-${item.key}`)
      .flex_none()
      .items_stretch()
      .bg(t.raised)
      .border(1)
      .border_color(t.border)
      .cursor_pointer()
      .hover((s) => s.bg(t.selected))
      .tooltip(tipLines.join("\n"))
      .on_click(() => this.openThread(item))
      .when(Boolean(accent), (el) => el.child(div().w(2).flex_none().bg(accent)))
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .px(8)
          .py(6)
          .gap(3)
          // Line 1: monogram + repo/project + status/host/age
          .child(
            h_flex()
              .gap(6)
              .items_center()
              .child(this.monogram(repoLabel, t))
              .child(div().flex_1().min_w(0).truncate().text_size(10.5).text_color(t.muted).child(repoLabel))
              .when(Boolean(pill), (el) => el.child(pill))
              .when(Boolean(host), (el) => el.child(div().flex_none().text_size(10).text_color(t.dim).child(host)))
              .when(Boolean(timeStr), (el) => el.child(div().flex_none().text_size(10).text_color(t.dim).child(timeStr))),
          )
          // Line 2: title
          .child(
            div()
              .min_w(0)
              .truncate()
              .text_size(12)
              .when(item.status !== "idle", (el) => el.font_medium())
              .text_color(item.status === "idle" ? t.muted : t.foreground)
              .child(item.title),
          )
          // Line 3: branch + PR / subagents / machine icon / provider icon
          .child(
            h_flex()
              .gap(6)
              .items_center()
              .child(
                div()
                  .flex_1()
                  .min_w(0)
                  .truncate()
                  .text_size(10.5)
                  .text_color(t.dim)
                  .child(branchLabel || "no branch"),
              )
              .when(Boolean(prEl), (el) => el.child(prEl))
              .when(item.subagents > 0, (el) =>
                el.child(div().flex_none().text_size(10).font_semibold().text_color(t.accent).child(`+${item.subagents}`)),
              )
              .child(
                svg(`mods/workspace-chrome/${host ? "server" : "monitor"}.svg`)
                  .size(11)
                  .flex_none()
                  .text_color(t.dim),
              )
              .child(
                prov
                  ? icon(prov, 12, prov.color)
                  : svg("mods/inbox/t3.svg").size(11).flex_none().text_color(t.muted),
              ),
          ),
      );
  }

  subRow(t, s, shown) {
    const k = s.t;
    const st = kidStatus(k, this.listed);
    const pic = icon(k.program, 12, t.foreground);
    const on = k.address === shown;
    return h_flex()
      .id(`inb-sub-${k.address}`)
      .pl(14)
      .pr(8)
      .h(24)
      .flex_none()
      .gap(6)
      .items_center()
      .text_size(11.5)
      .bg(on ? t.selected : t.chrome)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click(() => (this.listed.has(k.address) ? run("pane.focus", { terminal: k.address }) : run("terminal.peek", { terminal: k.address })))
      .child(
        h_flex().gap(0).items_center().children(
          s.lines.map((l) =>
            div().self_start().mt(-4).w(9).h(17).mr(3).flex_none()
              .when(Boolean(l), (el) => el.border_l(1.5).border_color(t.input))
              .when(l === "└" || l === "├", (el) => el.border_b(1.5)),
          ),
        ),
      )
      .when(Boolean(pic), (el) => el.child(pic))
      .child(div().flex_1().min_w(0).truncate().text_color(on ? t.foreground : t.muted).child(k.name || k.template || k.program?.name || k.address))
      .when(Boolean(this.statusPill(t, st)), (el) => el.child(this.statusPill(t, st)));
  }

  agentCard(t, item, now) {
    const a = item.agent;
    const subs = item.subs;
    const pic = icon(a.program, 12, t.foreground);
    const machine = a.address.includes("/") ? a.address.split("/")[0] : null;
    const when = this.changed[a.address]?.at ?? 0;
    const idle = a.status === "idle" && !a.focused;
    const isPinned = a.pinned;
    const open = !this.folded.has(a.address);
    const accent = this.cardAccent(t, a.status);
    const pill = this.statusPill(t, a.status);
    const spaceLabel = a.space_name || "Workspace";
    const cardTitle = item.detail || a.program?.name || spaceLabel;

    const pin = div()
      .id(`inb-pin-${a.address}`)
      .flex_none()
      .p(1)
      .text_color(t.dim)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip(isPinned ? "Unpin" : "Pin to the top")
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run("terminal.pin", { terminal: a.address, pinned: !isPinned });
        this.hovered = null;
        cx.notify();
      })
      .child(svg(`mods/workspace-chrome/${isPinned ? "pin-off" : "pin"}.svg`).size(11));

    const foldBtn = div()
      .id(`inb-fold-${a.address}`)
      .h(16)
      .px(3)
      .gap(2)
      .flex()
      .items_center()
      .text_size(10)
      .text_color(t.dim)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        open ? this.folded.add(a.address) : this.folded.delete(a.address);
        cx.notify();
      })
      .child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(10).flex_none())
      .when(!open, (el) => el.child(String(subs.length)));

    return h_flex()
      .id(`inb-ag-${a.address}`)
      .flex_none()
      .items_stretch()
      .bg(a.focused ? t.selected : t.raised)
      .border(1)
      .border_color(t.border)
      .cursor_pointer()
      .hover((s) => s.bg(t.selected))
      .on_hover((on, cx) => {
        if (on) this.hovered = a.address;
        else if (this.hovered === a.address) this.hovered = null;
        cx.notify();
      })
      .on_click(() => run("pane.focus", { pane: a.pane }))
      .when(Boolean(accent), (el) => el.child(div().w(2).flex_none().bg(accent)))
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .px(8)
          .py(6)
          .gap(3)
          // Line 1: space monogram + space name + status/pin/age
          .child(
            h_flex()
              .gap(6)
              .items_center()
              .child(this.monogram(spaceLabel, t))
              .child(div().flex_1().min_w(0).truncate().text_size(10.5).text_color(t.muted).child(spaceLabel))
              .when(Boolean(pill), (el) => el.child(pill))
              .when(Boolean(machine), (el) => el.child(div().flex_none().text_size(10).text_color(t.dim).child(machine)))
              .when(this.hovered === a.address, (el) => el.child(pin))
              .when(this.hovered !== a.address && Boolean(when), (el) =>
                el.child(div().flex_none().text_size(10).text_color(t.dim).child(agoMs(now - when))),
              ),
          )
          // Line 2: title
          .child(
            div()
              .min_w(0)
              .truncate()
              .text_size(12)
              .when(!idle, (el) => el.font_medium())
              .text_color(idle ? t.muted : t.foreground)
              .child(cardTitle),
          )
          // Line 3: branch/folder + CLI badge / subagents / machine icon / program icon
          .child(
            h_flex()
              .gap(6)
              .items_center()
              .child(
                div()
                  .flex_1()
                  .min_w(0)
                  .truncate()
                  .text_size(10.5)
                  .text_color(t.dim)
                  .child(item.branch || a.program?.name || "terminal"),
              )
              .when(subs.length > 0, (el) => el.child(foldBtn))
              .child(div().flex_none().text_size(9.5).text_color(t.dim).child("CLI"))
              .child(
                svg(`mods/workspace-chrome/${machine ? "server" : "monitor"}.svg`)
                  .size(11)
                  .flex_none()
                  .text_color(t.dim),
              )
              .when(Boolean(pic), (el) => el.child(pic)),
          ),
      );
  }

  render(cx) {
    if (!checking() && !this.timerOn && window()?.visible !== false) this.startTimers(cx);
    const t = theme();
    const collapsed = narrow();
    const now = Date.now();

    let agentList = agents();
    this.listed = new Map(agentList.map((a) => [a.address, a.status]));
    const allTerminals = terminals();
    this.trackAgents(agentList, now);
    const shownAgent = focused()?.agent;

    const nested = new Set(collapsed ? [] : agentList.flatMap((a) => this.tree(allTerminals, a.address).map((s) => s.t.address)));
    agentList = agentList.filter((a) => a.pinned || !nested.has(a.address));

    const tabCounts = new Map();
    for (const a of agentList) tabCounts.set(a.tab, (tabCounts.get(a.tab) ?? 0) + 1);
    const leads = leadPanes(panes());
    const allSpaces = spaces();
    const spaceBranch = new Map(allSpaces.map((s) => [s.id, s.branch || ""]));
    const tabMap = new Map(allSpaces.flatMap((s) => s.tabs).map((tab) => [tab.id, tab]));

    const kidRank = (k) => {
      const s = kidStatus(k, this.listed);
      return RANK[s === "done" ? "idle" : s] ?? 0;
    };
    const agentUrgency = new Map(
      agentList.map((a) => [a.address, Math.max(RANK[a.status] ?? 1, ...this.tree(allTerminals, a.address).map((s) => kidRank(s.t)))]),
    );

    const sortedAgents = [...agentList].sort((x, y) => {
      if (x.pinned !== y.pinned) return x.pinned ? -1 : 1;
      return (agentUrgency.get(y.address) - agentUrgency.get(x.address))
        || ((this.changed[y.address]?.at ?? 0) - (this.changed[x.address]?.at ?? 0))
        || (y.seq - x.seq);
    });
    setAgentOrder(sortedAgents.map((a) => a.address));

    if (collapsed) {
      const blockedCount = sortedAgents.filter((a) => a.status === "blocked").length + (this.t3Counts.pending ?? 0) + (this.t3Counts.failed ?? 0);
      const workCount = sortedAgents.filter((a) => a.status === "working").length + (this.t3Counts.working ?? 0);
      const tone = blockedCount > 0 ? t.blocked : workCount > 0 ? t.working : t.dim;
      return v_flex()
        .id("inbox-rail-root")
        .size_full()
        .min_h(0)
        .bg(t.chrome)
        .py(6)
        .items_center()
        .justify_between()
        .child(
          div()
            .id("inbox-rail-badge")
            .size(28)
            .flex()
            .items_center()
            .justify_center()
            .text_color(tone)
            .tooltip(`Inbox: ${blockedCount} needs you · ${workCount} working`)
            .child(blockedCount > 0 ? `!${blockedCount}` : workCount > 0 ? `${workCount}` : "0"),
        )
        .child(
          div()
            .id("inbox-unfold")
            .size(28)
            .flex()
            .items_center()
            .justify_center()
            .text_color(t.dim)
            .hover((s) => s.text_color(t.foreground))
            .cursor_pointer()
            .on_click(toggleSidebar)
            .child("»"),
        );
    }

    const activeSpace = allSpaces.find((s) => s.active);

    const agentLabels = new Map(sortedAgents.map((a) => {
      const tab = tabMap.get(a.tab);
      const many = tabCounts.get(a.tab) > 1;
      return [a.address, tab ? tabTitle(many ? { ...tab, named: false } : tab, many ? a : leads.get(a.tab)) : (a.title || a.program?.name || "")];
    }));
    const agentDetailMap = new Map(sortedAgents.map((a) => {
      const lbl = agentLabels.get(a.address);
      return [a.address, /^\d+$/.test(lbl) ? null : lbl];
    }));
    const seen = {};
    for (const a of sortedAgents) {
      const k = `${a.space_name}\u0000${agentDetailMap.get(a.address) ?? ""}`;
      seen[k] = (seen[k] ?? 0) + 1;
    }
    for (const a of sortedAgents) {
      if (agentDetailMap.get(a.address) == null && seen[`${a.space_name}\u0000`] > 1) {
        agentDetailMap.set(a.address, agentLabels.get(a.address));
      }
    }

    const agentItems = sortedAgents
      .filter((a) => !this.filterSpace || !activeSpace || a.space === activeSpace.id)
      .map((a) => {
        const subs = this.tree(allTerminals, a.address);
        const det = agentDetailMap.get(a.address);
        const ts = this.changed[a.address]?.at ?? 0;
        return {
          kind: "cli",
          key: `cli:${a.address}`,
          pinned: Boolean(a.pinned),
          rank: agentUrgency.get(a.address) ?? 1,
          ts,
          spaceName: a.space_name || "Workspace",
          spaceKey: `sp:${a.space}`,
          branch: spaceBranch.get(a.space) || "",
          agent: a,
          subs,
          detail: det,
        };
      });

    const t3Filtered = this.t3Items
      .filter((item) => !this.filterSpace || matchesSpace(item, activeSpace))
      .map((item) => {
        const ms = Date.parse(item.updatedAt);
        return {
          kind: "t3",
          key: `t3:${item.key}`,
          pinned: Boolean(item.pinned),
          rank: RANK[item.status] ?? 1,
          ts: Number.isFinite(ms) ? ms : 0,
          spaceName: item.project || "T3",
          spaceKey: `t3proj:${item.project || item.workspaceRoot || "t3"}`,
          item,
        };
      });

    let items = [];
    if (this.source === "all" || this.source === "t3") items.push(...t3Filtered);
    if (this.source === "all" || this.source === "cli") items.push(...agentItems);

    let workingItems = [];
    if (this.sortBySpace) {
      items.sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return a.spaceName.localeCompare(b.spaceName) || (b.rank - a.rank) || (b.ts - a.ts);
      });
    } else {
      workingItems = items.filter((e) => !e.pinned && e.rank === RANK.working).sort((a, b) => b.ts - a.ts);
      items = items.filter((e) => e.pinned || e.rank !== RANK.working);
      items.sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return (b.rank - a.rank) || (b.ts - a.ts);
      });
    }

    const groups = [];
    for (const entry of items) {
      const gid = entry.pinned ? "pinned" : this.sortBySpace ? entry.spaceKey : `sec-${entry.rank}`;
      const glabel = entry.pinned ? "Pinned" : this.sortBySpace ? entry.spaceName : (SECTION[entry.rank] ?? "Idle");
      const gstatus = entry.pinned || this.sortBySpace ? null : (SECTION_STATUS[entry.rank] ?? null);
      if (groups.at(-1)?.id === gid) groups.at(-1).members.push(entry);
      else groups.push({ id: gid, label: glabel, status: gstatus, members: [entry] });
    }

    const renderEntry = (entry) => {
      if (entry.kind === "t3") return [this.t3Card(t, entry.item)];
      const card = this.agentCard(t, entry, now);
      if (this.folded.has(entry.agent.address) || !entry.subs.length) return [card];
      return [card, ...entry.subs.map((s) => this.subRow(t, s, shownAgent))];
    };

    const renderHeader = (g) => {
      const open = !this.folded.has(g.id);
      return h_flex()
        .id(`inb-grp-${g.id}`)
        .px(4)
        .pt(6)
        .h(24)
        .flex_none()
        .gap(6)
        .items_center()
        .text_size(11)
        .font_medium()
        .cursor_pointer()
        .hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => {
          open ? this.folded.add(g.id) : this.folded.delete(g.id);
          cx.notify();
        })
        .child(div().truncate().text_color(t[g.status] ?? t.dim).child(g.label))
        .child(div().text_color(t.dim).child(String(g.members.length)))
        .child(div().flex_1())
        .when(!open, (el) => el.child(svg("mods/workspace-chrome/chevron-right.svg").size(11).flex_none().text_color(t.dim)));
    };

    const rows = groups.flatMap((g) => [renderHeader(g), ...(this.folded.has(g.id) ? [] : g.members.flatMap(renderEntry))]);

    return v_flex()
      .id("inbox-root")
      .size_full()
      .min_h(0)
      .bg(t.chrome)
      .text_size(12.5)
      .child(
        h_flex()
          .id("inbox-controls")
          .h(28)
          .px(8)
          .gap(4)
          .flex_none()
          .items_center()
          .border_b(1)
          .border_color(t.border)
          .child(
            h_flex()
              .gap(2)
              .items_center()
              .children(
                SOURCE_FILTERS.map((f) => {
                  const on = this.source === f.id;
                  return div()
                    .id(`inb-src-${f.id}`)
                    .h(20)
                    .px(6)
                    .flex()
                    .items_center()
                    .text_size(10.5)
                    .cursor_pointer()
                    .bg(on ? t.selected : t.chrome)
                    .text_color(on ? t.foreground : t.dim)
                    .hover((s) => s.bg(t.hover).text_color(t.foreground))
                    .on_click((_e, cx) => {
                      this.source = f.id;
                      localStorage.setItem("source", f.id);
                      cx.notify();
                    })
                    .child(f.label);
                }),
              ),
          )
          .child(div().flex_1())
          .child(
            div()
              .id("inb-space-filter")
              .h(20)
              .px(6)
              .flex()
              .items_center()
              .text_size(10.5)
              .cursor_pointer()
              .bg(this.filterSpace ? t.selected : t.chrome)
              .text_color(this.filterSpace ? t.accent : t.dim)
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .tooltip(this.filterSpace ? "Filtering to current space · click for all spaces" : "Showing all spaces · click to filter to current space")
              .on_click((_e, cx) => {
                this.filterSpace = !this.filterSpace;
                localStorage.setItem("filterSpace", String(this.filterSpace));
                cx.notify();
              })
              .child(this.filterSpace ? "Space" : "Global"),
          )
          .child(
            div()
              .id("inb-sort")
              .size(20)
              .flex()
              .items_center()
              .justify_center()
              .cursor_pointer()
              .text_color(this.sortBySpace ? t.foreground : t.dim)
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .tooltip(this.sortBySpace ? "Grouped by space · click for priority" : "Sorted by priority · click to group by space")
              .on_click((_e, cx) => {
                this.sortBySpace = !this.sortBySpace;
                localStorage.setItem("sortBySpace", String(this.sortBySpace));
                cx.notify();
              })
              .child(svg(`mods/workspace-chrome/${this.sortBySpace ? "layers" : "clock"}.svg`).size(12.5)),
          ),
      )
      .child(
        v_flex()
          .id("inbox-list")
          .flex_1()
          .min_h(0)
          .px(6)
          .pt(2)
          .pb(8)
          .gap(4)
          .overflow_y_scrollbar()
          .mode("always")
          .when(Boolean(this.t3Error) && this.source !== "cli", (el) =>
            el.child(div().px(6).py(6).text_size(11).text_color(t.ansi1).child(this.t3Error)),
          )
          .when(rows.length === 0 && workingItems.length === 0, (el) =>
            el.child(
              div()
                .px(8)
                .py(12)
                .text_size(11.5)
                .text_color(t.dim)
                .child(this.filterSpace ? "Nothing active in this space." : "All caught up."),
            ),
          )
          .children(rows),
      )
      .when(workingItems.length > 0, (el) =>
        el.child(
          v_flex()
            .id("inbox-working-group")
            .flex_none()
            .border_t(1)
            .border_color(t.border)
            .px(6)
            .py(4)
            .gap(4)
            .child(
              h_flex()
                .id("inbox-working-header")
                .h(24)
                .px(4)
                .gap(6)
                .items_center()
                .cursor_pointer()
                .text_size(11)
                .text_color(t.dim)
                .hover((h) => h.bg(t.hover).text_color(t.foreground))
                .on_click((_ev, cx) => {
                  this.workingFolded = !this.workingFolded;
                  localStorage.setItem("workingFolded", String(this.workingFolded));
                  cx.notify();
                })
                .child(svg("mods/workspace-chrome/spinner.svg").size(11).flex_none().text_color(t.working).spin(900))
                .child(div().flex_1().font_medium().text_color(t.working).child("Working"))
                .child(div().text_size(10.5).text_color(t.dim).child(String(workingItems.length)))
                .child(svg(`mods/workspace-chrome/chevron-${this.workingFolded ? "right" : "down"}.svg`).size(11).flex_none()),
            )
            .when(!this.workingFolded, (w) =>
              w.child(
                v_flex()
                  .id("inbox-working-list")
                  .max_h(190)
                  .gap(4)
                  .overflow_y_scrollbar()
                  .children(workingItems.flatMap(renderEntry)),
              ),
            ),
        ),
      );
  }
}
