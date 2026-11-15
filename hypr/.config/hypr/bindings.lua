-- Keybindings
local mod = "SUPER"
local ipc = "noctalia msg "

-- Noctalia and application shortcuts
hl.bind(mod .. "+D", hl.dsp.exec_cmd(ipc .. "panel-toggle launcher"))
hl.bind(mod .. "+S", hl.dsp.exec_cmd(ipc .. "panel-toggle control-center"))
hl.bind(mod .. "+P", hl.dsp.exec_cmd(ipc .. "settings-toggle"))
hl.bind(mod .. "+V", hl.dsp.exec_cmd(ipc .. "panel-toggle clipboard"))
hl.bind(mod .. "+Tab", hl.dsp.exec_cmd(ipc .. "window-switcher hold"))
hl.bind(mod .. "+SHIFT+Tab", hl.dsp.exec_cmd(ipc .. "window-switcher hold reverse"))
hl.bind(mod .. "+RETURN", hl.dsp.exec_cmd("ghostty"))

-- Window controls
hl.bind(mod .. "+Q", hl.dsp.window.close())
hl.bind(mod .. "+F", hl.dsp.window.float({ action = "toggle" }))
hl.bind(mod .. "+SHIFT+F", hl.dsp.window.fullscreen({ action = "toggle", mode = "fullscreen" }))
hl.bind(mod .. "+G", hl.dsp.group.toggle())
hl.bind(mod .. "+ALT+H", hl.dsp.group.prev())
hl.bind(mod .. "+ALT+L", hl.dsp.group.next())
hl.bind(mod .. "+E", hl.dsp.exec_cmd("dolphin"))
hl.bind(mod .. "+mouse:272", hl.dsp.window.drag(), { mouse = true })
hl.bind(mod .. "+mouse:273", hl.dsp.window.resize(), { mouse = true })
hl.bind("Print", hl.dsp.exec_cmd(ipc .. "screenshot-region"))
hl.bind(mod .. "+SHIFT+S", hl.dsp.exec_cmd(ipc .. "screenshot-region"))

hl.bind("ALT + TAB", hl.dsp.layout("cycleprev"))
hl.bind("ALT + SHIFT + comma", hl.dsp.layout("cyclenext"))

-- Media keys
hl.bind("XF86AudioRaiseVolume", hl.dsp.exec_cmd(ipc .. "volume-up"))
hl.bind("XF86AudioLowerVolume", hl.dsp.exec_cmd(ipc .. "volume-down"))
hl.bind("XF86AudioMute", hl.dsp.exec_cmd(ipc .. "volume-mute"))
hl.bind("XF86MonBrightnessUp", hl.dsp.exec_cmd(ipc .. "brightness-up"))
hl.bind("XF86MonBrightnessDown", hl.dsp.exec_cmd(ipc .. "brightness-down"))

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
end)
hl.bind(mod .. " + equal", function()
	adjust_zoom(zoom_step)
end)
hl.bind(mod .. " + plus", function()
	adjust_zoom(zoom_step)
end)
hl.bind(mod .. " + KP_Add", function()
	adjust_zoom(zoom_step)
end)
hl.bind(mod .. " + minus", function()
	adjust_zoom(-zoom_step)
end)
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
	hl.bind(mod .. " + SHIFT + " .. key, hl.dsp.window.move({ direction = direction }))
	hl.bind(mod .. " + CTRL + " .. key, hl.dsp.window.resize({ x = x, y = y, relative = true }))
end

-- Persistent workspaces and workspace shortcuts
hl.bind(mod .. "+W", hl.dsp.focus({ workspace = "e+1" }))
hl.bind(mod .. "+SHIFT+W", hl.dsp.focus({ workspace = "e-1" }))
for workspace = 1, 10 do
	hl.workspace_rule({ workspace = tostring(workspace), persistent = true })
	local key = workspace % 10
	hl.bind(mod .. " + " .. key, hl.dsp.focus({ workspace = workspace }))
	hl.bind(mod .. " + SHIFT + " .. key, hl.dsp.window.move({ workspace = workspace, follow = false }))
end

