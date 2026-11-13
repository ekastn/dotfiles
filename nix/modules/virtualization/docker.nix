{ pkgs, ... }:

{
  virtualisation.docker = {
    enable = true;
    autoPrune.enable = true;
    daemon.settings = {
      dns = [ "1.1.1.1" "8.8.8.8" ];
    };
  };

  environment.systemPackages = [ pkgs.docker-compose ];
}
