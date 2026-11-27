--!nonstrict
-- Beszel panel: system list with attention filters and a per-system detail view.
-- Reads the snapshot published by service.luau and sends actions through state.

local Config = require("./lib/config.luau")
local Commands = require("./lib/commands.luau")
local Format = require("./lib/format.luau")
local Palette = require("./lib/palette.luau")
local Summary = require("./lib/summary.luau")
local UiParts = require("./lib/ui_parts.luau")
local ListView = require("./lib/view_list.luau")
local DetailView = require("./lib/view_detail.luau")

local SNAP_KEY = "beszel_snapshot"
local RUN_KEY = "beszel_running"
local CMD_KEY = "beszel_command"
local VIEW_KEY = "beszel_view"
local SYSTEM_URL_SUFFIX = "/system/"

local snapshot = noctalia.state.get(SNAP_KEY)
local running = noctalia.state.get(RUN_KEY) == true
local sendCommand = Commands.sender(CMD_KEY)
local isOpen = false
local lastMinute = 0
local lastPublishedView = ""
local screen = { name = "list", filter = "all", systemId = nil, tab = "overview" }

local function t(key, subst)
    return noctalia.tr(key, subst or {})
end

local ctx = { tr = t, F = Format, P = Palette, S = Summary, U = UiParts }

local render

local function publishView()
    local view = { open = false }
    if isOpen then
        view = { open = true, screen = screen.name, systemId = screen.systemId, tab = screen.tab }
    end
    local key = table.concat({ tostring(view.open), tostring(view.screen), tostring(view.systemId), tostring(view.tab) }, "|")
    if key == lastPublishedView then
        return
    end
    lastPublishedView = key
    noctalia.state.set(VIEW_KEY, view)
end

local function hubUrl()
    return Config.baseUrl(noctalia.getConfig("hub_url"))
end

local function findSystem(id)
    for _, system in ipairs(snapshot and snapshot.systems or {}) do
        if system.id == id then
            return system
        end
    end
    return nil
end

local function openUrl(url)
    if url ~= "" then
        noctalia.runAsync({ "xdg-open", url })
    end
end

local function toggleMonitoring()
    sendCommand(running and "stop" or "start")
end

local function refreshNow()
    sendCommand("refresh")
end

local function openHub()
    openUrl(hubUrl())
end

local function openSystemInHub(id)
    openUrl(hubUrl() .. SYSTEM_URL_SUFFIX .. id)
end

local function openSettings()
    noctalia.openSettings()
end

local function openDetail(id)
    screen.name = "detail"
    screen.systemId = id
    screen.tab = "overview"
    render()
end

local function closeDetail()
    screen.name = "list"
    screen.systemId = nil
    render()
end

local function setTab(name)
    screen.tab = name
    render()
end

local function setFilter(name)
    if name == "all" or screen.filter == name then
        screen.filter = "all"
    else
        screen.filter = name
    end
    render()
end

local function statusLine(config)
    if config == nil then
        return t("panel.not_connected")
    end
    if not running then
        return t("panel.stopped_status")
    end
    if snapshot == nil or (snapshot.error == nil and snapshot.ts == nil) then
        return t("panel.waiting_status")
    end
    if snapshot.error ~= nil then
        return t("panel.error_status")
    end
    return t("panel.updated_status", { time = noctalia.formatTime("%H:%M", snapshot.ts), seconds = config.refresh })
end

local function iconButton(key, glyph, variant, tooltip, enabled, onClick)
    return ui.button({ key = key, glyph = glyph, variant = variant, tooltip = tooltip, enabled = enabled, onClick = onClick })
end

local function listHeader(config)
    local configured = config ~= nil
    return ui.row({ gap = 12, align = "center", justify = "space_between" }, {
        ui.column({ gap = 1 }, {
            ui.label({ text = t("app.name"), fontSize = 17, fontWeight = "bold" }),
            ui.label({ text = statusLine(config), fontSize = 11, color = "on_surface_variant" }),
        }),
        ui.row({ key = "actions", gap = 6, align = "center" }, {
            iconButton("toggle", running and "player-stop" or "player-play", running and "destructive" or "primary",
                t(running and "panel.stop" or "panel.start"), configured, toggleMonitoring),
            iconButton("refresh", "refresh", "secondary", t("panel.refresh"), running, refreshNow),
            iconButton("hub", "external-link", "secondary", t("panel.open_hub"), hubUrl() ~= "", openHub),
            iconButton("settings", "settings", "ghost", t("panel.settings"), true, openSettings),
        }),
    })
end

local function detailHeader(system)
    return ui.row({ gap = 12, align = "center", justify = "space_between" }, {
        ui.row({ gap = 10, align = "center" }, {
            ui.button({ key = "back", text = t("panel.back"), glyph = "arrow-left", variant = "secondary", onClick = closeDetail }),
            ui.column({ gap = 1 }, {
                ui.label({ text = system.name, fontSize = 17, fontWeight = "bold" }),
                ui.label({ text = t(Summary.statusKey(system.status)), fontSize = 11, color = Palette.status(system.status) }),
            }),
        }),
        iconButton("open-system", "external-link", "secondary", t("panel.open_system_in_hub"), hubUrl() ~= "", function()
            openSystemInHub(system.id)
        end),
    })
end

local function setupCheck(key, isSet, label)
    return ui.row({ key = key, gap = 8, align = "center" }, {
        ui.glyph({ name = isSet and "check" or "circle", size = 14, color = isSet and Palette.up or Palette.muted }),
        ui.label({ text = label, fontSize = 12, color = isSet and "on_surface" or "on_surface_variant" }),
    })
end

local function setupNotice()
    return ui.column({ key = "setup", gap = 10, padding = 16, fill = "surface_container", radius = 10, align = "start" }, {
        ui.row({ gap = 8, align = "center" }, {
            ui.glyph({ name = "server-2", size = 18, color = Palette.up }),
            ui.label({ text = t("panel.setup_title"), fontSize = 15, fontWeight = "bold" }),
        }),
        setupCheck("check-hub", hubUrl() ~= "", t("panel.setup_hub")),
        setupCheck("check-email", (noctalia.getConfig("email") or "") ~= "", t("panel.setup_email")),
        setupCheck("check-password", (noctalia.getConfig("password_file") or "") ~= "", t("panel.setup_password")),
        ui.button({ text = t("panel.open_settings"), variant = "primary", onClick = openSettings }),
    })
end

local function stoppedNotice()
    return ui.row({ gap = 10, align = "center", padding = 12, fill = "surface_container", radius = 8 }, {
        ui.glyph({ name = "player-pause", size = 16, color = "on_surface_variant" }),
        ui.label({ text = t("panel.stopped_notice"), fontSize = 12, color = "on_surface_variant", flexGrow = 1 }),
        ui.button({ text = t("panel.start"), variant = "primary", onClick = toggleMonitoring }),
    })
end

local function errorNotice(current)
    local text = t(current.error.key, current.error.subst)
    if current.ts ~= nil then
        text = text .. " " .. t("panel.stale_suffix", { time = noctalia.formatTime("%H:%M", current.ts) })
    end
    return ui.row({ key = "error", gap = 10, align = "center", padding = 12, fill = "surface_container", radius = 8 }, {
        ui.glyph({ name = "alert-triangle", size = 16, color = Palette.down }),
        ui.label({ text = text, fontSize = 12, color = Palette.down, flexGrow = 1, maxLines = 3 }),
    })
end

local function partialNotice(names)
    return ui.row({ key = "partial", gap = 10, align = "center", padding = 12, fill = "surface_container", radius = 8 }, {
        ui.glyph({ name = "info-circle", size = 16, color = Palette.attention }),
        ui.label({ text = t("errors.partial", { systems = table.concat(names, ", ") }), fontSize = 12, color = "on_surface_variant", flexGrow = 1, maxLines = 2 }),
    })
end

local function filterChips(summary)
    local chips = {
        { key = "all", label = t("chips.all", { count = summary.total }) },
        { key = "down", label = t("chips.down", { count = summary.down }) },
        { key = "disk", label = t("chips.disk", { count = summary.highDisk, threshold = Summary.HIGH_DISK_PERCENT }) },
        { key = "services", label = t("chips.services", { count = summary.failedServices }) },
        { key = "updates", label = t("chips.updates", { count = summary.updates }) },
    }
    local buttons = {}
    for _, chip in ipairs(chips) do
        table.insert(buttons, ui.button({
            key = "filter-" .. chip.key,
            text = chip.label,
            variant = "outline",
            controlSize = "sm",
            selected = screen.filter == chip.key,
            onClick = function()
                setFilter(chip.key)
            end,
        }))
    end
    return ui.row({ key = "filters", gap = 6, align = "center" }, buttons)
end

local function footer(config)
    local left = snapshot and snapshot.ts and t("panel.last_update", { time = noctalia.formatTime("%H:%M:%S", snapshot.ts) }) or t("panel.no_data")
    local right = running and t("panel.refresh_every", { seconds = config.refresh }) or t("panel.monitoring_off")
    return ui.row({ key = "footer", justify = "space_between", align = "center" }, {
        ui.label({ text = left, fontSize = 10, color = "on_surface_variant" }),
        ui.label({ text = right, fontSize = 10, color = "on_surface_variant" }),
    })
end

local function currentDetailSystem()
    if screen.name ~= "detail" then
        return nil
    end
    local system = findSystem(screen.systemId)
    if system == nil then
        screen.name = "list"
        screen.systemId = nil
    end
    return system
end

render = function()
    local config = Config.read(noctalia.getConfig)
    local children = {}

    if config == nil then
        table.insert(children, listHeader(nil))
        table.insert(children, setupNotice())
        publishView()
        panel.render(ui.column({ gap = 14, padding = 18, flexGrow = 1 }, children))
        return
    end

    local system = currentDetailSystem()
    publishView()
    table.insert(children, system and detailHeader(system) or listHeader(config))

    if not running then
        table.insert(children, stoppedNotice())
    end
    if snapshot ~= nil and snapshot.error ~= nil then
        table.insert(children, errorNotice(snapshot))
    elseif snapshot ~= nil and snapshot.partial then
        table.insert(children, partialNotice(snapshot.partialSystems or {}))
    end

    if system then
        table.insert(children, DetailView.build(ctx, { system = system, tab = screen.tab, onTab = setTab }))
    else
        local summary = snapshot and snapshot.summary or Summary.summarize({})
        table.insert(children, filterChips(summary))
        table.insert(children, ListView.build(ctx, {
            systems = snapshot and snapshot.systems or {},
            filter = screen.filter,
            onOpen = openDetail,
        }))
    end

    table.insert(children, footer(config))
    panel.render(ui.column({ gap = 12, padding = 18, flexGrow = 1 }, children))
end

noctalia.state.watch(SNAP_KEY, function(value)
    snapshot = value
    if isOpen then
        render()
    end
end)

noctalia.state.watch(RUN_KEY, function(value)
    running = value == true
    if isOpen then
        render()
    end
end)

function onOpen()
    isOpen = true
    lastMinute = math.floor(os.time() / 60)
    render()
    panel.setWantsSecondTicks(true)
end

function onClose()
    isOpen = false
    publishView()
end

function update()
    if not isOpen then
        return
    end
    local minute = math.floor(os.time() / 60)
    if minute ~= lastMinute then
        lastMinute = minute
        render()
    end
end
