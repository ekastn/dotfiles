--!nonstrict
-- Beszel service: owns polling, hub access and the shared snapshot.
-- Nothing is fetched until monitoring is started. Each refresh always reads the
-- system list. Per-system detail is fetched only for the section the open
-- detail tab needs.
--
-- State keys:
--   beszel_snapshot  { version, ts, hub, systems, summary, stale, partial, partialSystems, error }
--   beszel_running   bool
--   beszel_command   { nonce, action = "start" | "stop" | "refresh" }
--   beszel_view      { open, screen = "list" | "detail", systemId, tab }

local Config = require("./lib/config.luau")
local Client = require("./lib/client.luau")
local Normalize = require("./lib/normalize.luau")
local Summary = require("./lib/summary.luau")
local Alerts = require("./lib/alerts.luau")
local Fanout = require("./lib/fanout.luau")
local Store = require("./lib/store.luau")
local Commands = require("./lib/commands.luau")

local SNAP_KEY = "beszel_snapshot"
local RUN_KEY = "beszel_running"
local CMD_KEY = "beszel_command"
local VIEW_KEY = "beszel_view"
local REQUEST_TIMEOUT_MS = 60000
local TICK_MS = 1000
local SYSTEMS_PATH = "/api/collections/systems/records?sort=name&expand=system_details_via_system"

local SECTIONS_FOR_TAB = {
    overview = { "history", "containers" },
    disks = { "history" },
    network = { "history" },
    containers = { "containers" },
    services = { "services" },
}

local running = false
local client = nil
local clientSignature = ""
local generation = 0
local inFlight = false
local inFlightSince = 0
local lastPoll = 0
local lastSnapshot = nil
local previousStatus = nil
local pendingSave = nil
local needRefresh = false
local view = { open = false }
local detailCache = {}

local function dataDirectory()
    return noctalia.pluginDataDir()
end

local function hubUrl()
    return Config.baseUrl(noctalia.getConfig("hub_url"))
end

local function emptySeries()
    return { cpu = {}, memory = {}, network = {} }
end

local function publishSnapshot(snapshot)
    lastSnapshot = snapshot
    noctalia.state.set(SNAP_KEY, snapshot)
end

local function publishRunning()
    noctalia.state.set(RUN_KEY, running)
end

local function publishFailure(failure)
    local base = lastSnapshot or { hub = hubUrl(), systems = {}, summary = Summary.summarize({}) }
    publishSnapshot({
        version = Store.SNAPSHOT_VERSION,
        ts = base.ts,
        hub = base.hub,
        systems = base.systems,
        summary = base.summary,
        stale = true,
        partial = false,
        partialSystems = {},
        error = failure,
    })
end

local function firstItem(value)
    return value and value.items and value.items[1]
end

local function fetchJob(system, section)
    local scope = string.format('system="%s"', system.id)
    if section == "history" then
        local path = "/api/collections/system_stats/records?perPage=60&sort=-created&filter="
            .. Client.encode(string.format('system="%s" && type="1m"', system.id))
        return function(callback)
            client:get(path, callback)
        end
    elseif section == "containers" then
        local path = "/api/collections/container_stats/records?perPage=1&sort=-created&filter=" .. Client.encode(scope)
        return function(callback)
            client:get(path, callback)
        end
    end
    local path = "/api/collections/systemd_services/records?sort=name&filter=" .. Client.encode(scope)
    return function(callback)
        client:getAll(path, callback)
    end
end

local function storeSection(system, section, value, now)
    local entry = detailCache[system.id]
    if entry == nil then
        entry = {}
        detailCache[system.id] = entry
    end
    if section == "history" then
        local history = Normalize.history(value.items)
        entry.history = {
            at = now,
            series = history and history.series or emptySeries(),
            stats = Normalize.stats(history and history.latest),
        }
    elseif section == "containers" then
        entry.containers = { at = now, value = Normalize.containers(firstItem(value)) }
    else
        entry.services = { at = now, value = Normalize.services(value) }
    end
end

local function attachSections(system)
    local entry = detailCache[system.id] or {}
    system.loaded = {
        history = entry.history ~= nil,
        containers = entry.containers ~= nil,
        services = entry.services ~= nil,
    }
    system.history = entry.history and entry.history.series or emptySeries()
    system.stats = entry.history and entry.history.stats or Normalize.stats(nil)
    system.containers = entry.containers and entry.containers.value or {}
    system.serviceList = entry.services and entry.services.value or {}
end

local function openDetailSystem(systems)
    if not view.open or view.screen ~= "detail" then
        return nil
    end
    for _, system in ipairs(systems) do
        if system.id == view.systemId then
            return system
        end
    end
    return nil
end

local function staleSections(system, sections, now, maxAgeMs)
    local stale = {}
    local entry = detailCache[system.id] or {}
    for _, section in ipairs(sections) do
        local cached = entry[section]
        if cached == nil or now - cached.at >= maxAgeMs then
            table.insert(stale, section)
        end
    end
    return stale
end

local function notifyTransition(event)
    local name = event.name
    if event.down then
        noctalia.notifyError(noctalia.tr("notify.down.title", { name = name }), noctalia.tr("notify.down.body", { name = name }))
    else
        noctalia.notify(noctalia.tr("notify.up.title", { name = name }), noctalia.tr("notify.up.body", { name = name }))
    end
end

local function finishSuccess(config, systems, partialSystems)
    inFlight = false
    Summary.sort(systems)

    if config.notifyOnDown then
        for _, event in ipairs(Alerts.transitions(previousStatus, systems)) do
            notifyTransition(event)
        end
    end
    previousStatus = Alerts.statusMap(systems)

    local snapshot = {
        version = Store.SNAPSHOT_VERSION,
        ts = os.time(),
        hub = config.hub,
        systems = systems,
        summary = Summary.summarize(systems),
        stale = false,
        partial = #partialSystems > 0,
        partialSystems = partialSystems,
    }
    publishSnapshot(snapshot)
    pendingSave = snapshot
end

local function failRefresh(failure)
    inFlight = false
    publishFailure(failure)
end

local function loadOpenDetail(config, systems, current)
    local target = openDetailSystem(systems)
    local sections = target and SECTIONS_FOR_TAB[view.tab] or {}
    local wanted = target and staleSections(target, sections, noctalia.nowMs(), config.refresh * 1000) or {}

    local jobs = {}
    for _, section in ipairs(wanted) do
        local job = fetchJob(target, section)
        table.insert(jobs, function(finish)
            job(function(ok, value)
                finish({ ok = ok, value = value })
            end)
        end)
    end

    Fanout.series(jobs, function(outcomes)
        if current ~= generation then
            return
        end
        local failed = false
        for index, section in ipairs(wanted) do
            if outcomes[index].ok then
                storeSection(target, section, outcomes[index].value, noctalia.nowMs())
            else
                failed = true
            end
        end
        for _, system in ipairs(systems) do
            attachSections(system)
        end
        finishSuccess(config, systems, failed and { target.name } or {})
    end)
end

local function refresh()
    lastPoll = noctalia.nowMs()
    if not running or inFlight then
        return
    end

    local config, failure = Config.read(noctalia.getConfig)
    if config == nil then
        publishFailure(failure)
        return
    end

    local signature = Config.signature(config)
    if signature ~= clientSignature then
        client = Client.new(config)
        clientSignature = signature
    end

    inFlight = true
    inFlightSince = noctalia.nowMs()
    generation += 1
    local current = generation

    client:getAll(SYSTEMS_PATH, function(ok, records)
        if current ~= generation then
            return
        end
        if not ok then
            failRefresh(records)
            return
        end

        local systems = {}
        for _, record in ipairs(records) do
            table.insert(systems, Normalize.system(record))
        end
        loadOpenDetail(config, systems, current)
    end)
end

local function enforceTimeout()
    if inFlight and noctalia.nowMs() - inFlightSince > REQUEST_TIMEOUT_MS then
        generation += 1
        failRefresh({ key = "errors.timeout" })
    end
end

local function setRunning(value)
    if running == value then
        if value then
            refresh()
        end
        return
    end
    running = value
    generation += 1
    inFlight = false
    Store.saveRunning(dataDirectory(), running)
    publishRunning()
    if running then
        refresh()
    end
end

local function readView(value)
    if type(value) ~= "table" then
        return { open = false }
    end
    return {
        open = value.open == true,
        screen = value.screen,
        systemId = value.systemId,
        tab = value.tab or "overview",
    }
end

local receiveCommand = Commands.receiver(function(action)
    if action == "start" then
        setRunning(true)
    elseif action == "stop" then
        setRunning(false)
    elseif action == "refresh" and running then
        refresh()
    end
end)

running = Store.loadRunning(dataDirectory())
lastSnapshot = Store.loadSnapshot(dataDirectory())
if lastSnapshot ~= nil then
    previousStatus = Alerts.statusMap(lastSnapshot.systems)
    publishSnapshot(lastSnapshot)
else
    publishSnapshot({
        version = Store.SNAPSHOT_VERSION,
        hub = hubUrl(),
        systems = {},
        summary = Summary.summarize({}),
        stale = false,
        partial = false,
        partialSystems = {},
    })
end
publishRunning()
needRefresh = running

noctalia.state.watch(CMD_KEY, receiveCommand)
noctalia.state.watch(VIEW_KEY, function(value)
    view = readView(value)
    lastPoll = 0
end)
noctalia.setUpdateInterval(TICK_MS)

function onConfigChanged()
    clientSignature = ""
    lastPoll = 0
    if running then
        refresh()
    end
end

function update()
    if pendingSave ~= nil then
        Store.saveSnapshot(dataDirectory(), pendingSave)
        pendingSave = nil
    end
    if needRefresh then
        needRefresh = false
        refresh()
        return
    end
    enforceTimeout()
    if not running or inFlight then
        return
    end
    local intervalMs = Config.refreshSeconds(noctalia.getConfig) * 1000
    if noctalia.nowMs() - lastPoll >= intervalMs then
        refresh()
    end
end
