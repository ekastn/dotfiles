{ pkgs, ... }:

{
  programs.git = {
    enable = true;
    lfs.enable = true;
  };

  environment.systemPackages = with pkgs; [
    vscode
    zed-editor
    gh
    lazygit
    lazydocker
    kubectl
    k9s
    go-task
    tree-sitter
    graphviz
    plantuml

    gcc
    cmake
    gnumake
    pkg-config
    openssl
    clang
    clang-tools
    sqlc
    goose
    # devenv

    # Postgres client (psql, pg_dump) – server only runs with services.postgresql.enable
    postgresql

    uv
    # PHP 8.4 for Laravel local dev (markicabs-pos): pgsql/gd/intl on top of defaults
    (php84.withExtensions ({ enabled, all }: enabled ++ (with all; [ pdo_pgsql pgsql gd intl ])))
    php84Packages.composer
    nodejs
    pnpm
    bun
    go
    rustc
    cargo
    rustfmt
    jdk21
    maven
    gradle
    python3
  ];
}
