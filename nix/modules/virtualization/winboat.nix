{ pkgs, nixpkgs-unstable, ... }:

{
  environment.systemPackages = [
    nixpkgs-unstable.legacyPackages.${pkgs.stdenv.hostPlatform.system}.winboat
    pkgs.freerdp
  ];
}
