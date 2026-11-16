{ pkgs, ... }:

{
  programs.firefox.enable = true;

  environment.systemPackages = with pkgs; [
    (chromium.override {
      commandLineArgs = [ "--ozone-platform-hint=auto" "--password-store=kwallet6" ];
    })
    (vivaldi.override {
      commandLineArgs = [ "--ozone-platform-hint=auto" "--password-store=kwallet6" ];
    })
  ];
}
