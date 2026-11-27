--!nonstrict
-- Beszel bar widget: status glyph with the up and down counts.
-- Left click opens the panel; right click starts or stops monitoring.

local Palette = require("./lib/palette.luau")
local Commands = require("./lib/commands.luau")

local SNAP_KEY = "beszel_snapshot"
local RUN_KEY = "beszel_running"
local CMD_KEY = "beszel_command"
local PANEL_ID = "heaven/beszel:panel"
local MAX_TOOLTIP_NAMES = 6

local snapshot = noctalia.state.get(SNAP_KEY)
local running = noctalia.state.get(RUN_KEY) == true
local sendCommand = Commands.sender(CMD_KEY)

local function statusText()
    if not running then
        return noctalia.tr("bar.stopped")
    end
    if snapshot == nil or (snapshot.error == nil and snapshot.ts == nil) then
        return noctalia.tr("bar.waiting")
    end
    if snapshot.error ~= nil then
        return noctalia.tr("bar.error", { message = noctalia.tr(snapshot.error.key, snapshot.error.subst or {}) })
    end
    return noctalia.tr("bar.updated", { time = noctalia.formatTime("%H:%M", snapshot.ts) })
end

local function countRow(key, count)
    return { key = noctalia.tr(key), value = tostring(count) }
end

local function tooltipRows()
    local rows = { { key = noctalia.tr("app.name"), value = statusText() } }
    local summary = snapshot and snapshot.summary
    if summary ~= nil and summary.total > 0 then
        table.insert(rows, countRow("status.up", summary.up))
        table.insert(rows, countRow("status.down", summary.down))
        if summary.paused > 0 then
            table.insert(rows, countRow("status.paused", summary.paused))
        end
        if summary.highDisk > 0 then
            table.insert(rows, countRow("bar.high_disk", summary.highDisk))
        end
        if summary.failedServices > 0 then
            table.insert(rows, countRow("bar.failed_services", summary.failedServices))
        end
        for index = 1, math.min(#summary.downNames, MAX_TOOLTIP_NAMES) do
            table.insert(rows, { key = summary.downNames[index], value = noctalia.tr("status.down") })
        end
        if #summary.downNames > MAX_TOOLTIP_NAMES then
            table.insert(rows, { key = noctalia.tr("bar.more", { count = #summary.downNames - MAX_TOOLTIP_NAMES }), value = "" })
        end
    end
    table.insert(rows, { key = noctalia.tr("bar.hint"), value = "" })
    return rows
end

local function glyphColor(summary)
    if summary == nil then
        return Palette.muted
    end
    if summary.down > 0 then
        return Palette.down
    end
    if running then
        return Palette.up
    end
    return Palette.muted
end

local function render()
    local summary = snapshot and snapshot.summary
    local opacity = running and 1 or 0.5
    local children = {
        ui.glyph({
            key = "beszel-glyph",
            name = noctalia.getConfig("bar_glyph") or "cloud",
            size = 16,
            color = glyphColor(summary),
            opacity = opacity,
        }),
    }

    if summary ~= nil and summary.total > 0 then
        table.insert(children, ui.label({ key = "beszel-up", text = tostring(summary.up), color = "on_surface", opacity = opacity }))
        table.insert(children, ui.label({ key = "beszel-up-arrow", text = "▲", color = Palette.up, opacity = opacity }))
        table.insert(children, ui.label({ key = "beszel-down", text = tostring(summary.down), color = "on_surface", opacity = opacity }))
        table.insert(children, ui.label({ key = "beszel-down-arrow", text = "▼", color = Palette.down, opacity = opacity }))
    else
        table.insert(children, ui.label({ key = "beszel-empty", text = "–", color = Palette.muted, opacity = opacity }))
    end

    barWidget.render(ui.row({ gap = 4, align = "center" }, children))
    barWidget.setTooltip(tooltipRows())
end

noctalia.state.watch(SNAP_KEY, function(value)
    snapshot = value
    render()
end)

noctalia.state.watch(RUN_KEY, function(value)
    running = value == true
    render()
end)

function onClick()
    noctalia.togglePanel(PANEL_ID)
end

function onRightClick()
    sendCommand(running and "stop" or "start")
end

function update()
    render()
end

noctalia.setUpdateInterval(5000)
render()
