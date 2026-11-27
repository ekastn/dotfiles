// Usage limits for coding-agent subscriptions, as T3 Code reads and shows them: one row per provider that has at
// least one limit window, its tightest window as a thin bar, the percent used and when that window resets. Hover a
// row for every window with its exact reset time; click it to read again. In the sidebar (props.node: this block's
// layout id) a heading folds the rows to one line and the block fits them, hidden when no provider has a window;
// without props it's a top bar.
//
// What each provider reads, after T3's own probes:
//   Claude Code  `claude -p` asked `get_usage` over stream-json, as T3's SDK probe: the CLI uses its own login.
//   Codex        `codex app-server` asked `account/rateLimits/read`; else the newest rollout's `rate_limits`.
//   OpenCode     the OpenCode Go key (auth.json or opencode.db) sent only to opencode.ai's usage endpoint.
//   Antigravity  acp_token.json's refresh token sent only to Google: oauth2, then cloudcode-pa quota.
//   Grok Build   ~/.grok/auth.json's x.ai login key sent only to cli-chat-proxy.grok.com's billing endpoint.
//   Cursor       a file login (~/.cursor/auth.json) sent only to api2.cursor.sh. The default macOS login is in the
//                Keychain, which T3 reads only when asked; a mod row can't ask, so a Keychain login has no row.
// Pi and Muse Code have no row: T3 reads only Pi's token usage, and Muse's limits only from a live session's 429.
// Credentials stay in the reader that sends them: never stored, shown, logged or shared.
// Claude and Codex also keep saved accounts (accounts.js), each read with its own home; see the card.

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, Popover, InputState, Input } from "gpui-base";
import { checking, exec, machines, readTextFile, watchFolder, home, appHome, theme, props, run, shared, setShared, focused, openOverlay, notify, nextCommand, layout } from "herdr";
import { accountsDir, validAccount, activeAccount, accountArgv } from "./accounts.js";

function findNode(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}
const narrowSidebar = () => (findNode(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// T3's order and colors (usageProviders.ts). Codex's is T3's contrast foreground: the theme's here.
// Icons are Herdr's shipped ones: `tint` glyphs take the provider color, the rest are full-color pictures.
const PROVIDERS = [
  { key: "codex", label: "Codex", color: null, icon: "icons/codex.svg" },
  { key: "claude", label: "Claude Code", color: "#d97757", icon: "icons/claude.svg" },
  // T3's Grok is 72% of the contrast foreground: the theme's muted.
  { key: "grok", label: "Grok Build", color: "muted", icon: "icons/grok.svg", tint: true },
  { key: "cursor", label: "Cursor", color: "#8b8b8b", icon: "icons/cursor.svg", tint: true },
  { key: "opencode", label: "OpenCode", color: "#5b9bbd", icon: "icons/opencode.svg", tint: true },
  { key: "antigravity", label: "Antigravity", color: "#8c7bd1", icon: "icons/antigravity.svg" },
];
const MINUTE = 60000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
// Read every 5 minutes; a failing provider waits twice as long each time, up to an hour.
const POLL = 5 * MINUTE, MAX_WAIT = HOUR;
// A click reads again unless the last read is this fresh.
const CLICK_GAP = 30000;
// Sidebar heights: heading, provider group header, window row, gap between groups, bottom pad.
const HEAD = 36, ROW = 26, GRP = 22, WIN = 20, GRP_GAP = 4, FOOT = 6, MAX_PX = 168;
const WARN = 75, NEAR = 90;
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// One window, T3's ServerProviderUsageWindow with times in ms: used 0-100, resetsAt null when unknown.
function win(id, label, used, resetsAt, mins) {
  const pct = Number.isFinite(used) ? Math.max(0, Math.min(100, used)) : 0;
  return { id, label, used: pct, resetsAt: Number.isFinite(resetsAt) ? resetsAt : null, mins: mins ?? null };
}
const isoMs = (s) => (typeof s === "string" ? Date.parse(s) : NaN);
const secMs = (n) => (typeof n === "number" && n > 0 ? n * 1000 : NaN);
const num = (n) => typeof n === "number" && Number.isFinite(n);

// Claude's get_usage reply (percent already 0-100), as claudeUsageResponseToLimits. null: no subscription windows.
function claudeWindows(r) {
  if (!r?.rate_limits_available || !r.rate_limits) return null;
  const rl = r.rate_limits, out = [];
  for (const [id, label, mins] of [["five_hour", "5h", 300], ["seven_day", "Weekly", 10080]]) {
    const w = rl[id];
    if (num(w?.utilization)) out.push(win(id, label, w.utilization, isoMs(w.resets_at), mins));
  }
  for (const e of Array.isArray(rl.model_scoped) ? rl.model_scoped : []) {
    if (typeof e?.display_name !== "string" || !num(e.utilization)) continue;
    const id = `seven_day_${e.display_name.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`;
    out.push(win(id, `Weekly · ${e.display_name}`, e.utilization, isoMs(e.resets_at), 10080));
  }
  const spend = claudeSpend(rl);
  if (spend !== null) out.push(win("monthly_spend", "Monthly spend", spend, NaN));
  return out;
}

// The monthly spend budget, else extra usage, as readSpendPercent: minor units only compare in one currency.
function claudeSpend(rl) {
  const ratio = (used, limit) => (num(used) && num(limit) && used >= 0 && limit > 0 ? (used / limit) * 100 : null);
  const s = rl.spend;
  if (s?.enabled === true && s.used?.currency?.trim() && s.used.currency.trim() === s.limit?.currency?.trim()
    && s.used.exponent === s.limit.exponent) {
    const p = ratio(s.used.amount_minor, s.limit.amount_minor);
    if (p !== null) return p;
  }
  const x = rl.extra_usage;
  if (x?.is_enabled !== true) return null;
  const p = ratio(x.used_credits, x.monthly_limit) ?? x.utilization;
  return num(p) && p >= 0 ? p : null;
}

// The stream-json reply: only the get_usage answer is read; the rest (account, commands) is dropped unread.
function claudeReply(stdout) {
  for (const line of stdout.split("\n")) {
    if (!line.includes('"request_id":"usage"')) continue;
    const d = JSON.parse(line).response;
    if (d?.subtype !== "success") throw new Error(String(d?.error ?? "Claude did not answer"));
    return claudeWindows(d.response);
  }
  throw new Error("Claude did not answer");
}

// A Codex snapshot (app-server camelCase), as codexRateLimitsToWindows: primary/secondary are positions,
// and without a window length paid plans mean 5h/weekly, Free and Go monthly.
function codexWindows(snap) {
  if (!snap || (snap.limitId && snap.limitId !== "codex")) return [];
  const monthly = snap.planType === "free" || snap.planType === "go", out = [];
  for (const [id, w, fallback] of [["primary", snap.primary, monthly ? 43200 : 300], ["secondary", snap.secondary, 10080]]) {
    if (!w || !num(w.usedPercent)) continue;
    const mins = num(w.windowDurationMins) ? w.windowDurationMins : fallback;
    const label = mins >= 43200 ? "Monthly" : mins >= 10080 ? "Weekly" : `${Math.round(mins / 60)}h`;
    out.push(win(id, label, w.usedPercent, secMs(w.resetsAt), mins));
  }
  const ind = snap.individualLimit;
  if (ind && num(ind.remainingPercent)) out.push(win("individual", "Monthly credit limit", 100 - ind.remainingPercent, secMs(ind.resetsAt)));
  return out;
}

// account/rateLimits/read's result: the main allowance by its id, else the snapshot.
function codexReply(result) {
  return codexWindows(result?.rateLimitsByLimitId?.codex ?? result?.rateLimits);
}

// A rollout's token_count event (snake_case, as written to ~/.codex/sessions), into the same snapshot.
function codexRollout(line) {
  const p = JSON.parse(line)?.payload, r = p?.type === "token_count" ? p.rate_limits : null;
  if (!r) return null;
  const w = (x) => x && { usedPercent: x.used_percent, windowDurationMins: x.window_minutes, resetsAt: x.resets_at };
  const ind = r.individual_limit;
  return codexWindows({ limitId: r.limit_id, planType: r.plan_type, primary: w(r.primary), secondary: w(r.secondary),
    individualLimit: ind && { remainingPercent: ind.remaining_percent, resetsAt: ind.resets_at } });
}

// OpenCode Go's /usage body, as readOpenCodeGoUsageLimits.
function opencodeWindows(body) {
  const u = body?.usage;
  if (!u) throw new Error("OpenCode Go returned no usage");
  return [["go_rolling", "5h", u.rolling, 300], ["go_weekly", "Weekly", u.weekly, 10080], ["go_monthly", "Monthly", u.monthly, null]]
    .filter(([, , w]) => num(w?.percent))
    .map(([id, label, w, mins]) => win(id, label, w.percent, isoMs(w.resetsAt), mins));
}

// Grok's billing body, as grokUsageResponseToLimits: one subscription window for its period.
function grokWindows(body) {
  const period = body?.config?.currentPeriod, type = period?.type?.replace(/^USAGE_PERIOD_TYPE_/, "");
  const label = type === "WEEKLY" ? "Weekly" : type === "MONTHLY" ? "Monthly" : "Subscription";
  let used = body?.config?.creditUsagePercent;
  // Grok leaves out a zero percent but keeps the whole period.
  // ponytail: Date.parse, not T3's strict ISO check; a malformed period just reads as no window.
  if (used === undefined && label !== "Subscription" && isoMs(period?.start) < isoMs(period?.end)) used = 0;
  return num(used) ? [win("subscription", label, used, isoMs(period?.end), type === "WEEKLY" ? 10080 : null)] : [];
}

// Cursor's GetCurrentPeriodUsage body, as cursorUsageResponseToLimits: the plan's pools for this billing cycle.
function cursorWindows(body) {
  const end = Number(body?.billingCycleEnd);
  return [["totalPercentUsed", "Overall"], ["autoPercentUsed", "Cursor Models"], ["apiPercentUsed", "Other Models"]]
    .filter(([id]) => num(body?.planUsage?.[id]))
    .map(([id, label]) => win(id, label, body.planUsage[id], end > 0 ? end : NaN));
}

// Antigravity quotas are what's left (0-1).
function quotaWindow(id, label, q, mins) {
  return num(q?.remainingFraction) ? win(id, label, (1 - Math.max(0, Math.min(1, q.remainingFraction))) * 100, isoMs(q.resetTime), mins) : null;
}

// retrieveUserQuotaSummary, as summaryWindows: buckets by family; an untouched bucket's reset is just "a full window
// from now", so it has none.
function antigravitySummary(summary, requestedAt) {
  const out = new Map();
  const groups = summary?.groups?.some((g) => g.buckets?.length) ? summary.groups : [{ buckets: summary?.buckets }];
  for (const g of groups) {
    for (const b of g.buckets ?? []) {
      if (b.disabled || typeof b.bucketId !== "string" || !b.bucketId) continue;
      const group = g.displayName?.trim();
      const family = b.bucketId.startsWith("gemini-argon-") ? group || "Gemini Argon"
        : b.bucketId.startsWith("gemini-") ? "Gemini" : b.bucketId.startsWith("3p-") ? "Claude & GPT (shared)" : group || b.bucketId;
      const mins = { "5h": 300, weekly: 10080 }[b.window] ?? null;
      const untouched = b.remainingFraction === 1 && b.description === undefined && mins !== null
        && Math.abs(isoMs(b.resetTime) - requestedAt - mins * MINUTE) <= MINUTE;
      const kind = b.window === "weekly" ? "Weekly" : b.window === "5h" ? "5h" : b.displayName?.trim() || "Quota";
      const w = quotaWindow(b.bucketId, `${family} · ${kind}`, { ...b, resetTime: untouched ? undefined : b.resetTime }, mins);
      if (w) out.set(w.id, w);
    }
  }
  return [...out.values()];
}

// fetchAvailableModels, for older accounts: per family, the most used; no window length is invented.
function antigravityModels(body) {
  const out = new Map();
  for (const [id, m] of Object.entries(body?.models ?? {})) {
    const p = m?.modelProvider ?? "";
    const family = p === "MODEL_PROVIDER_GOOGLE" || id.startsWith("gemini-") ? "Gemini"
      : p === "MODEL_PROVIDER_ANTHROPIC" || id.startsWith("claude-") ? "Claude"
      : p === "MODEL_PROVIDER_OPENAI" || id.startsWith("gpt-") ? "GPT" : null;
    if (!family) continue;
    for (const [suffix, q] of [["quota", m.quotaInfo], ["weekly", m.weeklyQuotaInfo]]) {
      const weekly = suffix === "weekly";
      const w = q && quotaWindow(`${family.toLowerCase()}-${suffix}`, `${family} · ${weekly ? "Weekly" : "Reported quota"}`, q, weekly ? 10080 : null);
      if (w && !(out.get(w.id)?.used >= w.used)) out.set(w.id, w);
    }
  }
  return [...out.values()];
}

// Both endpoints' windows, each id at its most used.
function mostUsed(lists) {
  const out = new Map();
  for (const w of lists.flat()) if (!(out.get(w.id)?.used >= w.used)) out.set(w.id, w);
  return [...out.values()];
}

// A window that has reset since it was read is empty again.
const usedNow = (w, now) => (w.resetsAt !== null && w.resetsAt <= now ? 0 : w.used);

// The window closest to its limit.
function tightest(windows, now) {
  let best = null;
  for (const w of windows ?? []) if (!best || usedNow(w, now) > usedNow(best, now)) best = w;
  return best;
}

// T3's formatDuration: 2d 4h, 4h 12m, 12m.
function duration(ms) {
  const left = Math.max(0, ms), d = Math.floor(left / DAY), h = Math.floor((left % DAY) / HOUR), m = Math.floor((left % HOUR) / MINUTE);
  return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${m}m`;
}
function resetsIn(w, now) {
  return !w || w.resetsAt === null ? "" : w.resetsAt <= now ? "now" : duration(w.resetsAt - now);
}
// The exact time: Thu Nov 5, 07:59.
function exactTime(ms) {
  const d = new Date(ms), pad = (n) => String(n).padStart(2, "0");
  return `${DAYS[d.getDay()]} ${MONTHS[d.getMonth()]} ${d.getDate()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function ago(ms, now) {
  const m = Math.floor((now - ms) / MINUTE);
  return m < 1 ? "just now" : `${duration(now - ms)} ago`;
}

// --- Readers. Each resolves to windows, null (present, nothing to read), or throws (keep the last good ones).

// Which providers this machine has: their CLI on PATH or their data folder.
const DETECT = [
  'for p in claude codex opencode grok; do command -v "$p" >/dev/null 2>&1 && echo "$p"; done',
  '{ [ -f "$HOME/.cursor/auth.json" ] || [ -f "${XDG_CONFIG_HOME:-$HOME/.config}/cursor/auth.json" ]; } && echo cursor',
  '[ -f "$HOME/.grok/auth.json" ] && echo grok',
  '[ -d "${CODEX_HOME:-$HOME/.codex}/sessions" ] && echo codex',
  '[ -d "${XDG_DATA_HOME:-$HOME/.local/share}/opencode" ] && echo opencode',
  '{ [ -d "$HOME/.gemini/antigravity" ] || [ -f "$HOME/.gemini/antigravity-acp/acp_token.json" ] || ls "$HOME"/.t3/userdata/providers/antigravity/*/antigravity-acp/acp_token.json >/dev/null 2>&1; } && echo antigravity',
  "true",
].join("\n");
async function detect() {
  const r = await exec("sh", ["-c", DETECT], { cwd: home() });
  return new Set(r.stdout.split("\n").map((s) => s.trim()).filter(Boolean));
}

// T3's capabilities probe: no prompt reaches the model, hooks and MCP servers stay off, nothing is saved.
// `exec` makes the shell become claude, so a timeout that stops it stops claude too.
const CLAUDE = [
  "export ENABLE_CLAUDEAI_MCP_SERVERS=false CLAUDE_CODE_AUTO_CONNECT_IDE=0 CLAUDE_CODE_IDE_SKIP_AUTO_INSTALL=1",
  "exec claude -p --input-format stream-json --output-format stream-json --verbose --no-session-persistence " +
    `--settings '{"disableAllHooks":true}' --strict-mcp-config --mcp-config '{"mcpServers":{}}' <<'EOF'`,
  '{"type":"control_request","request_id":"init","request":{"subtype":"initialize"}}',
  '{"type":"control_request","request_id":"usage","request":{"subtype":"get_usage","skip_behaviors":true}}',
  "EOF",
].join("\n");
// An account's home comes in as $1, never in the script's text.
async function readClaude(dir) {
  const r = await exec("sh", ["-c", `if [ -n "$1" ]; then export CLAUDE_CONFIG_DIR="$1"; fi\n${CLAUDE}`, "sh", dir ?? ""], { cwd: home() });
  return claudeReply(r.stdout);
}

// codex app-server answers only while its input is open: it reads a fifo the shell holds open until the answer
// is in (10 s at most). On any exit, or when stopped, the shell kills it and removes its files.
const CODEX = [
  "command -v codex >/dev/null 2>&1 || exit 127",
  'd=$(mktemp -d) || exit 1',
  'mkfifo "$d/in" || exit 1',
  'codex app-server <"$d/in" >"$d/out" 2>/dev/null &',
  "pid=$!",
  'stop() { kill "$pid" 2>/dev/null; rm -rf "$d"; }',
  "trap stop EXIT",
  "trap 'exit 1' TERM INT HUP",
  'exec 3>"$d/in"',
  "printf '%s\\n' " + [
    '{"id":1,"method":"initialize","params":{"clientInfo":{"name":"t3-limits","title":"t3-limits","version":"1.0.0"}}}',
    '{"method":"initialized"}',
    '{"id":2,"method":"account/rateLimits/read"}',
  ].map((s) => `'${s}'`).join(" ") + " >&3",
  `i=0; while [ $i -lt 100 ] && ! grep -q '"id":2' "$d/out"; do sleep 0.1; i=$((i+1)); done`,
  `grep '"id":2' "$d/out"`,
].join("\n");
// The newest rollout (their paths sort by start time) and its last rate_limits line.
const ROLLOUT = [
  `f=$(find "\${CODEX_HOME:-$HOME/.codex}/sessions" -name 'rollout-*.jsonl' -type f 2>/dev/null | sort | tail -1)`,
  `[ -n "$f" ] && grep '"rate_limits"' "$f" | tail -1`,
].join("\n");
// T3's auth overlay (CodexHomeLayout): an account's home links what the default home already has, but not its login,
// so config, sessions and skills stay shared. Nothing is made in the default home: a folder it lacks is made in the
// account's own. It only adds what's missing, so it runs before each use.
const CODEX_SHADOW = [
  'src="${CODEX_HOME:-$HOME/.codex}"; dst="$1"; mkdir -p "$dst" || exit 1',
  'for e in "$src"/* "$src"/.[!.]*; do',
  '  [ -e "$e" ] || [ -L "$e" ] || continue; n=${e##*/}',
  '  case "$n" in auth.json|auth.lock|models_cache.json|log|memories|tmp|.DS_Store) continue;; esac',
  '  [ -e "$dst/$n" ] || [ -L "$dst/$n" ] || ln -s "$e" "$dst/$n"',
  'done',
  'for n in sessions archived_sessions sqlite shell_snapshots worktrees skills plugins cache logs; do',
  '  [ -e "$dst/$n" ] || [ -L "$dst/$n" ] || mkdir "$dst/$n"',
  'done',
].join("\n");
// Rollouts are shared between accounts, so they stand in only while Codex has no saved accounts.
async function readCodex(dir, rollout = true) {
  if (dir) await exec("sh", ["-c", CODEX_SHADOW, "sh", dir], { cwd: home() });
  const live = await exec("sh", ["-c", `if [ -n "$1" ]; then export CODEX_HOME="$1"; fi\n${CODEX}`, "sh", dir ?? ""], { cwd: home() }).catch(() => null);
  const line = live?.stdout.split("\n").find((l) => l.includes('"id":2'));
  const reply = line ? JSON.parse(line) : null;
  if (reply?.result) return codexReply(reply.result);
  if (dir || !rollout) throw new Error(reply?.error?.message ?? "Codex did not report usage");
  const old = await exec("sh", ["-c", ROLLOUT], { cwd: home() });
  const windows = old.stdout.trim() ? codexRollout(old.stdout.trim()) : null;
  if (!windows) throw new Error(reply?.error?.message ?? "Codex did not report usage");
  return windows;
}

// OpenCode Go's keys, in T3's order: opencode.db's selected Console connections, then auth.json's Go key.
async function opencodeKeys() {
  const dir = `${home()}/.local/share/opencode`, keys = [];
  const db = await exec("sqlite3", ["-readonly", "-json", "-cmd", ".timeout 100", `${dir}/opencode.db`,
    "SELECT integration_id AS id, value FROM credential WHERE integration_id IN ('opencode','opencode-go') AND active IS NOT 0 ORDER BY integration_id, active DESC, time_created DESC, id DESC"])
    .catch(() => null);
  const rows = db?.code === 0 && db.stdout.trim() ? JSON.parse(db.stdout) : [];
  for (const id of ["opencode", "opencode-go"]) {
    const row = rows.find((r) => r.id === id);
    let v = null;
    try { v = JSON.parse(row?.value ?? "null"); } catch {}
    // A self-hosted or OAuth connection is not opencode.ai's: never send its key there.
    const server = v?.metadata?.server;
    const ours = typeof server !== "string" || server.replace(/\/+$/, "") === "https://opencode.ai/console";
    if (v?.type === "key" && typeof v.key === "string" && v.key.trim() && ours) keys.push(v.key.trim());
  }
  const text = await readTextFile(`${dir}/auth.json`).catch(() => null);
  let go = null;
  try { go = JSON.parse(text ?? "{}")["opencode-go"]; } catch {}
  if (go?.type === "api" && typeof go.key === "string" && go.key.trim()) keys.push(go.key.trim());
  return [...new Set(keys)];
}
async function readOpencode() {
  const keys = await opencodeKeys();
  for (const key of keys) {
    const r = await fetch("https://opencode.ai/zen/go/v1/usage", { headers: { Authorization: `Bearer ${key}` } });
    // A Zen key can exist without a Go subscription.
    if (r.status === 401 || r.status === 403) continue;
    if (!r.ok) throw new Error(`OpenCode Go answered ${r.status}`);
    return opencodeWindows(await r.json());
  }
  return null;
}

// Antigravity's ACP login (GEMINI_HOME's file storage): a fresh access token each read, held only for that read.
const QUOTA_HOSTS = ["https://daily-cloudcode-pa.googleapis.com", "https://cloudcode-pa.googleapis.com"];
async function readAntigravity() {
  let text = await readTextFile(`${home()}/.gemini/antigravity-acp/acp_token.json`).catch(() => null);
  if (!text) {
    const found = await exec("sh", ["-c", 'f=$(ls -t "$HOME"/.t3/userdata/providers/antigravity/*/antigravity-acp/acp_token.json 2>/dev/null | head -1); [ -n "$f" ] && cat "$f"'], { cwd: home() }).catch(() => null);
    text = found?.code === 0 && found.stdout.trim() ? found.stdout : null;
  }
  if (!text) return null;
  const tok = JSON.parse(text);
  if (![tok.client_id, tok.client_secret, tok.refresh_token].every((s) => typeof s === "string" && s)) return null;
  const form = { client_id: tok.client_id, client_secret: tok.client_secret, refresh_token: tok.refresh_token, grant_type: "refresh_token" };
  const t = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: Object.entries(form).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&"),
  });
  const access = t.ok ? (await t.json())?.access_token : null;
  if (typeof access !== "string" || !access) throw new Error("Google refused the Antigravity login");
  const ask = (op, parse) => Promise.all(QUOTA_HOSTS.map(async (host) => {
    const at = Date.now();
    const r = await fetch(`${host}/v1internal:${op}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${access}`, "Content-Type": "application/json", "User-Agent": "antigravity/hub/2.24.0 (aidev_client)" },
      body: JSON.stringify(tok.project_id ? { project: tok.project_id } : {}),
    }).catch(() => null);
    return r?.ok ? parse(await r.json(), at) : [];
  })).then(mostUsed);
  const windows = await ask("retrieveUserQuotaSummary", antigravitySummary);
  const found = windows.length ? windows : await ask("fetchAvailableModels", antigravityModels);
  if (!found.length) throw new Error("Antigravity returned no quota");
  return found;
}

// Grok's x.ai login, as readGrokCredential: a config that picks another account or endpoint, or an API-key login,
// is left to the CLI, and no account but x.ai's two is read from the file.
const GROK_ACCOUNTS = ["https://auth.x.ai::b1a00492-073a-47ea-816f-4c329264a828", "https://accounts.x.ai/sign-in"];
const GROK_CUSTOM = /^\s*(?:\[\[?\s*)?["']?(?:auth|grok_com_config|endpoints)["']?\s*[.\]=]/m;
async function readGrok() {
  const dir = `${home()}/.grok`;
  for (const f of ["config.toml", "managed_config.toml", "requirements.toml"].map((n) => `${dir}/${n}`)
    .concat(["/etc/grok/managed_config.toml", "/etc/grok/requirements.toml"])) {
    if (GROK_CUSTOM.test((await readTextFile(f).catch(() => null)) ?? "")) return null;
  }
  let creds = {};
  try { creds = JSON.parse((await readTextFile(`${dir}/auth.json`).catch(() => null)) ?? "{}") ?? {}; } catch {}
  const c = creds[GROK_ACCOUNTS[0]] ?? creds[GROK_ACCOUNTS[1]];
  const key = c?.auth_mode === "api_key" || typeof c?.key !== "string" ? "" : c.key.trim();
  if (!key) return null;
  const r = await fetch("https://cli-chat-proxy.grok.com/v1/billing?format=credits", { headers: { Authorization: `Bearer ${key}` } });
  if (!r.ok) throw new Error(`Grok answered ${r.status}`);
  return grokWindows(await r.json());
}

// Cursor's file login (the CLI with AGENT_CLI_CREDENTIAL_STORE=file, or Linux). Never the Keychain.
async function readCursor() {
  let token = "";
  for (const f of [`${home()}/.cursor/auth.json`, `${home()}/.config/cursor/auth.json`]) {
    try { token = JSON.parse((await readTextFile(f).catch(() => null)) ?? "{}")?.accessToken?.trim() ?? ""; } catch {}
    if (token) break;
  }
  if (!token) return null;
  const r = await fetch("https://api2.cursor.sh/aiserver.v1.DashboardService/GetCurrentPeriodUsage", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "connect-protocol-version": "1", "x-cursor-client-type": "cli" },
    body: "{}",
  });
  if (!r.ok) throw new Error(`Cursor answered ${r.status}`);
  return cursorWindows(await r.json());
}

const READERS = { claude: readClaude, codex: readCodex, grok: readGrok, cursor: readCursor, opencode: readOpencode, antigravity: readAntigravity };

// Read active T3 Code usage caches + non-secret account metadata (never token values) on local or remote machines.
const T3_CACHE_PY = `
import json, os, glob
t3 = os.path.expanduser("~/.t3")
insts = {}
sp = os.path.join(t3, "userdata", "settings.json")
if os.path.exists(sp):
    try:
        insts = json.load(open(sp)).get("providerInstances") or {}
    except Exception:
        insts = {}
active = {"codex", "claudeAgent", "antigravity", "opencode", "grok", "cursor"}
for k, v in insts.items():
    if isinstance(v, dict) and v.get("enabled") is False:
        active.discard(k)
    elif isinstance(v, dict):
        active.add(k)
ag_emails = []
for p in sorted(glob.glob(os.path.join(t3, "userdata/providers/antigravity/*/antigravity-acp/antigravity-oauth-token"))):
    try:
        e = json.load(open(p)).get("id_token_email")
        if isinstance(e, str) and e:
            ag_emails.append(e)
    except Exception:
        pass
out = []
for name in sorted(active):
    cp = os.path.join(t3, "caches", f"{name}.json")
    if not os.path.exists(cp):
        continue
    try:
        d = json.load(open(cp))
    except Exception:
        continue
    ul = d.get("usageLimits") or {}
    wins = ul.get("windows") or []
    auth = d.get("auth") if isinstance(d.get("auth"), dict) else {}
    drv = d.get("driver") or name.split("_")[0]
    prov = "claude" if drv == "claudeAgent" else drv
    email = auth.get("email") or (ag_emails[0] if prov == "antigravity" and ag_emails else None)
    out.append({
        "instanceId": d.get("instanceId") or name,
        "provider": prov,
        "displayName": d.get("displayName"),
        "checkedAt": ul.get("checkedAt"),
        "windows": wins,
        "fp": ul.get("credentialFingerprint") or None,
        "workspaceId": auth.get("workspaceId") or None,
        "email": email,
    })
print(json.dumps(out))
`.trim();

function t3CacheWindows(raw) {
  return (Array.isArray(raw) ? raw : [])
    .filter((w) => num(w?.usedPercent))
    .map((w) => win(w.id ?? w.label, w.label ?? w.id, w.usedPercent, isoMs(w.resetsAt), num(w.windowDurationMins) ? w.windowDurationMins : null));
}

function sortWindows(providerKey, wins) {
  if (providerKey !== "antigravity" || !Array.isArray(wins)) return wins ?? [];
  const rank = (w) => {
    const id = String(w.id ?? "").toLowerCase();
    const lbl = String(w.label ?? "").toLowerCase();
    const fam = id.startsWith("gemini") || lbl.startsWith("gemini") ? 0 : id.startsWith("3p") || lbl.includes("shared") ? 1 : 2;
    const span = num(w.mins) ? w.mins : lbl.includes("weekly") ? 10080 : 300;
    return fam * 100000 + span;
  };
  return [...wins].sort((a, b) => rank(a) - rank(b));
}

function cacheDedupKey(entry) {
  if (entry.provider === "antigravity") return entry.fp || entry.email?.toLowerCase() || null;
  if (entry.provider === "codex") return entry.workspaceId || entry.email?.toLowerCase() || null;
  return entry.email?.toLowerCase() || entry.fp || null;
}

async function readMachineT3Caches(machine) {
  const opts = machine ? { on: machine } : { cwd: home() };
  const r = await exec("python3", ["-c", T3_CACHE_PY], opts).catch(() => null);
  if (!r || r.code !== 0 || !r.stdout.trim()) return [];
  let rows = [];
  try { rows = JSON.parse(r.stdout); } catch { return []; }
  return rows.map((e) => ({
    machine: machine ?? null,
    instanceId: e.instanceId,
    provider: e.provider,
    displayName: e.displayName ?? null,
    checkedAt: isoMs(e.checkedAt) || null,
    windows: sortWindows(e.provider, t3CacheWindows(e.windows)),
    fp: e.fp ?? null,
    workspaceId: e.workspaceId ?? null,
    email: e.email ?? null,
  }));
}

// Each provider's own login, run in a new account's home (claude --help, codex --help), and the file it writes there.
const LOGIN = { claude: ["claude", "auth", "login"], codex: ["codex", "login"] };
const LOGIN_FILE = { claude: ".claude.json", codex: "auth.json" };
// While a login runs, its home is read at most this often: the read itself writes files there.
const LOGIN_GAP = 15000;
// A remove confirm is good for this long, and only for the command carrying its nonce.
const CONFIRM_TTL = 60000;
const STORE = "limits.accounts";
const keyOf = (provider, id) => (id ? `${provider}:${id}` : provider);
const copy = (x) => JSON.parse(JSON.stringify(x ?? {}));

// An id from the label, unique among the provider's: "Work" is work, then work-2.
function slug(label, taken) {
  const base = label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32) || "account";
  let id = base;
  for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`;
  return id;
}

// The store with an account added, made active, or removed (removing the active one falls back to Default).
function withAccount(store, provider, account) {
  const next = copy(store), s = (next[provider] ??= { active: null, accounts: [] });
  s.accounts.push(account);
  return next;
}
function withActive(store, provider, id) {
  const next = copy(store);
  (next[provider] ??= { active: null, accounts: [] }).active = id;
  return next;
}
function withoutAccount(store, provider, id) {
  const next = copy(store), s = next[provider];
  if (!s) return next;
  s.accounts = (s.accounts ?? []).filter((a) => a.id !== id);
  if (s.active === id) s.active = null;
  return next;
}

export default class Limits extends View {
  init(_props, cx) {
    // key ("claude", or "claude:<account id>") -> { windows (null or []: nothing), checkedAt, error, failures, nextAt }.
    // Only windows and times are cached.
    this.state = {};
    let cache = {};
    try { cache = JSON.parse(localStorage.getItem("cache") ?? "{}") ?? {}; } catch {}
    for (const [key, c] of Object.entries(cache)) {
      if (READERS[key.split(":")[0]]) this.state[key] = { windows: c.windows ?? null, checkedAt: c.checkedAt ?? null, error: null, failures: 0, nextAt: 0 };
    }
    this.t3Caches = [];
    try {
      const savedCaches = JSON.parse(localStorage.getItem("t3Caches") ?? "[]");
      if (Array.isArray(savedCaches)) this.t3Caches = savedCaches;
    } catch {}
    this.present = new Set(Object.keys(this.state).map((k) => k.split(":")[0]));
    this.collapsed = localStorage.getItem("collapsed") === "true";
    this.usageMode = localStorage.getItem("usageMode") === "used" ? "used" : "left";
    // The open card's provider, the one being given a new account, and the account a confirm will remove.
    this.openKey = null;
    this.adding = null;
    this.removing = null;
    this.label = InputState.new({ placeholder: "Account name, e.g. Work" });
    this.label.on("submit", (_e, cx) => this.addAccount(this.adding, cx));
    // Only t3-new-menu starts agents with the chosen account: without it there's no choice to offer.
    this.launcher = false;
    if (!checking()) {
      cx.spawn(async (cx) => {
        this.launcher = Boolean(await readTextFile(`${appHome()}/mods/t3-new-menu/accounts.js`).catch(() => null));
        cx.notify();
      });
    }
    this.fit();
    if (!checking()) {
      cx.timer.every(POLL, (cx) => this.refresh(cx));
      // The reset times count down by the minute.
      cx.timer.every(MINUTE, (cx) => cx.notify());
      // The confirm dialog runs t3-limits.remove-<nonce>.
      cx.spawn(async (cx) => {
        for (;;) {
          await this.command(await nextCommand());
          cx.notify();
        }
      });
      this.refresh(cx);
    }
  }

  // Only entries naming this mod's own folders: others in shared state are ignored.
  accounts(provider) {
    return LOGIN[provider] ? (shared(STORE)?.[provider]?.accounts ?? []).filter((a) => validAccount(provider, a)) : [];
  }

  // What to read: each present provider's default home, and Claude's and Codex's saved accounts.
  targets() {
    return [...this.present].filter((p) => READERS[p]).flatMap((p) => [
      { key: p, provider: p, dir: null },
      ...this.accounts(p).map((a) => ({ key: keyOf(p, a.id), provider: p, dir: a.home })),
    ]);
  }

  async read({ key, provider, dir }) {
    const s = (this.state[key] ??= { windows: null, checkedAt: null, error: null, failures: 0, nextAt: 0 });
    try {
      s.windows = await READERS[provider](dir, !this.accounts(provider).length);
      Object.assign(s, { checkedAt: Date.now(), error: null, failures: 0, nextAt: Date.now() + POLL });
    } catch (e) {
      s.failures++;
      s.error = String(e?.message ?? e).slice(0, 120);
      s.nextAt = Date.now() + Math.min(POLL * 2 ** s.failures, MAX_WAIT);
    }
  }

  save() {
    const cache = {};
    for (const { key } of this.targets()) if (this.state[key]?.checkedAt) cache[key] = { windows: this.state[key].windows, checkedAt: this.state[key].checkedAt };
    localStorage.setItem("cache", JSON.stringify(cache));
    localStorage.setItem("t3Caches", JSON.stringify(this.t3Caches ?? []));
  }

  // Reads every target that's due (or all of provider `only`, now). One round at a time.
  refresh(cx, only = null) {
    if (checking() || this.busy) return;
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        const now = Date.now();
        const doCaches = only === null || only === "__caches__";
        const tasks = [];
        if (only !== "__caches__") {
          this.present = await detect().catch(() => this.present);
          for (const t of this.targets()) {
            if (only ? t.provider === only || t.key === only : !(this.state[t.key]?.nextAt > now)) tasks.push(this.read(t));
          }
        }
        if (doCaches) {
          const peers = machines().filter((m) => m?.name && m.layout === "ready").map((m) => m.name);
          tasks.push(
            Promise.all([null, ...peers].map((m) => readMachineT3Caches(m)))
              .then((lists) => { this.t3Caches = lists.flat(); }),
          );
        }
        await Promise.all(tasks);
        this.save();
      } finally {
        this.busy = false;
      }
      this.fit();
      cx.notify();
    });
  }

  // The window a row shows: the active account's, else Default's, else any account's that has one.
  shown(p) {
    const active = activeAccount(shared(STORE), p.key);
    const order = [active, null, ...this.accounts(p.key)].map((a) => ({ key: keyOf(p.key, a?.id), label: a?.label ?? "Default" }));
    return order.find((o) => this.state[o.key]?.windows?.length) ?? null;
  }

  // A provider shows only with at least one window to show.
  rows() {
    return PROVIDERS.filter((p) => this.present.has(p.key) && this.shown(p));
  }

  // Ordered account groups across local probes, Herdr saved accounts, and active T3 caches (deduplicated by account).
  entries() {
    const byKey = new Map(PROVIDERS.map((p, idx) => [p.key, { ...p, order: idx }]));
    const localMeta = new Map();
    for (const c of this.t3Caches ?? []) {
      if (c.machine === null && (c.instanceId === c.provider || (c.provider === "claude" && c.instanceId === "claudeAgent"))) {
        localMeta.set(c.provider, c);
      }
    }
    const groups = [];
    const seen = new Map();

    // Local live probes + Herdr saved accounts.
    for (const p of PROVIDERS) {
      const saved = this.accounts(p.key);
      const list = [{ key: p.key, id: null, label: null }, ...saved.map((a) => ({ key: keyOf(p.key, a.id), id: a.id, label: a.label }))];
      for (const a of list) {
        const st = this.state[a.key];
        const meta = !a.id ? localMeta.get(p.key) : null;
        const wins = st?.windows?.length ? sortWindows(p.key, st.windows) : (meta?.windows?.length ? meta.windows : null);
        if (!wins?.length) continue;
        const dk = meta ? cacheDedupKey(meta) : null;
        const entry = {
          key: a.key,
          kind: "live",
          refreshKey: a.key,
          provider: byKey.get(p.key),
          email: meta?.email ?? null,
          displayName: a.label ?? null,
          windows: wins,
          checkedAt: st?.checkedAt ?? meta?.checkedAt ?? null,
          error: st?.error ?? null,
        };
        groups.push(entry);
        if (dk) seen.set(`${p.key}:${dk}`, entry);
      }
    }

    // Remote and extra T3 instances (e.g. second Antigravity account, codex_lerd when on a distinct workspace).
    for (const c of this.t3Caches ?? []) {
      const p = byKey.get(c.provider);
      if (!p || !c.windows?.length) continue;
      const dk = cacheDedupKey(c);
      const sk = dk ? `${c.provider}:${dk}` : null;
      if (sk && seen.has(sk)) {
        const existing = seen.get(sk);
        if (!existing.email && c.email) existing.email = c.email;
        continue;
      }
      const entry = {
        key: `t3:${c.machine ?? "local"}:${c.instanceId}`,
        kind: "cache",
        refreshKey: "__caches__",
        provider: p,
        email: c.email ?? null,
        displayName: c.displayName ?? null,
        windows: c.windows,
        checkedAt: c.checkedAt ?? null,
        error: null,
      };
      groups.push(entry);
      if (sk) seen.set(sk, entry);
    }

    // Disambiguate short account names (e.g. local-part vs full email if domains collide).
    const emailCounts = new Map();
    for (const g of groups) {
      if (!g.email) continue;
      const local = g.email.split("@")[0];
      const set = emailCounts.get(`${g.provider.key}:${local}`) ?? new Set();
      set.add(g.email.toLowerCase());
      emailCounts.set(`${g.provider.key}:${local}`, set);
    }
    for (const g of groups) {
      let emailTag = null;
      if (g.email) {
        const local = g.email.split("@")[0];
        const set = emailCounts.get(`${g.provider.key}:${local}`);
        emailTag = set && set.size > 1 ? g.email : local;
      }
      let instTag = null;
      if (g.displayName && g.displayName !== g.provider.label) {
        const prefix = `${g.provider.label} `;
        instTag = g.displayName.startsWith(prefix) ? g.displayName.slice(prefix.length).trim() : g.displayName;
      }
      g.account = [instTag, emailTag].filter(Boolean).join(" · ") || null;
      g.accountFull = [g.displayName !== g.provider.label ? g.displayName : null, g.email].filter(Boolean).join(" · ") || null;
    }

    return groups.sort((a, b) => a.provider.order - b.provider.order);
  }

  // The sidebar block shares space equally (weight: 1) when expanded, folds to 37px, and hides when empty.
  fit() {
    this.publishSummary();
    const node = props()?.node;
    if (!node || props()?.embedded) return;
    const list = this.entries();
    const n = list.length;
    const target = !n ? "hidden" : this.collapsed ? "collapsed" : "expanded";
    if (target === this.fitState) return;
    if (target === "hidden") run("layout.hide", { id: node });
    else {
      if (!this.fitState || this.fitState === "hidden") run("layout.show", { id: node });
      run("layout.resize", target === "collapsed" ? { id: node, px: HEAD + 1 } : { id: node, weight: 1 });
    }
    this.fitState = target;
  }

  publishSummary() {
    const now = Date.now();
    const groups = this.entries();
    const top = groups
      .map((g) => ({ p: g.provider, w: tightest(g.windows, now) }))
      .filter((x) => x.w)
      .reduce((a, b) => (!a || usedNow(b.w, now) > usedNow(a.w, now) ? b : a), null);
    if (!top) return;
    const used = Math.round(usedNow(top.w, now));
    const rem = Math.max(0, Math.min(100, 100 - used));
    const cur = shared("usage.summary");
    if (cur && cur.used === used && cur.rem === rem && cur.provider === top.p.key) return;
    setShared("usage.summary", { used, rem, provider: top.p.key, label: top.p.label });
  }

  // A press on the open row's trigger closes its card. The card's own outside-press close can land first in that
  // same press and the trigger then asks to open again: that reopen is ignored.
  toggle(provider, open, cx) {
    const now = Date.now();
    if (open) {
      if (this.shut?.key === provider && now - this.shut.at < 400) return;
      this.openKey = provider;
      this.adding = null;
      // Back at a card: a confirm left open or cancelled can't remove anything any more.
      this.removing = null;
      if (!(this.state[provider]?.checkedAt > now - CLICK_GAP)) this.refresh(cx, provider);
    } else if (this.openKey === provider) {
      this.openKey = null;
      this.shut = { key: provider, at: now };
    }
    cx.notify();
  }

  // Makes the account's home, then runs the provider's own login there in a new tab of this space. Its bars appear
  // once the login has written into that home. The mod never sees the credentials.
  addAccount(provider, cx) {
    const label = this.label.value().trim();
    if (!LOGIN[provider] || !label) return;
    const id = slug(label, this.accounts(provider).map((a) => a.id)), account = { id, label, home: `${accountsDir(provider)}/${id}` };
    this.adding = null;
    this.openKey = null;
    cx.spawn(async (cx) => {
      const made = await exec("sh", ["-c", provider === "codex" ? CODEX_SHADOW : 'mkdir -p "$1"', "sh", account.home]).catch(() => null);
      if (made?.code !== 0) {
        notify({ title: "Could not add the account", body: `Couldn't create ${account.home}.`, level: "error" });
        return;
      }
      setShared(STORE, withAccount(shared(STORE), provider, account));
      const space = focused()?.space;
      run("tab.new", { ...(space ? { space } : {}), name: `${label} login`, argv: accountArgv(provider, account, LOGIN[provider]) });
      cx.notify();
      // Read again when the login writes its file, at most every 15s and through refresh's one-round guard. Reading
      // writes files in the home too, so any other change is ignored.
      const key = keyOf(provider, id), login = `${account.home}/${LOGIN_FILE[provider]}`;
      let last = 0;
      while (!this.state[key]?.windows?.length && this.accounts(provider).some((a) => a.id === id)) {
        const changed = await watchFolder(account.home);
        if (!changed.some((f) => f === login || f === account.home) || Date.now() - last < LOGIN_GAP) continue;
        last = Date.now();
        this.refresh(cx, key);
      }
    });
  }

  askRemove(provider, account) {
    // ponytail: Math.random nonce; it only has to be unguessable by a key binding or another mod's run().
    const nonce = Array.from({ length: 16 }, () => "0123456789abcdef"[Math.floor(Math.random() * 16)]).join("");
    this.removing = { provider, id: account.id, nonce, at: Date.now() };
    this.openKey = null;
    openOverlay({
      mod: "confirm-square", kind: "dialog", frame: "none", width: 400, height: 180,
      props: {
        title: `Remove ${account.label}?`,
        detail: `Deletes its home folder, ${account.home}, and the login stored in it. The default login and running agents aren't touched.`,
        command: { name: `t3-limits.remove-${nonce}` },
      },
    });
  }

  // A remove runs only from the confirm it was asked with: its nonce, within a minute. Anything else disarms it.
  async command(c) {
    if (!String(c).startsWith("remove")) return;
    const m = /^remove-([0-9a-f]{16})$/.exec(c), r = this.removing;
    this.removing = null;
    if (m && r && r.nonce === m[1] && Date.now() - r.at < CONFIRM_TTL) await this.remove(r);
  }

  // Deletes only a folder this mod made under its accounts folder, never a CLI's own home.
  async remove(r) {
    const account = this.accounts(r.provider).find((a) => a.id === r.id);
    if (!account) return;
    await exec("rm", ["-rf", "--", account.home]).catch(() => null);
    setShared(STORE, withoutAccount(shared(STORE), r.provider, r.id));
    delete this.state[keyOf(r.provider, r.id)];
    this.save();
    this.fit();
  }

  render(cx) {
    const t = theme(), now = Date.now(), embedded = Boolean(props()?.embedded), sidebar = Boolean(props()?.node) || embedded;
    const tone = (used) => (used >= NEAR ? t.blocked : used >= WARN ? t.ansi3 : null);
    const colorOf = (p) => (p.color === null ? t.foreground : t[p.color] ?? p.color);
    const icon = (p, size) => (p.tint ? svg(p.icon).size(size).text_color(colorOf(p)) : image(p.icon).w(size).h(size)).flex_none();
    const remNow = (w) => Math.max(0, Math.min(100, 100 - usedNow(w, now)));
    const shortLabel = (s) =>
      String(s ?? "")
        .replace("Claude & GPT (shared)", "Shared")
        .replace("5-hour", "5h")
        .replace("Weekly", "Wk")
        .replace(/\s*·\s*/g, " ");
    const bar = (p, w, h, showUsed = false) => {
      const used = usedNow(w, now), rem = remNow(w);
      const pct = showUsed ? used : rem;
      return div().flex_1().min_w(0).h(h).bg(t.border).overflow_hidden()
        .child(div().h_full().bg(tone(used) ?? colorOf(p)).w(`${Math.round(pct)}%`).transition("width", { duration: 300, easing: "ease-out" }));
    };
    const link = (id, text, act) => div().id(id).h(20).px(6).flex().flex_none().items_center().text_size(11).text_color(t.muted)
      .hover((st) => st.bg(t.hover).text_color(t.foreground)).role("button")
      .on_click((_e, cx) => { cx.stop_propagation(); act(cx); cx.notify(); }).child(text);

    // Every window, with its exact reset.
    const windows = (p, key) => (this.state[key]?.windows ?? []).map((w) => v_flex().gap(3)
      .child(h_flex().gap(8)
        .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(w.label))
        .child(div().flex_none().text_color(tone(usedNow(w, now)) ?? t.foreground).child(`${Math.round(usedNow(w, now))}%`)))
      .child(h_flex().child(bar(p, w, 4)))
      .when(w.resetsAt !== null, (el) => el.child(div().text_size(11).text_color(t.dim)
        .child(w.resetsAt <= now ? `Reset ${exactTime(w.resetsAt)}` : `Resets in ${resetsIn(w, now)} · ${exactTime(w.resetsAt)}`))));

    // The card: each account (Claude and Codex) or the provider's windows, then when they were read.
    const card = (p) => {
      const multi = Boolean(LOGIN[p.key]), active = activeAccount(shared(STORE), p.key)?.id ?? null;
      const list = multi ? [{ id: null, label: "Default" }, ...this.accounts(p.key)] : [{ id: null, label: p.label }];
      const read = Math.max(0, ...list.map((a) => this.state[keyOf(p.key, a.id)]?.checkedAt ?? 0));
      const failed = list.some((a) => this.state[keyOf(p.key, a.id)]?.error);
      const status = (a) => {
        const s = this.state[keyOf(p.key, a.id)];
        return s?.windows?.length ? null : !s?.checkedAt ? (s?.error ? `Could not read: ${s.error}` : "Reading…")
          : a.id ? "Not signed in yet: finish the login in its tab." : "No limits to read.";
      };
      return v_flex().id(`limits-card-${p.key}`).w(300).p(12).gap(10).bg(t.popover).border_1().border_color(t.border).text_size(12)
        .on_click((_e, cx) => cx.stop_propagation())
        .child(h_flex().gap(8).items_center().child(icon(p, 14)).child(div().flex_1().font_medium().text_color(t.foreground).child(p.label)))
        .children(list.map((a) => {
          const key = keyOf(p.key, a.id);
          return v_flex().id(`limits-account-${key}`).gap(6)
            .when(multi && list.length > 1, (el) => el.child(h_flex().h(20).gap(6).items_center()
              .child(this.launcher && a.id === active ? svg("mods/workspace-chrome/check.svg").size(11).flex_none().text_color(t.accent) : div().w(11).flex_none())
              .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(a.label))))
            .children(windows(p, key))
            .when(Boolean(status(a)), (el) => el.child(div().text_size(11).text_color(t.dim).child(status(a))));
        }))
        .when(read > 0, (el) => el.child(div().text_size(11).text_color(t.dim)
          .child(`Read ${ago(read, now)}${failed ? " · a read failed, retrying" : ""}`)));
    };

    const row = (p) => {
      const sh = this.shown(p), w = tightest(this.state[sh.key].windows, now), id = `limits-${p.key}`;
      const named = this.launcher && this.accounts(p.key).length > 0;
      const trigger = h_flex().id(id).h(ROW).gap(sidebar ? 9 : 8).flex_none().items_center()
        .when(sidebar, (el) => el.px(8)).when(!sidebar, (el) => el.w(196).px(4))
        .when(this.openKey === p.key, (el) => el.bg(t.hover))
        .hover((st) => st.bg(t.hover)).role("button").cursor_pointer()
        .accessibility_label(`${p.label}${named ? ` (${sh.label})` : ""}: ${Math.round(usedNow(w, now))}% of ${w.label} used`)
        .child(icon(p, sidebar ? 14 : 12))
        .when(named, (el) => el.child(div().max_w(64).flex_none().truncate().text_size(11).text_color(t.dim).child(sh.label)))
        .child(bar(p, w, 3))
        .child(div().w(30).flex_none().text_right().text_size(11.5).text_color(tone(usedNow(w, now)) ?? t.muted).child(`${Math.round(usedNow(w, now))}%`))
        .child(div().w(42).flex_none().text_right().text_size(11).text_color(t.dim).child(resetsIn(w, now)));
      return Popover.new(`${id}-pop`).anchor("top_left").open(this.openKey === p.key)
        .on_open_change((open, cx) => this.toggle(p.key, open, cx))
        .trigger(trigger).content(card(p));
    };

    const shortAge = (ms) => {
      if (!ms) return "";
      const m = Math.floor((now - ms) / MINUTE);
      return m < 1 ? "now" : duration(now - ms);
    };
    const showUsed = this.usageMode === "used";
    const subbar = (newest) => h_flex()
      .id("limits-subbar")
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
            [["left", "Left"], ["used", "Used"]].map(([id, label]) => {
              const on = this.usageMode === id;
              return div()
                .id(`limits-mode-${id}`)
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
                  this.usageMode = id;
                  localStorage.setItem("usageMode", id);
                  cx.notify();
                })
                .child(label);
            }),
          ),
      )
      .child(div().flex_1())
      .when(newest > 0, (el) =>
        el.child(div().text_size(10).text_color(t.dim).child(ago(newest, now))),
      )
      .child(link("limits-refresh", "↻", (cx) => this.refresh(cx)));

    const groups = this.entries();
    if (!groups.length) {
      if (!embedded) return div().id("limits");
      return v_flex().id("limits").size_full().min_h(0).bg(t.chrome).text_size(12)
        .child(subbar(0))
        .child(div().px(10).py(12).text_size(11.5).text_color(t.dim).child(this.busy ? "Reading usage limits…" : "No usage limits detected."));
    }
    if (!sidebar) {
      const rows = this.rows();
      if (!rows.length) return div().id("limits");
      return h_flex().id("limits").size_full().px(8).gap(12).items_center().bg(t.chrome).text_size(11).children(rows.map(row));
    }

    if (narrowSidebar()) {
      const top = groups.map((g) => ({ p: g.provider, w: tightest(g.windows, now) }))
        .filter((x) => x.w)
        .reduce((a, b) => (!a || usedNow(b.w, now) > usedNow(a.w, now) ? b : a), null);
      if (!top) return div().id("limits");
      return v_flex().id("limits").size_full().bg(t.chrome).border_t(1).border_color(t.border).py(4).items_center()
        .child(div().id("limits-rail").size(28).flex().items_center().justify_center()
          .text_color(tone(usedNow(top.w, now)) ?? t.muted)
          .tooltip(`Usage: ${top.p.label} ${Math.round(remNow(top.w))}% left`)
          .child(svg("mods/t3-limits/usage.svg").size(14)));
    }

    const group = (g) => {
      const p = g.provider;
      const wins = g.windows ?? [];
      const who = g.accountFull ? `${p.label} (${g.accountFull})` : p.label;
      const tip = g.checkedAt
        ? `${who} · Read ${ago(g.checkedAt, now)}${g.error ? ` (${g.error})` : ""} · click to refresh`
        : `${who} · click to refresh`;
      return v_flex().id(`limits-grp-${g.key}`).flex_none()
        .child(
          h_flex().id(`limits-grp-head-${g.key}`).h(GRP).px(8).gap(9).items_center()
            .hover((s) => s.bg(t.hover)).cursor_pointer().tooltip(tip)
            .on_click((_e, cx) => {
              if (!(g.checkedAt > now - CLICK_GAP)) this.refresh(cx, g.refreshKey);
            })
            .child(icon(p, 14))
            .child(
              h_flex().flex_1().min_w(0).gap(6).items_baseline()
                .child(div().flex_none().text_size(12).font_medium().text_color(t.foreground).child(p.label))
                .when(Boolean(g.account), (el) => el.child(div().min_w(0).truncate().text_size(11).text_color(t.dim).child(g.account))),
            )
            .when(Boolean(g.error), (el) => el.child(div().text_size(10).text_color(t.ansi1).child("err"))),
        )
        .children(
          wins.map((w) => {
            const used = usedNow(w, now), rem = remNow(w);
            const resetTip = w.resetsAt !== null
              ? `${w.label}: ${Math.round(rem)}% left · ${w.resetsAt <= now ? `Reset ${exactTime(w.resetsAt)}` : `Resets in ${resetsIn(w, now)} · ${exactTime(w.resetsAt)}`}`
              : `${w.label}: ${Math.round(rem)}% left`;
            return h_flex().id(`limits-${g.key}-${w.id}`).h(WIN).pl(24).pr(8).gap(7).items_center().tooltip(resetTip)
              .child(div().w(78).flex_none().truncate().text_size(11).text_color(t.muted).child(shortLabel(w.label)))
              .child(bar(p, w, 3))
              .child(div().w(32).flex_none().text_right().text_size(11).text_color(tone(used) ?? t.muted).child(`${Math.round(rem)}%`))
              .child(div().w(40).flex_none().text_right().text_size(10.5).text_color(t.dim).child(resetsIn(w, now)));
          }),
        );
    };

    const cardGroup = (g) => {
      const p = g.provider;
      const wins = g.windows ?? [];
      const who = g.accountFull ? `${p.label} (${g.accountFull})` : p.label;
      const tip = g.checkedAt
        ? `${who} · Read ${ago(g.checkedAt, now)}${g.error ? ` (${g.error})` : ""} · click to refresh`
        : `${who} · click to refresh`;
      const ageText = shortAge(g.checkedAt);
      return v_flex()
        .id(`limits-grp-${g.key}`)
        .flex_none()
        .bg(t.raised)
        .border(1)
        .border_color(t.border)
        .px(8)
        .py(7)
        .gap(6)
        .child(
          h_flex()
            .id(`limits-grp-head-${g.key}`)
            .gap(6)
            .items_center()
            .cursor_pointer()
            .hover((s) => s.bg(t.selected))
            .tooltip(tip)
            .on_click((_e, cx) => {
              if (!(g.checkedAt > now - CLICK_GAP)) this.refresh(cx, g.refreshKey);
            })
            .child(icon(p, 13))
            .child(div().flex_none().text_size(11.5).font_semibold().text_color(t.foreground).child(p.label))
            .when(Boolean(g.account), (el) =>
              el.child(div().flex_1().min_w(0).truncate().text_size(10.5).text_color(t.dim).child(g.account)),
            )
            .when(!g.account, (el) => el.child(div().flex_1()))
            .when(Boolean(g.error), (el) => el.child(div().text_size(10).text_color(t.ansi1).child("err")))
            .when(!g.error && Boolean(ageText), (el) => el.child(div().flex_none().text_size(10).text_color(t.dim).child(ageText))),
        )
        .children(
          wins.map((w) => {
            const used = usedNow(w, now), rem = remNow(w);
            const shownPct = Math.round(showUsed ? used : rem);
            const reset = resetsIn(w, now);
            const resetTip = w.resetsAt !== null
              ? `${w.label}: ${Math.round(rem)}% left · ${w.resetsAt <= now ? `Reset ${exactTime(w.resetsAt)}` : `Resets in ${reset} · ${exactTime(w.resetsAt)}`}`
              : `${w.label}: ${Math.round(rem)}% left`;
            return v_flex()
              .id(`limits-${g.key}-${w.id}`)
              .gap(3)
              .tooltip(resetTip)
              .child(
                h_flex()
                  .gap(6)
                  .items_baseline()
                  .child(div().flex_1().min_w(0).truncate().text_size(10.5).text_color(t.muted).child(shortLabel(w.label)))
                  .when(Boolean(reset), (el) => el.child(div().flex_none().text_size(10).text_color(t.dim).child(reset)))
                  .child(div().flex_none().text_size(10.5).font_medium().text_color(tone(used) ?? t.foreground).child(`${shownPct}%`)),
              )
              .child(h_flex().child(bar(p, w, 3, showUsed)));
          }),
        );
    };

    if (embedded) {
      const newest = Math.max(0, ...groups.map((g) => g.checkedAt ?? 0));
      return v_flex().id("limits").size_full().min_h(0).bg(t.chrome).text_size(12.5)
        .child(subbar(newest))
        .child(v_flex().id("limits-body").flex_1().min_h(0).p(6).gap(6).overflow_y_scrollbar().mode("always").children(groups.map(cardGroup)));
    }

    return v_flex().id("limits").size_full().min_h(0).bg(t.chrome).border_t(1).border_color(t.border).text_size(13)
      .child(
        v_flex().px(6).py(4).flex_none().child(
          h_flex().id("limits-head").h(28).px(8).gap(9).items_center()
            .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).cursor_pointer()
            .role("button").accessibility_label(this.collapsed ? "Show usage limits" : "Fold usage limits")
            .on_click((_e, cx) => {
              this.collapsed = !this.collapsed;
              localStorage.setItem("collapsed", String(this.collapsed));
              this.fit();
              cx.notify();
            })
            .child(svg("mods/t3-limits/usage.svg").size(14).flex_none())
            .child(div().flex_1().min_w(0).truncate().child("Usage"))
            .child(svg(`mods/workspace-chrome/chevron-${this.collapsed ? "right" : "down"}.svg`).size(13).flex_none().text_color(t.dim)),
        ),
      )
      .when(!this.collapsed, (el) =>
        el.child(v_flex().id("limits-body").flex_1().min_h(0).px(8).pb(FOOT).gap(GRP_GAP).overflow_y_scrollbar().mode("always").children(groups.map(group))),
      );
  }
}
