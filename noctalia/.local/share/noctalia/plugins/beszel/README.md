# Beszel for Noctalia

A bar widget and panel for a Beszel hub. The bar shows the up and down counts.
The panel lists every system with its live meters and opens a detail view with
disks, network, containers and services.

The source lives in the dotfiles repository and is enabled as a local Noctalia
plugin. No Nix module changes are involved.

## Behaviour

- **Manual monitoring.** Nothing is fetched until you press Start. Stop cancels
  the next cycle and keeps the last snapshot.
- **Requests follow the open view.** Each refresh reads the system list. The bar,
  summary and list need nothing else, so a closed or list-only panel costs one
  request per interval. Opening a system fetches only what its tab shows:
  Overview needs history and containers, Disks and Network need history,
  Containers needs containers, Services needs services. Each section is cached
  for one refresh interval.
- **Attention filters.** The panel summary shows systems that are down, disks at
  80% or more, failed services and pending updates. Click a count to filter the
  list.
- **Notifications** (optional). With **Notify on status change** on, a system that
  goes down or comes back up triggers a notification. The first snapshot after
  start is a baseline and sends nothing.
- **Timeout.** A refresh that gets no response within 60 seconds is marked as
  failed, so polling continues.

## Files

| Path | Purpose |
| --- | --- |
| `plugin.toml` | Manifest, settings and entry points |
| `service.luau` | Polling, snapshot and notifications |
| `widget.luau` | Bar widget |
| `panel.luau` | Panel shell: header, filters, notices, screen routing |
| `lib/view_list.luau` | System list |
| `lib/view_detail.luau` | Detail view and its tabs |
| `lib/ui_parts.luau` | Shared panel builders |
| `lib/client.luau` | Sign-in, token reuse, paged reads |
| `lib/normalize.luau` | Beszel records to plain tables |
| `lib/summary.luau` | Counts, filters and ordering |
| `lib/alerts.luau` | Status transitions for notifications |
| `lib/config.luau` | Settings and validation |
| `lib/commands.luau` | Widget and panel actions |
| `lib/store.luau` | Saved monitoring flag and last snapshot |
| `lib/fanout.luau` | Waits for parallel requests |
| `lib/format.luau` | Sizes, rates, percentages, durations |
| `lib/palette.luau` | Theme colour tokens |
| `translations/en.json` | All user-facing text |

Runtime state is kept outside the repository:

| Path | Purpose |
| --- | --- |
| `~/.local/share/noctalia/plugins/beszel` | Symlink to this directory |
| `~/.local/state/noctalia/plugins/data/heaven/beszel/monitoring.json` | Whether monitoring is running |
| `~/.local/state/noctalia/plugins/data/heaven/beszel/last.json` | Last successful snapshot |

## Install

On another machine:

```sh
stow -d ~/dotfiles -t ~ noctalia
```

Reload Noctalia or run `noctalia msg config-reload`, then enable **Beszel** under
Settings → Plugins. Add the **Beszel** widget under Settings → Bar, or add
`"beszel"` to a capsule group:

```toml
[[bar.default.capsule_group]]
id = "g2"
members = [ "mini-docker", "kuma-status", "beszel" ]

[widget.beszel]
type = "heaven/beszel:bar"
```

## Configuration

Open Settings → Plugins → Beszel.

| Setting | Value |
| --- | --- |
| Hub URL | `https://beszel.example` or `http://beszel.lan:8090` |
| Account email | Email of a read-only Beszel user |
| Password file | Path to a file holding that user's password |
| Refresh interval | Seconds between refreshes, minimum 10, default 60 |
| Skip TLS verification | Only for a self-signed hub you control |
| Notify on status change | Toast when a system goes down or recovers |
| Bar icon | Tabler icon name, default `cloud` |

The password stays out of `settings.toml`:

```sh
mkdir -p ~/.config/noctalia
printf '%s' 'your-password' > ~/.config/noctalia/beszel-password
chmod 600 ~/.config/noctalia/beszel-password
```

The plugin reads the file on each sign-in and keeps the session token in memory.
It signs in again after a `401`.

## Read-only account access

A read-only Beszel user sees **no systems** until each one is shared with it.

1. Sign in to the hub as an admin.
2. Open each system, then edit its `users` field and select the read-only user.
3. Save, then refresh the panel.

Alternatively, set `SHARE_ALL_SYSTEMS=true` on the hub. Read-only users then see
every system but cannot change them.

If the admin account also shows no systems, the agent is not connected. Check
that `beszel-agent` runs on each machine and points at this hub.

## Usage

- Left click the bar widget: open the panel.
- Right click the bar widget: start or stop monitoring.
- Panel: Start or Stop, Refresh now, Open the Beszel hub, Plugin settings.
- Click a system row: open its detail view. Use Back to return.
- Detail tabs: Overview, Disks, Network, Containers, Services.

## Data

Values come from the Beszel REST API (`/api/collections/...`). Field meanings
follow the Beszel 0.21.2 source. Some units are not documented in the source and
are shown as the hub reports them:

| Field | Shown as | Status |
| --- | --- | --- |
| `info.cpu`, `info.mp`, `info.dp` | CPU, RAM, disk percent | Confirmed by use |
| `stats.dios` | Disk utilisation, read and write latency (ms) | Confirmed by source comment |
| `stats.ni` | Per-interface upload and download rate | Rate per second assumed |
| `container_stats` memory (`m`) | MB | Assumed MB, not documented |
| `systemd_services` memory | Bytes | Assumed bytes, not documented |

## Security

- Use a read-only Beszel account, not an admin or superuser.
- Keep the password in a `0600` file.
- Prefer HTTPS. Plain `http://` sends the password unencrypted.
- Do not expose the hub publicly if it is only needed on a LAN or Tailscale
  network.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Plugin listed as `incompatible` | `plugin_api` in the manifest is above the shell's supported range |
| Start is disabled | Hub URL, email or password file is empty in settings |
| Sign-in failed | Account email or password, or the user is not verified |
| No systems listed | No systems are shared with the account, or the agent is not connected |
| A system stays down | Its agent is not connected to the hub |
| Hub did not respond in time | Hub URL, DNS, VPN or network; the next refresh retries |
| Settings changes not applied | Run `noctalia msg config-reload` |

Useful commands:

```sh
noctalia plugins lint ~/dotfiles/noctalia/.local/share/noctalia/plugins/beszel
noctalia msg plugins list | grep beszel
noctalia msg panel-open heaven/beszel:panel
noctalia msg config-reload
```

Logs: `~/.cache/noctalia/noctalia.log`.

## Compatibility

The manifest declares `plugin_api = 43`. The plugin uses `noctalia.tr` for text,
`ui.graph` for trend lines and `noctalia.notify` for status changes. Trend lines
are simple graphs, not axes-based charts, because the panel API has no chart
control.
