{ pkgs, ... }:

{
  programs.firefox.enable = true;

  environment.systemPackages = with pkgs; [
    (chromium.override {
      commandLineArgs = [ "--ozone-platform-hint=auto" ];
    })
    (vivaldi.override {
      commandLineArgs = [ "--ozone-platform-hint=auto" ];
    })
  ];
}
