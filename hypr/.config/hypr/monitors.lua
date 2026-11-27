-- Monitors and hotplug
-- hl.monitor({ output = "", mode = "preferred", mirror = "eDP-1", position = "auto", scale = "auto" })

local function has_external_monitor()
	for _, monitor in ipairs(hl.get_monitors() or {}) do
		if monitor.name ~= "eDP-1" and monitor.name ~= "FALLBACK" then
			return true
		end
	end
	return false
end

local function apply_edp_state(has_external)
	if has_external then
		hl.monitor({ output = "eDP-1", disabled = true })
	else
		hl.monitor({ output = "eDP-1", mode = "preferred", position = "auto", scale = 1.25, disabled = false })
	end
end

local external_connected = has_external_monitor()

hl.monitor({ output = "", mode = "preferred", position = "auto", scale = "auto" })
hl.monitor({ output = "desc:Xiaomi Corporation P24FBA-RAGL", mode = "1920x1080@100", position = "auto", scale = 1 })
apply_edp_state(external_connected)

local function reconcile_monitors(reload_on_undock)
	local has_external = has_external_monitor()

	if has_external == external_connected then
		return
	end
	external_connected = has_external

	apply_edp_state(has_external)
	if has_external then
		local ws = hl.get_active_workspace and hl.get_active_workspace()
		if ws and ws.id and ws.id > 10 and #(ws:get_windows() or {}) == 0 then
			hl.dispatch(hl.dsp.focus({ workspace = 1 }))
		end
	elseif reload_on_undock then
		-- A full reload also recovers monitor rules when unplugging the last output.
		hl.exec_cmd("hyprctl reload")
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

