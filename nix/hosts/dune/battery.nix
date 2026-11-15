{ ... }:

{
  # T480 (20L5CTO1WW): override UPower's default CHARGE_LIMIT=75,80 in
  # 60-upower-battery.hwdb so UPower and Noctalia manage 70/80 thresholds.
  services.udev.extraHwdb = ''
    battery:*:*:dmi:*:svnLENOVO:pn20L5CTO1WW:*
     CHARGE_LIMIT=70,80
  '';
}
