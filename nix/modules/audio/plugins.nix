{ pkgs, ... }:

{
  environment.variables = {
    LADSPA_PATH = "$HOME/.ladspa:/run/current-system/sw/lib/ladspa";
    LV2_PATH = "$HOME/.lv2:/run/current-system/sw/lib/lv2";
    VST3_PATH = "$HOME/.vst3:/run/current-system/sw/lib/vst3";
    CLAP_PATH = "$HOME/.clap:/run/current-system/sw/lib/clap";
  };

  environment.systemPackages = with pkgs; [
    lsp-plugins
    distrho-ports
    vital
    surge-xt
    ladspaPlugins
    tap-plugins
    caps
    rnnoise-plugin.ladspa
    rubberband
  ];
}
