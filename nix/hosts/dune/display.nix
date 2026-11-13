{ pkgs, ... }:

{
  # Large fonts for the HiDPI laptop panel.
  boot.loader.grub = {
    font = "${pkgs.hack-font}/share/fonts/truetype/Hack-Regular.ttf";
    fontSize = 28;
  };

  console = {
    earlySetup = true;
    font = "ter-v28n";
    packages = with pkgs; [ terminus_font ];
  };
}
