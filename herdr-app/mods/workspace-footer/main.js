import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { layout, run, theme, updates } from "herdr";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

export default class WorkspaceFooter extends View {
  render() {
    const t = theme();
    const collapsed = narrow();
    const updateReady = Boolean(updates().app.ready);
    const dot = div().size(5).bg(t.accent);

    const settingsBtn = h_flex()
      .id("footer-settings")
      .relative()
      .size(24)
      .items_center()
      .justify_center()
      .text_color(t.muted)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .cursor_pointer()
      .tooltip(updateReady ? "Settings (update ready)" : "Settings")
      .on_click(() => run("app.settings"))
      .child(svg("mods/workspace-chrome/settings.svg").size(14))
      .when(updateReady, (el) => el.child(dot.absolute().top(3).right(3)));

    const machineBtn = h_flex()
      .id("footer-machine")
      .h(24)
      .px(collapsed ? 0 : 6)
      .when(collapsed, (el) => el.w(24).justify_center())
      .gap(4)
      .items_center()
      .text_color(t.muted)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .cursor_pointer()
      .tooltip("Add machine")
      .on_click(() => run("mod.open", { name: "machine-add-square" }))
      .child(svg("mods/workspace-chrome/plus.svg").size(11))
      .when(!collapsed, (el) => el.child(svg("mods/workspace-chrome/server.svg").size(14)));

    if (collapsed) {
      return v_flex()
        .size_full()
        .bg(t.chrome)
        .border_t(1)
        .border_color(t.border)
        .py(4)
        .gap(2)
        .items_center()
        .justify_center()
        .child(settingsBtn)
        .child(machineBtn);
    }

    return h_flex()
      .size_full()
      .bg(t.chrome)
      .border_t(1)
      .border_color(t.border)
      .pl(9)
      .pr(8)
      .items_center()
      .justify_between()
      .child(settingsBtn)
      .child(machineBtn);
  }
}
