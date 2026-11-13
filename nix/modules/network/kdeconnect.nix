{ ... }:

{
  programs.kdeconnect.enable = true;
  networking.firewall = {
    allowedUDPPorts = [ 1716 ];
    allowedTCPPorts = [ 1716 ];
    allowedTCPPortRanges = [ { from = 1714; to = 1764; } ];
    allowedUDPPortRanges = [ { from = 1714; to = 1764; } ];
  };
}
