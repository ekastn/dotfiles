{ pkgs, ... }:

{
  environment.systemPackages = with pkgs; [
    ghostty
    zathura
    ripdrag
  ];
}
