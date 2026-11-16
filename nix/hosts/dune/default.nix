{ ... }:

{
  imports = [
    ./hardware-configuration.nix
    ./boot.nix
    ./graphics.nix
    ./audio-quirk.nix
    ./battery.nix
    ./kanata.nix
    ./display.nix

    ../../modules/core/nix.nix
    ../../modules/core/systemd.nix
    ../../modules/core/shell.nix
    ../../modules/core/gpg.nix
    ../../modules/core/locate.nix
    ../../modules/core/nix-ld.nix

    ../../modules/boot/grub.nix
    ../../modules/bluetooth.nix

    ../../modules/desktop/plasma.nix
    ../../modules/desktop/hyprland.nix
    ../../modules/desktop/ly.nix
    ../../modules/desktop/fonts.nix
    ../../modules/desktop/printing.nix
    ../../modules/desktop/utils.nix

    ../../modules/audio/pipewire.nix
    ../../modules/audio/plugins.nix

    ../../modules/network/networkmanager.nix
    ../../modules/network/tailscale.nix
    ../../modules/network/kdeconnect.nix
    ../../modules/network/ssh.nix

    ../../modules/virtualization/docker.nix
    ../../modules/virtualization/libvirt.nix
    ../../modules/virtualization/winboat.nix

    ../../modules/gaming.nix

    ../../modules/apps/browsers.nix
    ../../modules/apps/cli.nix
    ../../modules/apps/dev.nix
    ../../modules/apps/desktop-apps.nix
    ../../modules/apps/disk.nix
    ../../modules/apps/media.nix
    ../../modules/apps/office.nix
    ../../modules/apps/ai.nix
    ../../modules/apps/obs.nix
    ../../modules/apps/flatpak.nix

    ../../users/test.nix
    ../../users/heaven.nix
  ];

  networking.hostName = "dune";
  time.timeZone = "Asia/Jakarta";
  i18n.defaultLocale = "en_US.UTF-8";

  system.stateVersion = "26.05";
}
