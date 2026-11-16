# Hyprland and Noctalia on dune

Research recorded 2026-11-14. This is an inventory and proposed integration, not a completed or tested Hyprland installation. Keep Plasma and ly as a fallback; use Ghostty. Ignore the old repository Hyprland configuration.

The new session configuration is `nix/modules/desktop/hyprland/dune.lua`; `upstream-0.57.2.lua` beside it is the unchanged default embedded in the pinned Hyprland source. The system module selects the new file via `HYPRLAND_CONFIG`, leaving the old home configuration untouched. Noctalia uses the adjacent TOML and palette through a dedicated configuration root, while retaining its normal writable state directory.

The initial shortcuts are Super+Q for Ghostty, Super+E for Dolphin, Super+Space for the launcher, Super+S for the control center, Super+C to close a window, Super+V to toggle floating, Super+M to log out, Super+arrow keys to focus, and Super+number or Super+Shift+number to switch or move windows between workspaces. Super+mouse drag moves or resizes a window; Print opens region capture.

## Current system

- The current session is KDE Plasma on Wayland. ly is configured from the unstable input. Dolphin is available.
- The detected GPU is Intel UHD 620 (Kaby Lake-R). `i915`, graphics and 32-bit graphics are enabled. Intel media and VA-API drivers and Mesa OpenCL are configured. `LIBVA_DRIVER_NAME=iHD` and `RUSTICL_ENABLE=iris` are set.
- Steam, Proton GE, Gamescope, GameMode and MangoHud are configured. Steam Remote Play and dedicated-server firewall ports are enabled.
- PipeWire, PulseAudio compatibility, JACK, ALSA and 32-bit ALSA are enabled. WirePlumber evaluates to enabled and is active in the current session. RTKit and a low-latency PipeWire configuration are enabled.
- NetworkManager and Bluetooth are enabled. UPower and power-profiles-daemon evaluate to enabled and are active. Tailscale, KDE Connect, printing and fonts are configured.
- Firefox, Chromium and Vivaldi are installed; Chromium and Vivaldi use automatic Ozone selection. OBS includes PipeWire audio capture, VA-API, Vulkan capture and wlrobs plugins. Flatpak Discord and `wl-clipboard` are configured.
- The KDE polkit agent and GTK, KDE and core portal services are active in Plasma. These observations do not establish which agents or backends start in Hyprland. The evaluated portal configuration is empty; evaluating the entire portal attribute set hits an obsolete removed option, so individual options must be evaluated instead.
- Ghostty and Noto fonts are installed. GTK settings specify dark mode, Noto Sans 11, Papirus icons and Breeze cursors at size 24. KDE uses Breeze Dark, Papirus and Noto Sans, with customized dark colors and a red selection accent (`235,49,49`). Papirus exists in the user's local icon directory. Preserve these settings and colors as the visual reference.

## Locked versions and components

The existing locked unstable input evaluates to Hyprland **0.57.2**, xdg-desktop-portal-hyprland **1.5.0**, and Noctalia **5.4.1**. Thus Noctalia v5 is already available from the existing input; a separate Noctalia flake is not needed to install it. Its upstream NixOS module is a separate option if its integration is desired.

| Component | Integration |
| --- | --- |
| Hyprland | Enable the NixOS module, select unstable Hyprland and the matching unstable Hyprland portal, enable XWayland and UWSM. The module provides a display-manager session. |
| Noctalia | Install unstable Noctalia 5.4.1 and start it in the Hyprland session. It provides bar, launcher, notifications, wallpaper, clipboard, screenshots, idle and lock features. |
| Polkit | Enable Noctalia's native polkit agent for the Hyprland session, with only one agent running there. The current KDE agent is Plasma-specific. |
| Portals | Use the Hyprland backend for screen capture and a general backend for file pickers and settings. Configure per-desktop selection so KDE retains its own backend. PipeWire and WirePlumber already exist. |
| Power | Reuse the active UPower, power-profiles-daemon, NetworkManager and Bluetooth services. |
| Toolkit appearance | Preserve the existing Breeze-based Qt settings, Papirus, Noto Sans and custom red-accent palette. Match Noctalia to these colors; avoid automatically applying Noctalia GTK/Qt templates that would overwrite the existing shared configuration. |
| Applications | Reuse Ghostty, Dolphin, browsers, OBS, Steam and `wl-clipboard`. XWayland supports X11 applications. |

Noctalia's documentation describes its built-in lock-before-suspend and idle support, so a separate hypridle is not necessary for those functions. A separate bar, launcher, notification daemon, wallpaper daemon and screenshot tool are not required for Noctalia's corresponding built-in features.

## Compatibility and verification

- Portal selection must be verified in both Plasma and Hyprland. Test screen sharing in Firefox or Chromium, OBS and Flatpak Discord. Hyprland documents limitations for capture from XWayland applications; application-specific behavior must be tested.
- Keep the existing Mesa and 32-bit graphics setup initially. Mixing unstable Hyprland and stable system Mesa can cause performance problems; compare Steam, Proton, Gamescope and MangoHud before changing drivers. Do not replace Mesa preemptively.
- Test Qt and GTK applications, file pickers, default applications, icons, fonts, cursors and dark appearance in both sessions. Noctalia templates can alter shared GTK and KDE settings; do not enable them without checking their effects on Plasma. Flatpak theme access can differ from native applications.
- KWallet is running in Plasma and the existing wallet is backed up under `~/backups`. The Hyprland module explicitly enables KWallet PAM in the `login` stack, which ly includes, and starts `pam_kwallet_init` before graphical autostart. It declares KWallet and its management tools independently of Plasma. Wallet unlock and Secret Service access in Hyprland remain unverified.
- Vivaldi reported its encrypted keystore unavailable in the first Hyprland session. Its XDG autostart is temporarily disabled in Hyprland only. Verify the existing wallet is unlocked and determine the browser's KWallet backend before launching Vivaldi or restoring its autostart. Do not reset the browser profile or select an unencrypted password store.
- Test ly session selection, logout, lock, idle, suspend/resume, lid close, brightness and volume keys, notifications, clipboard, screenshots, scaling and external displays on the actual hardware. No Hyprland session has been built or tested yet.

## Sources

- [Hyprland on NixOS](https://wiki.hypr.land/nix/installing-hyprland-on-nixos/)
- [Hyprland UWSM](https://wiki.hypr.land/useful-utilities/uwsm/)
- [Hyprland screen sharing](https://wiki.hypr.land/useful-utilities/screen-sharing/)
- [NixOS Hyprland wiki: Mesa and display managers](https://wiki.nixos.org/wiki/Hyprland)
- [Noctalia 5.4.1 NixOS](https://docs.noctalia.dev/noctalia/v5.4.1/getting-started/nixos/)
- [Noctalia Hyprland configuration](https://docs.noctalia.dev/noctalia/compositor-settings/hyprland/)
- [Noctalia 5.4.1 GTK and Qt theming](https://docs.noctalia.dev/noctalia/v5.4.1/templates/official/gtk-qt/)
- [Noctalia lock and idle settings](https://docs.noctalia.dev/noctalia/v5.4.0/configuration/shell/)
