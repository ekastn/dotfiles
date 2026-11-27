-- Monitors and hotplug
-- hl.monitor({ output = "", mode = "preferred", mirror = "eDP-1", position = "auto", scale = "auto" })

hl.monitor({ output = "", mode = "preferred", position = "auto", scale = "auto" })
hl.monitor({ output = "eDP-1", mode = "preferred", position = "auto", scale = 1.25 })
hl.monitor({ output = "desc:Xiaomi Corporation P24FBA-RAGL", mode = "1920x1080@100", position = "auto", scale = 1 })

local external_connected = nil

local function reconcile_monitors(reload_on_undock)
	local has_external = false
	for _, monitor in ipairs(hl.get_monitors()) do
		if monitor.name ~= "eDP-1" and monitor.name ~= "FALLBACK" then
			has_external = true
			break
		end
	end

	if has_external == external_connected then
		return
	end
	external_connected = has_external

	if has_external then
		hl.monitor({ output = "eDP-1", disabled = true })
	else
		hl.monitor({ output = "eDP-1", mode = "preferred", position = "auto", scale = 1.25, disabled = false })
		-- A full reload also recovers monitor rules when unplugging the last output.
		if reload_on_undock then
			hl.exec_cmd("hyprctl reload")
		end
	end
end

local function schedule_monitor_reconcile(reload_on_undock)
	hl.timer(function()
		reconcile_monitors(reload_on_undock)
	end, { timeout = 500, type = "oneshot" })
end

hl.on("monitor.added", function(monitor)
	if monitor.name ~= "FALLBACK" then
		schedule_monitor_reconcile(false)
	end
end)
hl.on("monitor.removed", function(monitor)
	if monitor.name ~= "eDP-1" and monitor.name ~= "FALLBACK" then
		schedule_monitor_reconcile(true)
	end
end)
hl.on("hyprland.start", function()
	schedule_monitor_reconcile(false)
end)

