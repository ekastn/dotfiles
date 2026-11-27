// Copy mode: opened via Ctrl+B [ (mod.open:copy-mode). Reads the focused
// terminal (local or remote) via local `hc read`, opens it in local `nvim`
// inside a square overlay so it works on any machine without remote nvim,
// and closes cleanly when `nvim` exits.

import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { appHome, checking, closeOverlay, exec, focused, hc, notify, openOverlay, props, run, theme, writeTextFile } from "herdr";

export default class CopyMode extends View {
  init(_props, cx) {
    const p = props() ?? {};
    if (checking() || !p.overlay || p.viewer) return;
    const f = focused();
    const launcher = p.overlay;
    cx.spawn(async () => {
      if (!f?.terminal) {
        closeOverlay(launcher);
        notify({ title: "Copy mode", body: "No focused terminal.", level: "warning" });
        return;
      }
      const read = await hc(["read", f.terminal, "--lines", "5000"]).catch((e) => ({ code: 1, stderr: String(e), stdout: "" }));
      if (read.code !== 0) {
        closeOverlay(launcher);
        notify({ title: "Copy mode failed", body: read.stderr.trim() || `Could not read ${f.terminal}.`, level: "error" });
        return;
      }
      const homeDir = appHome();
      const bufPath = `${homeDir}/data/copy-mode/buf-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.txt`;
      const vimPath = `${homeDir}/mods/copy-mode/copy-mode.vim`;
      try {
        await writeTextFile(bufPath, read.stdout, null);
      } catch (e) {
        closeOverlay(launcher);
        notify({ title: "Copy mode failed", body: String(e), level: "error" });
        return;
      }
      const started = await hc([
        "run", "--bg", "--rm", "--no-parent", "--no-notify", "--json",
        "--", "sh", "-c", 'nvim -R -n -S "$1" "$2"; rm -f "$2"',
        "copy-mode", vimPath, bufPath,
      ]).catch((e) => ({ code: 1, stderr: String(e), stdout: "" }));
      if (started.code !== 0) {
        await exec("rm", ["-f", bufPath]).catch(() => null);
        closeOverlay(launcher);
        notify({ title: "Copy mode failed", body: started.stderr.trim() || "Could not start nvim.", level: "error" });
        return;
      }
      let address;
      try {
        address = JSON.parse(started.stdout).address;
      } catch {
        address = null;
      }
      if (!address) {
        await exec("rm", ["-f", bufPath]).catch(() => null);
        closeOverlay(launcher);
        notify({ title: "Copy mode failed", body: "Missing terminal address from hc run.", level: "error" });
        return;
      }
      closeOverlay(launcher);
      openOverlay({
        kind: "dialog",
        frame: "none",
        width: 0.9,
        height: 0.9,
        layout: {
          type: "column",
          border: { width: 1, color: "border" },
          background: "background",
          children: [
            {
              id: "copy-mode-bar",
              type: "block",
              size: { px: 28 },
              content: {
                mod: "copy-mode",
                props: { viewer: true, terminal: address, file: bufPath, source: f.terminal },
              },
            },
            {
              id: "copy-mode-term",
              type: "block",
              content: { terminal: address },
            },
          ],
        },
      });
    });
  }

  async close() {
    const p = props() ?? {};
    if (!p.viewer) return;
    if (p.terminal) run("terminal.kill", { terminal: p.terminal });
    if (p.file) await exec("rm", ["-f", p.file]).catch(() => null);
  }

  render() {
    const p = props() ?? {};
    if (!p.viewer) return div().size(0);
    const t = theme();
    return h_flex()
      .size_full()
      .px(12)
      .gap(10)
      .items_center()
      .bg(t.chrome)
      .border_b(1)
      .border_color(t.border)
      .text_size(12)
      .child(div().font_semibold().text_color(t.foreground).child("Copy mode"))
      .when(Boolean(p.source), (el) => el.child(div().text_color(t.dim).child(p.source)))
      .child(div().flex_1())
      .child(div().text_size(11).text_color(t.dim).child("v select · y yank · / search · q quit"))
      .child(
        div()
          .id("copy-mode-close")
          .size(20)
          .flex()
          .items_center()
          .justify_center()
          .text_color(t.muted)
          .cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click(() => closeOverlay(p.overlay))
          .child("×"),
      );
  }
}
