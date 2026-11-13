{ pkgs, ... }:

{
  programs.partition-manager.enable = true;

  environment.systemPackages = with pkgs; [
    kdiskmark
    fio
    ntfs3g
  ];
}
