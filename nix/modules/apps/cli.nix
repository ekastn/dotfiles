{ pkgs, ... }:

{
  environment.systemPackages = with pkgs; [
    curl
    wget
    tmux
    pciutils
    usbutils
    rsync
    stow
    tree
    psmisc
    lsof
    file
    bat
    fzf
    ripgrep
    fd
    jq
    zoxide
    yazi
    btop
    fastfetch
    atuin
    nmap
    google-drive-ocamlfuse

    vim
    neovim

    unzip
    zip
    p7zip
    zstd
    gzip
  ];
}
