{ pkgs, nixpkgs-unstable, ... }:

let
  unstable = nixpkgs-unstable.legacyPackages.${pkgs.stdenv.hostPlatform.system};
in
{
  programs.hyprland = {
    enable = true;
    withUWSM = true;
    xwayland.enable = true;
    package = unstable.hyprland;
    portalPackage = unstable.xdg-desktop-portal-hyprland;
  };

  environment.systemPackages = [
    unstable.noctalia
    pkgs.kdePackages.dolphin
    pkgs.kdePackages.kwallet
    pkgs.kdePackages.kwallet-pam
    pkgs.kdePackages.kwalletmanager
    pkgs.kdePackages.qtwayland
    pkgs.kdePackages.qtsvg
    pkgs.kdePackages.breeze
    pkgs.kdePackages.breeze-icons
    pkgs.papirus-icon-theme
  ];
  qt.enable = true;
  programs.dconf.enable = true;
  programs.gdk-pixbuf.modulePackages = [ pkgs.librsvg ];
  services.upower.enable = true;
  services.power-profiles-daemon.enable = true;
  services.udisks2.enable = true;
  services.libinput.enable = true;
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

  # Keep the existing browser autostart disabled in Hyprland until wallet access is tested.
  systemd.user.units."app-vivaldi\\x2dstable@autostart.service" = {
    overrideStrategy = "asDropin";
    text = ''
      [Unit]
      ConditionEnvironment=!HYPRLAND_INSTANCE_SIGNATURE
    '';
  };
  environment.sessionVariables.HYPRLAND_CONFIG = "/etc/hypr/dune.lua";
  environment.etc."hypr/dune.lua".source = ./hyprland/dune.lua;
  environment.etc."noctalia/config.toml".source = ./hyprland/noctalia.toml;
  environment.etc."noctalia/palettes/dune.json".source = ./hyprland/palette.json;

  xdg.portal.extraPortals = [ pkgs.xdg-desktop-portal-gtk pkgs.kdePackages.kwallet ];
  xdg.portal.config.hyprland = {
    default = [ "gtk" ];
    "org.freedesktop.impl.portal.ScreenCast" = [ "hyprland" ];
    "org.freedesktop.impl.portal.Screenshot" = [ "hyprland" ];
  };
}
