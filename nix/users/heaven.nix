{ pkgs, ... }:

{
  users.users."heaven" = {
    isNormalUser = true;
    description = "heaven";
    extraGroups = [ "networkmanager" "wheel" "gamemode" "docker" "libvirtd" "audio" "input" "scanner" "lp" ];
    shell = pkgs.zsh;
  };
}