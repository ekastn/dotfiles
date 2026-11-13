{ pkgs, nixpkgs-unstable, ... }:

{
  disabledModules = [ "services/display-managers/ly.nix" ];
  imports = [ "${nixpkgs-unstable}/nixos/modules/services/display-managers/ly.nix" ];

  services.displayManager.ly.enable = true;
  services.displayManager.ly.package = nixpkgs-unstable.legacyPackages.${pkgs.stdenv.hostPlatform.system}.ly;
  services.displayManager.ly.settings = {
    clock = "%c";
    vi_mode = true;
    corner_top_left = "clock";
    corner_top_right = "numlock,capslock";
    corner_bottom_left = "shutdown,restart,britup,britdown,password battery binds";
    corner_bottom_right = "version";
  };
}
