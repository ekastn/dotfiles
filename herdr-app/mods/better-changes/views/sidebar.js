// The sidebar: its tabs, options menu, file groups and commit views.
import { div } from "gpui-kit";
import { v_flex, h_flex, v_virtual_list, Scrollbar } from "gpui-base";
import { theme, shared, setShared, run } from "herdr";
import { fileTree, timeAgo } from "../git/model.js";
import {
  TEXT,
  SIZE,
  SPIN_MS,
  codeFont,
  FileIcon,
  Chevron,
  Panel,
  PanelHeader,
  HeaderTab,
  IconButton,
  TextButton,
  GroupHeader,
  Row,
  DiffStat,
  StatusLetter,
  Message,
  Menu,
  MenuLabel,
  MenuDivider,
  MenuOption,
  TextBox,
  SplitButton,
  SplitTrigger,
} from "./ui.js";

const VIEWS = [
  { id: "flat", label: "Flat", icon: "flat" },
  { id: "tree", label: "Tree", icon: "tree" },
];
const LAYOUTS = [
  { id: "inline", label: "Inline", icon: "diff-inline" },
  { id: "split", label: "Side by side", icon: "diff-split" },
];

export const sidebarMethods = {
  // ── Preferences ───────────────────────────────────────────────────────────

  setTab(tab, cx) {
    this.tab = tab;
    localStorage.setItem("tab", tab);
    if (tab === "commit") this.loadCommits(cx);
    cx.notify();
  },

  setView(view, cx) {
    this.view = view;
    localStorage.setItem("view", view);
    cx.notify();
  },

  toggleGroup(scope, cx) {
    if (!this.collapsed.delete(scope)) this.collapsed.add(scope);
    localStorage.setItem("collapsed", JSON.stringify([...this.collapsed]));
    cx.notify();
  },

  setDiffLayout(style, cx) {
    this.diffLayout = style;
    localStorage.setItem("diff-layout", style);
    setShared("better-changes.diff-layout", style);
    cx.notify();
  },

  // ── Sidebar ───────────────────────────────────────────────────────────────

  render() {
    if (this.mode === "panel-key") return div();
    if (this.mode === "pane-header") return this.renderPaneHeader();
    if (this.mode === "diff") return this.renderDiff();
    this.activeCursor = !this.typing && this.cursor && this.handle.is_focused() ? this.cursor : null;
    return Panel({ id: "better-changes" })
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.sidebarKey(e, cx))
      .child(this.renderHeader())
      .child(
        this.tab === "commit"
          ? this.selectedCommit
            ? this.renderCommit()
            : this.renderHistory()
          : this.renderChanges(),
      );
  },

  sidebarKey(e, cx) {
    if (!this.handle.is_focused() || this.typing) return;
    if (e.modifiers?.alt || e.modifiers?.control || e.modifiers?.platform) return;
    const rows = this.navRows ?? [];
    const at = rows.findIndex((r) => r.key === this.cursor);
    const cur = at >= 0 ? rows[at] : null;
    const moveTo = (idx) => {
      const next = rows[Math.max(0, Math.min(rows.length - 1, idx))];
      if (!next) return;
      this.cursor = next.key;
      const scroll = this.tab === "changes" ? this.changesScroll : this.listScroll;
      scroll.scroll_to_item(next.index);
    };
    switch (e.keystroke) {
      case "down":
      case "j":
        moveTo(at === -1 ? 0 : at + 1);
        break;
      case "up":
      case "k":
        moveTo(at === -1 ? rows.length - 1 : at - 1);
        break;
      case "home":
      case "g":
        moveTo(0);
        break;
      case "end":
      case "shift-g":
        moveTo(rows.length - 1);
        break;
      case "[":
        this.setTab("changes", cx);
        return;
      case "]":
        this.setTab("commit", cx);
        return;
      case "enter":
        if (!cur) moveTo(0);
        else if (cur.kind === "group") this.toggleGroup(cur.scope, cx);
        else if (cur.kind === "folder") this.toggleFolderKey(cur.folderKey, cx);
        else if (cur.kind === "file") this.pick(cur.file, cur.scope, cx);
        else if (cur.kind === "commit") this.openCommit(cur.commit, cx);
        return;
      case "space":
      case "s":
        if (cur?.kind === "file" && (cur.scope === "unstaged" || cur.scope === "staged")) {
          this.indexAction(cur.scope === "unstaged" ? "stage" : "unstage", cur.file.path, cx);
          return;
        }
        return;
      case "left":
      case "h":
        if (cur?.kind === "group" && !this.collapsed.has(cur.scope)) this.toggleGroup(cur.scope, cx);
        else if (cur?.kind === "folder" && !this.closed.has(cur.folderKey)) this.toggleFolderKey(cur.folderKey, cx);
        return;
      case "right":
      case "l":
        if (cur?.kind === "group" && this.collapsed.has(cur.scope)) this.toggleGroup(cur.scope, cx);
        else if (cur?.kind === "folder" && this.closed.has(cur.folderKey)) this.toggleFolderKey(cur.folderKey, cx);
        return;
      case "escape":
      case "backspace":
        if (this.tab === "commit" && this.selectedCommit) {
          this.selectedCommit = null;
          this.commitToken++;
          break;
        }
        if (e.keystroke === "escape") {
          cx.stop_propagation();
          run("pane.go", { direction: "left" });
          return;
        }
        return;
      default:
        return;
    }
    cx.stop_propagation();
    cx.notify();
  },

  toggleFolderKey(key, cx) {
    if (!this.closed.delete(key)) this.closed.add(key);
    cx.notify();
  },

  renderHeader() {
    const unpushed = this.committed?.unpushed.size;
    return PanelHeader()
      .child(
        h_flex()
          .flex_1()
          .min_w(0)
          .ml(-8) // Lines the pills up with the list rows below.
          .gap(4)
          .items_center()
          .role("tab_list")
          .child(
            HeaderTab({
              id: "tab-changes",
              label: "Changes",
              count: this.total || null,
              active: this.tab === "changes",
              onClick: (cx) => this.setTab("changes", cx),
            }),
          )
          .child(
            HeaderTab({
              id: "tab-commit",
              label: "Commits",
              count: unpushed,
              active: this.tab === "commit",
              onClick: (cx) => this.setTab("commit", cx),
            }),
          ),
      )
      .child(
        IconButton({
          id: "refresh",
          icon: "refresh",
          label: "Refresh",
          spinning: this.refreshSpinning,
          onClick: (cx) => this.refreshAll(cx),
        }),
      )
      .child(this.renderMore());
  },

  refreshAll(cx) {
    this.refresh(cx);
    if (this.tab === "commit") this.loadCommits(cx);
    if (this.refreshSpinning) return;
    this.refreshSpinning = true;
    cx.notify();
    cx.timer.after(SPIN_MS, (cx) => this.stopSpinningWhenRead(cx));
  },

  // Git usually answers at once, so the icon always makes a full turn to be seen.
  stopSpinningWhenRead(cx) {
    if (this.loading || this.commitsLoading) {
      cx.timer.after(SPIN_MS, (cx) => this.stopSpinningWhenRead(cx));
      return;
    }
    this.refreshSpinning = false;
    cx.notify();
  },

  renderMore() {
    const option = (group, choice, selected, set) =>
      MenuOption({
        id: `${group}-${choice.id}`,
        icon: choice.icon,
        label: choice.label,
        selected,
        onClick: (cx) => {
          this.menuOpen = false;
          set(choice.id, cx);
          cx.notify();
        },
      });
    return Menu({
      id: "more",
      open: this.menuOpen,
      focus: this.menuFocus,
      onOpenChange: (open, cx) => {
        this.menuOpen = open;
        cx.notify();
      },
      trigger: IconButton({ id: "more-trigger", icon: "more", label: "Options" }),
      children: [
        MenuLabel("Changes"),
        ...VIEWS.map((v) =>
          option("view", v, this.view === v.id, (id, cx) => this.setView(id, cx)),
        ),
        MenuDivider(),
        MenuLabel("Diff"),
        ...LAYOUTS.map((l) =>
          option("layout", l, this.diffLayout === l.id, (id, cx) => this.setDiffLayout(id, cx)),
        ),
      ],
    });
  },

  markCursor(el, key, t = theme()) {
    if (!key || this.activeCursor !== key) return el;
    return el.relative().bg(t.raised).child(div().absolute().right(0).top(4).bottom(4).w(2).bg(t.accent));
  },

  addNav(kind, key, extra = {}, index = this.childCount++) {
    this.navRows.push({ kind, key, index, ...extra });
    return key;
  },

  closedSet(scope) {
    return new Set(
      [...this.closed]
        .filter((key) => key.startsWith(`${scope}:`))
        .map((key) => key.slice(scope.length + 1)),
    );
  },

  // Flatten expanded Changes groups into virtual-list descriptors and keyboard targets.
  buildChangeItems(groups) {
    const items = [];
    let groupsDrawn = 0;
    for (const { scope, label, files, detail, count } of groups) {
      if (!files.length) continue;
      const collapsed = this.collapsed.has(scope);
      const divided = groupsDrawn++ > 0;
      const groupKey = this.addNav("group", `group:${scope}`, { scope }, items.length);
      items.push({
        kind: "group",
        key: groupKey,
        size: divided ? SIZE.group + 4 : SIZE.group,
        scope,
        label,
        count: count ?? files.length,
        detail,
        danger: scope === "conflict",
        collapsed,
        divided,
      });
      if (collapsed) continue;
      if (this.view === "flat") {
        for (const file of files) {
          const key = this.addNav("file", `file:${scope}:${file.path}`, { file, scope }, items.length);
          items.push({ kind: "file", key, size: SIZE.row, scope, file, depth: 0 });
        }
        continue;
      }
      const closed = this.closedSet(scope);
      for (const row of fileTree(files, closed)) {
        if (row.kind === "folder") {
          const folderKey = `${scope}:${row.path}`;
          const key = this.addNav("folder", `folder:${folderKey}`, { folderKey }, items.length);
          items.push({
            kind: "folder",
            key,
            size: SIZE.row,
            scope,
            row,
            closed: closed.has(row.path),
            folderKey,
          });
        } else {
          const key = this.addNav("file", `file:${scope}:${row.file.path}`, { file: row.file, scope }, items.length);
          items.push({ kind: "file", key, size: SIZE.row, scope, file: row.file, depth: row.depth });
        }
      }
    }
    const limit = this.settings.limits.files;
    if (this.total > limit) {
      items.push({
        kind: "notice",
        key: "notice:limit",
        size: SIZE.row,
        text: `Showing the first ${limit.toLocaleString()} changed files.`,
      });
    }
    return items;
  },

  renderChangeItem(item, open, t) {
    if (item.kind === "group") {
      return this.markCursor(
        GroupHeader({
          id: `group-${item.scope}`,
          label: item.label,
          count: item.count,
          detail: item.detail,
          danger: item.danger,
          collapsed: item.collapsed,
          divided: item.divided,
          clickable: true,
          t,
        }),
        item.key,
        t,
      );
    }
    if (item.kind === "folder") {
      return this.folderRow(item.row, item.scope, item.closed, item.key, { t });
    }
    if (item.kind === "file") {
      return this.fileRow(item.file, item.scope, item.depth, item.key, {
        selectedOpen: open,
        showActions: false,
        t,
      });
    }
    return div()
      .h(SIZE.row)
      .flex_none()
      .px(8)
      .flex()
      .items_center()
      .text_size(TEXT.small)
      .text_color(t.dim)
      .truncate()
      .child(item.text);
  },

  clickChangeItem(item, cx) {
    if (!item) return;
    if (item.kind === "group") this.toggleGroup(item.scope, cx);
    else if (item.kind === "folder") this.toggleFolderKey(item.folderKey, cx);
    else if (item.kind === "file") {
      this.cursor = item.key;
      this.pick(item.file, item.scope, cx);
    }
  },

  renderChangesActions(unstaged, staged, open) {
    const cur = this.cursor ? this.navRows.find((r) => r.key === this.cursor) : null;
    const focusedFile =
      cur?.kind === "file" && (cur.scope === "unstaged" || cur.scope === "staged")
        ? cur
        : open?.path && (open?.scope === "unstaged" || open?.scope === "staged")
          ? { file: { path: open.path }, scope: open.scope }
          : null;
    if (!unstaged.length && !staged.length && !focusedFile) return null;
    const t = theme();
    const bar = h_flex()
      .id("changes-actions")
      .flex_none()
      .px(8)
      .py(4)
      .gap(6)
      .items_center()
      .border_t(1)
      .border_color(t.border);
    if (focusedFile) {
      const action = focusedFile.scope === "unstaged" ? "stage" : "unstage";
      bar.child(
        TextButton({
          id: `${action}-selected`,
          icon: action === "stage" ? "plus" : "minus",
          label: action === "stage" ? "Stage" : "Unstage",
          onClick: (cx) => this.indexAction(action, focusedFile.file.path, cx),
        }),
      );
    }
    bar.child(div().flex_1());
    if (unstaged.length) {
      bar.child(
        TextButton({
          id: "stage-all",
          icon: "plus",
          label: "Stage all",
          onClick: (cx) => this.indexAction("stage", null, cx),
        }),
      );
    }
    if (staged.length) {
      bar.child(
        TextButton({
          id: "unstage-all",
          icon: "minus",
          label: "Unstage all",
          onClick: (cx) => this.indexAction("unstage", null, cx),
        }),
      );
    }
    return bar;
  },

  renderChanges() {
    this.navRows = [];
    this.childCount = 0;
    const empty = (message, error = false) =>
      v_flex()
        .id("changes")
        .flex_1()
        .min_h(0)
        .child(v_flex().id("changes-list").flex_1().min_h(0).p(6).child(Message(message, error)))
        .child(this.renderCommitBox());
    if (this.error) return empty(this.error, true);

    const conflicts = this.files.filter((f) => f.conflict);
    const unstaged = this.files.filter((f) => f.unstaged && !f.conflict);
    const staged = this.files.filter((f) => f.staged);
    const committed = this.committed?.total ? this.committed : null;
    if (!conflicts.length && !unstaged.length && !staged.length && !committed) {
      return empty(this.loading || !this.root ? "Loading changes…" : "No changes");
    }

    const items = this.buildChangeItems([
      { scope: "conflict", label: "Conflicts", files: conflicts },
      { scope: "staged", label: "Staged", files: staged },
      { scope: "unstaged", label: "Unstaged", files: unstaged },
      ...(committed
        ? [
            {
              scope: "committed",
              label: "Committed",
              files: committed.files,
              detail: `not on ${committed.name}`,
              count: committed.total,
            },
          ]
        : []),
    ]);
    const itemByKey = new Map(items.map((item) => [item.key, item]));
    const open = shared("better-changes.selection");
    const listId = "changes-list";
    const list = v_virtual_list(
      listId,
      items.length,
      items.map((item) => item.size),
      (i) => items[i].key,
      (range) => {
        const t = theme();
        return items.slice(range.start, range.end).map((item) => this.renderChangeItem(item, open, t));
      },
    )
      .track_scroll(this.changesScroll)
      // Virtual lists forbid per-row handlers; dispatch every click from the list.
      .on_item_click((key, cx) => this.clickChangeItem(itemByKey.get(key), cx))
      .size_full();

    const body = v_flex()
      .id("changes")
      .flex_1()
      .min_h(0)
      .child(
        div()
          .id("changes-list-wrap")
          .flex_1()
          .min_h(0)
          .relative()
          .p(6)
          .child(list)
          .child(Scrollbar.vertical(listId).viewport_from_layout().absolute().inset_0()),
      );
    const actions = this.renderChangesActions(unstaged, staged, open);
    if (actions) body.child(actions);
    return body.child(this.renderCommitBox());
  },

  renderCommitBox() {
    const t = theme();
    const hint = this.commitBoxHint();
    return v_flex()
      .id("commit-box")
      .flex_none()
      .p(10)
      .gap(8)
      .border_t(1)
      .border_color(t.border)
      .when(Boolean(this.note), (el) =>
        el.child(
          div()
            .text_size(TEXT.small)
            .text_color(t.ansi1)
            .whitespace_normal()
            .child(this.note ?? ""),
        ),
      )
      .child(
        TextBox({
          id: "commit-message",
          state: this.input,
          focused: this.typing,
          label: "Commit message",
        }),
      )
      .child(this.renderCommitButton())
      .when(Boolean(hint), (el) =>
        el.child(
          div()
            .text_size(TEXT.caption)
            .text_color(this.commitMode === "amend" ? t.working : t.dim)
            .whitespace_normal()
            .child(hint ?? ""),
        ),
      );
  },

  commitBoxHint() {
    if (this.amendLoading) return "Loading the latest commit…";
    if (this.conflicts) return "Resolve conflicts and stage the files before committing.";
    if (this.commitMode === "amend") {
      return "Amend rewrites the latest commit. Unstaged changes stay untouched.";
    }
    return null;
  },

  commitButtonLabel() {
    if (this.operation === "commit") return "Committing…";
    if (this.operation === "amend") return "Amending…";
    return this.commitMode === "amend" ? "Amend" : "Commit";
  },

  renderCommitButton() {
    const amend = this.commitMode === "amend";
    return SplitButton({
      id: "commit",
      icon: amend ? "amend" : "commit",
      label: this.commitButtonLabel(),
      enabled: this.canCommit(),
      primary: !amend,
      onClick: (cx) => this.commit(cx),
      menu: this.renderCommitMenu(),
    });
  },

  renderCommitMenu() {
    const amend = this.commitMode === "amend";
    const choose = (mode) => (cx) => this.setCommitMode(mode, cx);
    const options = [
      MenuOption({
        id: "mode-commit",
        icon: "commit",
        label: "Commit",
        selected: !amend,
        onClick: choose("commit"),
      }),
    ];
    if (this.hasHead) {
      options.push(
        MenuOption({
          id: "mode-amend",
          icon: "amend",
          label: "Amend",
          selected: amend,
          onClick: choose("amend"),
        }),
      );
    }
    return Menu({
      id: "commit-menu",
      open: this.commitMenuOpen,
      focus: this.commitMenuFocus,
      anchor: "bottom_right",
      onOpenChange: (open, cx) => {
        this.commitMenuOpen = open;
        cx.notify();
      },
      trigger: SplitTrigger({ id: "commit-options", label: "Commit options" }),
      children: options,
    });
  },

  // A group's files, flat or nested as chosen in the options menu (used by commit details).
  addRows(list, scope, files, track = true) {
    const t = theme();
    const open = shared("better-changes.selection");
    if (this.view === "flat") {
      for (const file of files) {
        const key = track ? this.addNav("file", `file:${scope}:${file.path}`, { file, scope }) : null;
        list.child(
          this.fileRow(file, scope, 0, key, {
            onClick: (cx) => this.pick(file, scope, cx),
            selectedOpen: open,
            t,
          }),
        );
      }
      return;
    }
    const closed = this.closedSet(scope);
    for (const row of fileTree(files, closed)) {
      if (row.kind === "folder") {
        const folderKey = `${scope}:${row.path}`;
        const key = track ? this.addNav("folder", `folder:${folderKey}`, { folderKey }) : null;
        list.child(
          this.folderRow(row, scope, closed.has(row.path), key, {
            onClick: (cx) => this.toggleFolderKey(folderKey, cx),
            t,
          }),
        );
      } else {
        const key = track ? this.addNav("file", `file:${scope}:${row.file.path}`, { file: row.file, scope }) : null;
        list.child(
          this.fileRow(row.file, scope, row.depth, key, {
            onClick: (cx) => this.pick(row.file, scope, cx),
            selectedOpen: open,
            t,
          }),
        );
      }
    }
  },

  folderRow(row, scope, closed, navKey = null, { onClick = null, t = theme() } = {}) {
    const key = `${scope}:${row.path}`;
    return this.markCursor(
      Row({
        id: `folder-${key}`,
        depth: row.depth,
        stem: !closed,
        clickable: true,
        onClick,
        t,
      })
        .child(Chevron(!closed, t))
        .when(Boolean(this.fileIcons), (el) =>
          el.child(FileIcon({ icons: this.fileIcons, path: `${this.root}/${row.path}`, dir: true, open: !closed, t })),
        )
        .child(div().flex_1().min_w(0).truncate().child(row.name)),
      navKey,
      t,
    );
  },

  fileRow(
    file,
    scope,
    depth,
    navKey = null,
    { onClick = null, showActions = true, selectedOpen = shared("better-changes.selection"), t = theme() } = {},
  ) {
    const parts = file.path.split("/");
    const name = parts.pop();
    const tree = this.view === "tree";
    const stats =
      scope === "staged" ? file.stagedStats : scope === "unstaged" ? file.unstagedStats : file;
    const status =
      scope === "staged"
        ? file.stagedStatus
        : scope === "unstaged"
          ? file.unstagedStatus
          : file.status;
    const row = Row({
      id: `file-${scope}-${file.path}`,
      depth,
      selected: selectedOpen?.path === file.path && selectedOpen?.scope === scope,
      clickable: true,
      onClick,
      t,
    }).child(FileIcon({ icons: this.fileIcons, path: `${this.root}/${file.path}`, color: t.muted, t }));
    if (tree) row.child(div().flex_1().min_w(0).truncate().child(name));
    else
      row.child(
        h_flex()
          .flex_1()
          .min_w(0)
          .gap(6)
          .items_center()
          .child(div().max_w(190).flex_none().truncate().child(name))
          .child(
            div()
              .flex_1()
              .min_w(0)
              .truncate()
              .text_size(TEXT.small)
              .text_color(t.dim)
              .child(parts.join("/")),
          ),
      );
    if (file.conflict)
      row.child(
        div().flex_none().text_size(TEXT.caption).text_color(t.ansi1).child(file.conflictKind),
      );
    else row.child(DiffStat(stats, t)).child(StatusLetter(status, t));
    if (showActions && scope === "unstaged")
      row.child(
        IconButton({
          id: `stage-${file.path}`,
          icon: "plus",
          label: "Stage",
          small: true,
          onClick: (cx) => this.indexAction("stage", file.path, cx),
        }),
      );
    if (showActions && scope === "staged")
      row.child(
        IconButton({
          id: `unstage-${file.path}`,
          icon: "minus",
          label: "Unstage",
          small: true,
          onClick: (cx) => this.indexAction("unstage", file.path, cx),
        }),
      );
    return this.markCursor(row, navKey, t);
  },

  renderHistory() {
    const list = v_flex().id("commit-list").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.listScroll).p(6);
    this.navRows = [];
    this.childCount = 0;
    if (this.commitsError) return list.child(Message(this.commitsError, true));
    if (!this.commits.length)
      return list.child(
        Message(this.commitsLoading || !this.root ? "Loading history…" : "No commits yet"),
      );
    this.groupsDrawn = 0;
    const remote = this.committed;
    const more = this.commitsDone ? "" : "+";
    const local = this.branch ?? "HEAD";
    if (!remote) {
      this.addCommits(list, {
        scope: "branch",
        label: local,
        count: `${this.commits.length}${more}`,
        commits: this.commits,
        withMore: true,
      });
      return list;
    }
    const notPulled = (n) => (n ? `${n} not pulled` : null);
    const detail = (...parts) => parts.filter(Boolean).join(" · ");
    const head = this.remoteHead;
    const pushed = this.commits.filter((c) => !remote.unpushed.has(c.hash));
    this.addCommits(list, {
      scope: "branch",
      label: local,
      count: remote.unpushed.size,
      commits: this.commits.filter((c) => remote.unpushed.has(c.hash)),
    });
    if (head && head.target !== remote.name) {
      // A feature branch: what the remote branch has, then the default branch under it.
      const onBranch = pushed.filter((c) => head.ahead.has(c.hash));
      const onDefault = pushed.filter((c) => !head.ahead.has(c.hash));
      this.addCommits(list, {
        scope: "remote",
        label: remote.name,
        count: onBranch.length,
        commits: onBranch,
        detail: notPulled(this.behind),
      });
      this.addCommits(list, {
        scope: "default",
        label: head.name,
        count: `${onDefault.length}${more}`,
        commits: onDefault,
        detail: detail(head.target, notPulled(head.behind)),
        withMore: true,
      });
      return list;
    }
    this.addCommits(list, {
      scope: "remote",
      label: remote.name,
      count: `${pushed.length}${more}`,
      commits: pushed,
      detail: detail(head?.name, notPulled(this.behind)),
      withMore: true,
    });
    return list;
  },

  addCommits(list, { scope, label, count, commits, detail, withMore = false }) {
    if (!commits.length) return;
    const t = theme();
    const collapsed = this.collapsed.has(scope);
    const groupKey = this.addNav("group", `group:${scope}`, { scope });
    list.child(
      this.markCursor(
        GroupHeader({
          id: `group-${scope}`,
          label,
          count,
          detail,
          collapsed,
          divided: this.groupsDrawn++ > 0,
          onClick: (cx) => this.toggleGroup(scope, cx),
        }),
        groupKey,
      ),
    );
    if (collapsed) return;
    for (const commit of commits) {
      const key = this.addNav("commit", `commit:${commit.hash}`, { commit });
      list.child(this.commitRow(commit, key));
    }
    if (withMore && !this.commitsDone) {
      this.childCount++;
      list.child(
        Row({ id: "commits-more", onClick: (cx) => this.loadCommits(cx, true) })
          .justify_center()
          .text_size(TEXT.small)
          .text_color(t.muted)
          .child(this.commitsLoading ? "Loading…" : "Load more"),
      );
    }
  },

  commitRow(commit, navKey = null) {
    const t = theme();
    return this.markCursor(
      h_flex()
        .id(`commit-${commit.hash}`)
        .flex_none()
        .px(8)
        .py(6)
        .gap(8)
        .items_center()
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => this.openCommit(commit, cx))
        .child(
          v_flex()
            .flex_1()
            .min_w(0)
            .gap(1)
            .child(div().truncate().child(commit.subject))
            .child(
              div()
                .truncate()
                .text_size(TEXT.caption)
                .text_color(t.dim)
                .child(`${commit.author} · ${timeAgo(commit.at)}`),
            ),
        )
        .child(
          div()
            .flex_none()
            .text_size(TEXT.caption)
            .text_color(t.dim)
            .font_family(codeFont())
            .child(commit.short),
        ),
      navKey,
    );
  },

  renderCommit() {
    return v_flex()
      .id("commit-detail")
      .flex_1()
      .min_h(0)
      .child(this.renderCommitTopRow())
      .child(
        v_flex()
          .id("commit-scroll")
          .flex_1()
          .min_h(0)
          .overflow_y_scrollbar()
          .child(this.renderCommitAbout())
          .child(this.renderCommitChanges()),
      );
  },

  // Only a commit the remote has can be opened there.
  commitUrl(commit) {
    if (!this.repo || this.committed?.unpushed.has(commit.hash)) return null;
    return `https://github.com/${this.repo}/commit/${commit.hash}`;
  },

  renderCommitTopRow() {
    const t = theme();
    const commit = this.selectedCommit;
    const url = this.commitUrl(commit);
    const row = PanelHeader()
      .px(8)
      .gap(4)
      .child(
        IconButton({
          id: "commit-back",
          icon: "chevron-left",
          label: "Back to commits",
          onClick: (cx) => {
            this.selectedCommit = null;
            this.commitToken++;
            cx.notify();
          },
        }),
      )
      .child(
        div()
          .flex_1()
          .min_w(0)
          .truncate()
          .text_size(TEXT.small)
          .text_color(t.dim)
          .font_family(codeFont())
          .child(commit.short),
      );
    if (url) {
      row.child(
        IconButton({
          id: "commit-open",
          icon: "external-link",
          label: "Open on GitHub",
          onClick: (cx) => cx.open_url(url),
        }),
      );
    }
    return row;
  },

  renderCommitAbout() {
    const t = theme();
    const commit = this.selectedCommit;
    const when = new Date(commit.at * 1000).toLocaleString();
    const about = v_flex()
      .id("commit-about")
      .flex_none()
      .px(14)
      .py(10)
      .gap(4)
      .border_b(1)
      .border_color(t.border)
      .child(div().font_medium().whitespace_normal().child(commit.subject))
      .child(
        div()
          .text_size(TEXT.caption)
          .text_color(t.dim)
          .whitespace_normal()
          .child(`${commit.author} · ${when}`),
      );
    if (commit.body) {
      about.child(
        div()
          .pt(6)
          .text_size(TEXT.small)
          .text_color(t.muted)
          .whitespace_normal()
          .child(commit.body),
      );
    }
    return about;
  },

  renderCommitChanges() {
    const changes = v_flex().id("commit-changes").flex_none().p(6);
    if (this.commitFilesError) return changes.child(Message(this.commitFilesError, true));
    if (this.commitFilesLoading) return changes.child(Message("Loading changes…"));
    if (this.commitFiles.length) {
      changes.child(
        GroupHeader({ id: "group-commit", label: "Changes", count: this.commitFiles.length }),
      );
    }
    this.addRows(changes, "commit", this.commitFiles, false);
    return changes;
  },
};
