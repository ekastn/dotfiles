{
  description = "A very basic flake";

  inputs = {
    nixpkgs.url = "github:nixos/nixpkgs/nixos-26.05";
    nixpkgs-unstable.url = "github:NixOS/nixpkgs/nixos-unstable";
    antigravity-nix = {
      url = "github:jacopone/antigravity-nix";
      inputs.nixpkgs.follows = "nixpkgs-unstable";
    };
    codex-desktop-linux.url = "github:ilysenko/codex-desktop-linux";
    nix-flatpak.url = "github:gmodena/nix-flatpak";
    ilya-fedin = {
      url = "github:ilya-fedin/nur-repository";
      inputs.nixpkgs.follows = "nixpkgs";
    };
  };

  outputs = { self, nixpkgs, nixpkgs-unstable, antigravity-nix, codex-desktop-linux, nix-flatpak, ilya-fedin }: {
    nixosConfigurations.dune = nixpkgs.lib.nixosSystem {
      specialArgs = { inherit nixpkgs-unstable antigravity-nix codex-desktop-linux nix-flatpak ilya-fedin; };
      modules = [
        ./hosts/dune/default.nix
      ];
    };
  };
}
