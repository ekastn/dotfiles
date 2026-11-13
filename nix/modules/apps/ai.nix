{ pkgs, antigravity-nix, nixpkgs-unstable, codex-desktop-linux, ... }:

let
  antigravity = antigravity-nix.packages.${pkgs.stdenv.hostPlatform.system};
  unstable = nixpkgs-unstable.legacyPackages.${pkgs.stdenv.hostPlatform.system};
in
{
  imports = [ codex-desktop-linux.nixosModules.default ];

  programs.codexDesktopLinux = {
    enable = true;
    remoteMobileControl.enable = true;
    computerUseUi.enable = true;
  };

  environment.systemPackages = [
    unstable.t3code
    pkgs.goose
    antigravity.google-antigravity-cli
    antigravity.default
  ];
}
