-- Appearance, input, and behavior
hl.config({
	general = {
		gaps_in = 0,
		gaps_out = 0,
		border_size = 1,
		layout = "dwindle",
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
			-- scroll_factor = 0.3,
		},
	},

	cursor = {
		zoom_detached_camera = true,
		zoom_rigid = false,
		zoom_disable_aa = false, -- true for disable antialias while zooming
	},
	dwindle = { preserve_split = true },
	binds = {
		allow_workspace_cycles = true,
		movefocus_cycles_groupfirst = true,
		scroll_event_delay = 0,
	},
	group = {
		auto_group = true,
		group_on_movetoworkspace = true,
		col = {
			border_active = "rgba(b85e14cc)",
			border_inactive = "rgba(36544ca2)",
			border_locked_active = "rgba(99ffe4cc)",
			border_locked_inactive = "rgba(36544ca2)",
		},
		groupbar = {
			enabled = true,
			disable_when_only = true,
			render_titles = false,
			gradients = false,
			keep_upper_gap = false,
			height = 1,
			indicator_height = 4,
			indicator_gap = 0,
			gaps_in = 3,
			gaps_out = 2,
			col = {
				active = "rgba(ffc799ff)",
				inactive = "rgba(7a8f89cc)",
				locked_active = "rgba(ffc799ff)",
				locked_inactive = "rgba(7a8f89cc)",
			},
		},
	},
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
	hl.exec_cmd("noctalia --daemon")
end)

-- Touchpad gestures
hl.gesture({ fingers = 3, direction = "horizontal", action = "workspace" })
hl.gesture({
	fingers = 3,
	direction = "vertical",
	mods = "SUPER CTRL",
	action = {
		update = function(event)
			if event.delta then
				local zoom = hl.get_config("cursor.zoom_factor") or 1
				zoom = math.max(1, math.min(5, zoom + event.delta.y * 0.008))
				hl.config({ cursor = { zoom_factor = zoom } })
			end
		end,
	},
})

-- Window rules
hl.window_rule({
	name = "noctalia-floating",
	match = { class = "dev.noctalia.Noctalia" },
	float = true,
	size = { 1080, 920 },
})

hl.window_rule({
	name = "auto-group-tiled",
	match = { float = false },
	group = "set",
})
