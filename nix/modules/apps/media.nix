{ pkgs, nixpkgs-unstable, ... }:

let
  unstable = nixpkgs-unstable.legacyPackages.${pkgs.stdenv.hostPlatform.system};

  kdenlive-wrapped = pkgs.symlinkJoin {
    name = "kdenlive";
    paths = [ unstable.kdePackages.kdenlive ];
    buildInputs = [ pkgs.makeWrapper ];
    postBuild = ''
      wrapProgram $out/bin/kdenlive \
        --prefix LADSPA_PATH : "${pkgs.lib.makeSearchPath "lib/ladspa" [
          pkgs.ladspaPlugins
          pkgs.tap-plugins
          pkgs.caps
          pkgs.rnnoise-plugin.ladspa
        ]}"
    '';
  };
in
{
  environment.systemPackages = with pkgs; [
    mpv
    vlc
    spotify
    gimp3
    inkscape
    unstable.audacity
    kdenlive-wrapped

    imagemagick
    ffmpeg-full
    mediainfo
    pandoc
  ];
}
