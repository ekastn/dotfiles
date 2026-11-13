{ pkgs, ... }:

{
  environment.systemPackages = with pkgs; [
    wmctrl
    kdotool
    wl-clipboard
  ];
}
