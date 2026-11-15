-- Appearance, input, and behavior
hl.config({
	general = {
		gaps_in = 0,
		gaps_out = 0,
		border_size = 1,
		layout = 'monocle',
		col = {
			active_border = "rgba(ffc799a2)",
			inactive_border = "rgba(36544ca2)",
		},
	},

	decoration = { rounding = 0 },

	animations = { enabled = true },
	
	input = {
		kb_layout = "us",
		follow_mouse = 1,
		touchpad = {
			natural_scroll = true,
			scroll_factor = 0.3,
		},
	},

	cursor = { zoom_detached_camera = true, zoom_rigid = false },
	dwindle = { preserve_split = true },
	binds = { allow_workspace_cycles = true, scroll_event_delay = 0 },
	gestures = { workspace_swipe_create_new = false },
	misc = { disable_hyprland_logo = true },

	-- scrolling = {
	-- 	fullscreen_on_one_column = true,
	-- 	column_width = 1,
	-- },
})

hl.animation({ leaf = "global", enabled = false })
hl.animation({ leaf = "zoomFactor", enabled = true, speed = 2, bezier = "default" })

-- Startup
hl.on("hyprland.start", function()
	hl.exec_cmd("env NOCTALIA_CONFIG_HOME=/etc noctalia")
end)

-- Touchpad gestures
hl.gesture({ fingers = 3, direction = "horizontal", action = "workspace" })
hl.gesture({ fingers = 2, direction = "pinch", mods = "SUPER", action = "cursor_zoom", zoom_level = 1, mode = "live" })

-- Window rules
hl.window_rule({
	match = { class = "dev.noctalia.Noctalia" },
	float = true,
	size = { 1080, 920 },
})
