-- Keybindings
local mod = "SUPER"
local ipc = "noctalia msg "

-- Noctalia and application shortcuts
hl.bind(mod .. "+D", hl.dsp.exec_cmd(ipc .. "panel-toggle launcher"))
hl.bind(mod .. "+S", hl.dsp.exec_cmd(ipc .. "panel-toggle control-center"))
hl.bind(mod .. "+Comma", hl.dsp.exec_cmd(ipc .. "settings-toggle"))
hl.bind(mod .. "+V", hl.dsp.exec_cmd(ipc .. "panel-toggle clipboard"))
hl.bind(mod .. "+C", hl.dsp.exec_cmd("hyprpicker -a"))
hl.bind(mod .. "+O", hl.dsp.exec_cmd(ipc .. "panel-toggle omerfuyar/overview:center"))
hl.bind(mod .. "+Tab", hl.dsp.exec_cmd(ipc .. "window-switcher hold"))
hl.bind(mod .. "+SHIFT+Tab", hl.dsp.exec_cmd(ipc .. "window-switcher hold reverse"))
hl.bind(mod .. "+RETURN", hl.dsp.exec_cmd("ghostty"))

-- Window controls
hl.bind(mod .. "+Q", hl.dsp.window.close())
local function toggle_float_single()
	local win = hl.get_active_window()
	if not win then
		return
	end
	if win.group then
		win.group:remove(win)
	end
	hl.dispatch(hl.dsp.window.float({ action = "toggle", window = win }))
end

hl.bind(mod .. "+F", toggle_float_single)
hl.bind(mod .. "+SHIFT+F", hl.dsp.window.fullscreen({ action = "toggle", mode = "fullscreen" }))
local function toggle_or_merge_group()
	local win = hl.get_active_window()
	if not win or win.floating then
		return
	end
	if win.group and win.group.size > 1 then
		hl.dispatch(hl.dsp.group.toggle())
		return
	end
	local ws = win.workspace
	if not ws then
		return
	end
	local target = (ws:get_groups() or {})[1]
	if not target then
		hl.dispatch(hl.dsp.group.toggle())
		local updated = hl.get_active_window()
		target = updated and updated.group or (ws:get_groups() or {})[1]
	end
	if not target then
		return
	end
	for _, w in ipairs(ws:get_windows() or {}) do
		if not w.floating and w.mapped and not w.group then
			target:add(w)
		end
	end
end

local function pop_out_of_group()
	local win = hl.get_active_window()
	if win and win.group then
		win.group:remove(win)
	end
end

hl.bind(mod .. "+G", toggle_or_merge_group)
hl.bind(mod .. "+SHIFT+G", pop_out_of_group)
hl.bind(mod .. "+E", hl.dsp.exec_cmd("dolphin"))
hl.bind(mod .. "+mouse:272", hl.dsp.window.drag(), { mouse = true })
hl.bind(mod .. "+mouse:273", hl.dsp.window.resize(), { mouse = true })
hl.bind("Print", hl.dsp.exec_cmd(ipc .. "screenshot-region"))
hl.bind(mod .. "+SHIFT+S", hl.dsp.exec_cmd(ipc .. "screenshot-region"))

local function cycle_tab(forward)
	local win = hl.get_active_window()
	if win and win.group and win.group.size > 1 then
		hl.dispatch(forward and hl.dsp.group.next() or hl.dsp.group.prev())
	else
		hl.dispatch(forward and hl.dsp.window.cycle_next() or hl.dsp.window.cycle_next("prev"))
	end
end

hl.bind("ALT + TAB", function()
	cycle_tab(true)
end)
hl.bind("ALT + SHIFT + TAB", function()
	cycle_tab(false)
end)

-- Media keys
hl.bind("XF86AudioRaiseVolume", hl.dsp.exec_cmd(ipc .. "volume-up"), { locked = true, repeating = true })
hl.bind("XF86AudioLowerVolume", hl.dsp.exec_cmd(ipc .. "volume-down"), { locked = true, repeating = true })
hl.bind("XF86AudioMute", hl.dsp.exec_cmd(ipc .. "volume-mute"), { locked = true })
hl.bind("XF86MonBrightnessUp", hl.dsp.exec_cmd(ipc .. "brightness-up eDP-1"), { locked = true, repeating = true })
hl.bind("XF86MonBrightnessDown", hl.dsp.exec_cmd(ipc .. "brightness-down eDP-1"), { locked = true, repeating = true })
hl.bind("XF86AudioNext", hl.dsp.exec_cmd(ipc .. "media next"), { locked = true })
hl.bind("XF86AudioPause", hl.dsp.exec_cmd(ipc .. "media toggle"), { locked = true })
hl.bind("XF86AudioPlay", hl.dsp.exec_cmd(ipc .. "media toggle"), { locked = true })
hl.bind("XF86AudioPrev", hl.dsp.exec_cmd(ipc .. "media previous"), { locked = true })

-- Desktop zoom
local zoom_toggle = 1.2
local zoom_step = 0.2

local function adjust_zoom(offset)
	local zoom = hl.get_config("cursor.zoom_factor")
	if offset == nil then
		zoom = zoom == 1 and zoom_toggle or 1
	else
		zoom = math.max(1, math.min(5, zoom + offset))
	end
	hl.config({ cursor = { zoom_factor = zoom } })
end

hl.bind(mod .. " + Z", function()
	adjust_zoom()
end, { repeating = true })
hl.bind(mod .. " + equal", function()
	adjust_zoom(zoom_step)
end, { repeating = true })
hl.bind(mod .. " + plus", function()
	adjust_zoom(zoom_step)
end, { repeating = true })
hl.bind(mod .. " + KP_Add", function()
	adjust_zoom(zoom_step)
end, { repeating = true })
hl.bind(mod .. " + minus", function()
	adjust_zoom(-zoom_step)
end, { repeating = true })
hl.bind(mod .. " + CTRL + mouse_up", function()
	adjust_zoom(zoom_step)
end)
hl.bind(mod .. " + CTRL + mouse_down", function()
	adjust_zoom(-zoom_step)
end)

-- Window focus, movement, and resizing
for _, direction in ipairs({ "left", "right", "up", "down" }) do
	hl.bind(mod .. " + " .. direction, hl.dsp.focus({ direction = direction }))
end

for _, item in ipairs({
	{ "h", "left", -40, 0 },
	{ "l", "right", 40, 0 },
	{ "k", "up", 0, -40 },
	{ "j", "down", 0, 40 },
}) do
	local key, direction, x, y = item[1], item[2], item[3], item[4]
	hl.bind(mod .. " + " .. key, hl.dsp.focus({ direction = direction }))
	hl.bind(mod .. " + SHIFT + " .. key, hl.dsp.window.move({ direction = direction, group_aware = true }))
	hl.bind(mod .. " + CTRL + " .. key, hl.dsp.window.resize({ x = x, y = y, relative = true }))
end

-- Persistent workspaces and workspace shortcuts
local function move_window_to_workspace(workspace)
	local win = hl.get_active_window()
	if not win then
		return
	end
	if win.group then
		win.group:remove(win)
	end
	hl.dispatch(hl.dsp.window.move({ workspace = workspace, follow = false, window = win }))
end

hl.bind(mod .. "+W", hl.dsp.focus({ workspace = "e+1" }))
hl.bind(mod .. "+SHIFT+W", hl.dsp.focus({ workspace = "e-1" }))
for workspace = 1, 10 do
	hl.workspace_rule({ workspace = tostring(workspace), persistent = true })
	local key = workspace % 10
	hl.bind(mod .. " + " .. key, hl.dsp.focus({ workspace = workspace }))
	hl.bind(mod .. " + SHIFT + " .. key, function()
		move_window_to_workspace(workspace)
	end)
end

