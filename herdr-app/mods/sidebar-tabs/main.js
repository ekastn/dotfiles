// 3-tab switcher for the left sidebar stack: Spaces · Inbox · Usage.

import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import {
  agents,
  appHome,
  checking,
  exec,
  layout,
  machines,
  nextCommand,
  readTextFile,
  run,
  setShared,
  shared,
  theme,
  window,
} from "herdr";

const STACK_ID = "sidebar-stack";
const BOOT_POLL_MS = 5000;

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

export default class SidebarTabs extends View {
  init(_props, cx) {
    this.script = null;
    this.busy = false;
    this.timerOn = false;
    if (checking()) return;

    cx.spawn(async (cx) => {
      for (;;) {
        const cmd = await nextCommand();
        if (cmd === "spaces" || cmd === "inbox" || cmd === "t3-limits") {
          run("layout.select", { stack: STACK_ID, child: cmd });
        } else if (cmd === "usage") {
          run("layout.select", { stack: STACK_ID, child: "t3-limits" });
        }
        cx.notify();
      }
    });

    this.startTimer(cx);
    this.probeT3IfStale(cx);
  }

  startTimer(cx) {
    if (this.timerOn) return;
    this.timerOn = true;
    cx.timer.every(BOOT_POLL_MS, (cx) => {
      if (window()?.visible === false) {
        this.timerOn = false;
        return false;
      }
      this.probeT3IfStale(cx);
    });
  }

  // Only probes T3 counts before `inbox` is opened the first time (once `inbox` is alive it updates `inbox.t3Counts`).
  probeT3IfStale(cx) {
    if (this.busy) return;
    const prev = shared("inbox.t3Counts");
    if (prev?.at && Date.now() - prev.at < 4500) return;

    this.busy = true;
    const path = `${appHome()}/mods/inbox/query.py`;
    cx.spawn(async (cx) => {
      try {
        if (!this.script) this.script = await readTextFile(path);
        const targets = [
          null,
          ...machines().filter((m) => m.name && m.layout === "ready").map((m) => m.name),
        ];
        const settled = await Promise.allSettled(
          targets.map(async (machine) => {
            const res = await exec("python3", ["-c", this.script], { ...(machine ? { on: machine } : {}), timeout: 5000 });
            if (res.code !== 0 || !res.stdout.trim()) return null;
            return JSON.parse(res.stdout).counts ?? {};
          }),
        );
        const next = { pending: 0, failed: 0, working: 0, done: 0, idle: 0, total: 0, at: Date.now() };
        let ok = false;
        for (const r of settled) {
          if (r.status !== "fulfilled" || !r.value) continue;
          ok = true;
          next.pending += r.value.pending ?? 0;
          next.failed += r.value.failed ?? 0;
          next.working += r.value.working ?? 0;
          next.done += r.value.done ?? 0;
          next.idle += r.value.idle ?? 0;
          next.total += r.value.total ?? 0;
        }
        if (ok) {
          const cur = shared("inbox.t3Counts");
          if (!cur?.at || Date.now() - cur.at >= 4000) setShared("inbox.t3Counts", next);
        }
      } catch {
      } finally {
        this.busy = false;
      }
      cx.notify();
    });
  }

  render(cx) {
    if (!checking() && !this.timerOn && window()?.visible !== false) this.startTimer(cx);
    const t = theme();
    const stack = find(layout(), STACK_ID);
    const active = stack?.active ?? "spaces";
    const collapsed = narrow();

    const ag = agents();
    const t3 = shared("inbox.t3Counts") ?? {};
    const urgentCount = ag.filter((a) => a.status === "blocked").length + (t3.pending ?? 0) + (t3.failed ?? 0);
    const workingCount = ag.filter((a) => a.status === "working").length + (t3.working ?? 0);
    const doneCount = ag.filter((a) => a.status === "done").length + (t3.done ?? 0);

    if (collapsed) {
      const order = ["spaces", "inbox", "t3-limits"];
      const nextTab = order[(order.indexOf(active) + 1) % order.length];
      const icon = active === "inbox" ? "mods/inbox/t3.svg" : active === "t3-limits" ? "mods/t3-limits/usage.svg" : "mods/workspace-chrome/layers.svg";
      return h_flex()
        .id("st-rail")
        .size_full()
        .bg(t.chrome)
        .border_b(1)
        .border_color(t.border)
        .items_center()
        .justify_center()
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .tooltip(`Tab: ${active === "t3-limits" ? "Usage" : active} · click to switch`)
        .on_click(() => run("layout.select", { stack: STACK_ID, child: nextTab }))
        .child(svg(icon).size(13).text_color(urgentCount > 0 ? t.blocked : t.foreground));
    }

    const fade = (c, alpha = "80") => (typeof c === "string" && c.length === 7 ? `${c}${alpha}` : c);
    const inactiveColor = fade(t.dim, "80");
    const tab = (id, label, badgeEl, isLast = false, flexGrow = 1) => {
      const on = active === id;
      return h_flex()
        .id(`st-tab-${id}`)
        .flex_1()
        .when(flexGrow !== 1, (el) => el.flex_grow(flexGrow))
        .min_w(0)
        .h_full()
        .px(9)
        .gap(5)
        .items_center()
        .justify_center()
        .cursor_pointer()
        .bg(on ? t.selected : t.chrome)
        .hover((s) => s.bg(on ? t.selected : t.hover).text_color(t.foreground))
        .on_click(() => run("layout.select", { stack: STACK_ID, child: id }))
        .child(div().text_size(12).when(on, (el) => el.font_medium()).text_color(on ? t.foreground : inactiveColor).truncate().child(label))
        .when(Boolean(badgeEl), (el) => el.child(badgeEl));
    };

    const inboxBadge =
      urgentCount > 0 || workingCount > 0 || doneCount > 0
        ? h_flex()
            .gap(3)
            .flex_none()
            .items_center()
            .when(urgentCount > 0, (el) =>
              el.child(
                div()
                  .h(15)
                  .px(4)
                  .flex()
                  .items_center()
                  .justify_center()
                  .bg(t.blocked + "28")
                  .text_size(10)
                  .font_bold()
                  .text_color(t.blocked)
                  .child(String(urgentCount)),
              ),
            )
            .when(workingCount > 0, (el) =>
              el.child(
                div()
                  .text_size(10.5)
                  .font_semibold()
                  .text_color(t.working)
                  .child(String(workingCount)),
              ),
            )
            .when(urgentCount === 0 && workingCount === 0 && doneCount > 0, (el) =>
              el.child(div().size(6).bg(t.done)),
            )
        : null;

    return h_flex()
      .id("sidebar-tabs-root")
      .size_full()
      .bg(t.chrome)
      .items_center()
      .child(tab("spaces", "Spaces", null, false, 1))
      .child(tab("inbox", "Inbox", inboxBadge, false, 1.15))
      .child(tab("t3-limits", "Usage", null, true, 1));
  }
}
