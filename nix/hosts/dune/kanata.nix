{ lib, ... }:

{
  services.kanata = {
    enable = true;
    keyboards.dune = {
      configFile = ../../../keyboard/vim.kbd;
    };
  };

  systemd.services.kanata-dune.serviceConfig = {
    # Disable DynamicUser so Kanata runs as root and can access /dev/uinput despite Steam uaccess ACLs
    DynamicUser = lib.mkForce false;

    Restart = "on-failure";
    RestartSec = 2;
    StartLimitIntervalSec = 60;
    StartLimitBurst = 10;
  };
}

