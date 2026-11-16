{ pkgs, nixpkgs-unstable, ilya-fedin, ... }:

let
  unstable = nixpkgs-unstable.legacyPackages.${pkgs.stdenv.hostPlatform.system};
in
{
  nixpkgs.overlays = [ ilya-fedin.overlays.qt6ct ];

  programs.hyprland = {
    enable = true;
    withUWSM = true;
    xwayland.enable = true;
    package = unstable.hyprland;
    portalPackage = unstable.xdg-desktop-portal-hyprland;
  };

  environment.systemPackages = [
    unstable.noctalia
    unstable.hyprpicker
    pkgs.grim
    pkgs.kdePackages.dolphin
    pkgs.kdePackages.dolphin-plugins
    pkgs.kdePackages.ark
    pkgs.kdePackages.kio
    pkgs.kdePackages.kio-extras
    pkgs.kdePackages.kio-fuse
    pkgs.kdePackages.kservice
    pkgs.kdePackages.kde-cli-tools
    pkgs.kdePackages.ffmpegthumbs
    pkgs.kdePackages.kdegraphics-thumbnailers
    pkgs.kdePackages.kimageformats
    pkgs.kdePackages.qtimageformats
    pkgs.kdePackages.kwallet
    pkgs.kdePackages.kwallet-pam
    pkgs.kdePackages.kwalletmanager
    pkgs.kdePackages.qtwayland
    pkgs.kdePackages.qtsvg
    pkgs.kdePackages.qt6ct
    pkgs.kdePackages.qqc2-desktop-style
    pkgs.kdePackages.breeze
    pkgs.kdePackages.breeze.qt5
    pkgs.kdePackages.breeze-icons
    pkgs.libsForQt5.qt5ct
    pkgs.papirus-icon-theme
    pkgs.adw-gtk3
    pkgs.nwg-look
    pkgs.glib
    pkgs.xdg-user-dirs
    pkgs.udiskie
  ];

  qt.enable = true;
  programs.dconf.enable = true;
  programs.gdk-pixbuf.modulePackages = [ pkgs.librsvg ];
  services.upower.enable = true;
  services.power-profiles-daemon.enable = true;
  services.udisks2.enable = true;
  services.gvfs.enable = true;
  services.libinput.enable = true;
  services.udev.packages = [
    pkgs.libmtp.out
    pkgs.media-player-info
  ];
  environment.etc."xdg/menus/applications.menu".source =
    "${pkgs.kdePackages.plasma-workspace}/etc/xdg/menus/plasma-applications.menu";
  environment.etc."xdg/uwsm/env-hyprland".text = ''
    export QT_QPA_PLATFORMTHEME=qt5ct
    export XCURSOR_THEME=breeze_cursors
    export XCURSOR_SIZE=24
    export HYPRCURSOR_THEME=breeze_cursors
    export HYPRCURSOR_SIZE=24
    export NOCTALIA_CONFIG_HOME=/etc
  '';
  xdg.icons.enable = true;
  xdg.icons.fallbackCursorThemes = [ "breeze_cursors" ];
  security.pam.services.login.kwallet.enable = true;

  systemd.user.services.hyprland-kwallet-pam = {
    description = "Initialize KWallet for the Hyprland session";
    wantedBy = [ "wayland-session@hyprland.desktop.target" ];
    after = [ "wayland-wm@hyprland.desktop.service" "wayland-session-waitenv.service" ];
    before = [ "graphical-session.target" ];
    partOf = [ "graphical-session.target" ];
    serviceConfig = {
      Type = "oneshot";
      ExecStart = "${pkgs.kdePackages.kwallet-pam}/libexec/pam_kwallet_init";
    };
  };

  systemd.user.services.udiskie = {
    description = "Automount removable media in Hyprland";
    wantedBy = [ "wayland-session@hyprland.desktop.target" ];
    after = [ "graphical-session.target" ];
    partOf = [ "graphical-session.target" ];
    serviceConfig = {
      ExecStart = "${pkgs.udiskie}/bin/udiskie --automount --notify --smart-tray";
      Restart = "on-failure";
      RestartSec = "3s";
    };
  };

  environment.etc."noctalia/config.toml".source = ./hyprland/noctalia.toml;
  environment.etc."noctalia/palettes/dune.json".source = ./hyprland/palette.json;

  xdg.portal.extraPortals = [ pkgs.xdg-desktop-portal-gtk pkgs.kdePackages.kwallet ];
  xdg.portal.config.hyprland = {
    default = [ "gtk" ];
    "org.freedesktop.impl.portal.ScreenCast" = [ "hyprland" ];
    "org.freedesktop.impl.portal.Screenshot" = [ "hyprland" ];
  };
}
