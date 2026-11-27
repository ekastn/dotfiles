--!nonstrict
-- Turns Beszel records into plain tables for the service and the views.
-- Short keys follow Beszel 0.21.2: `info` on systems, `stats` on system_stats,
-- and the stats and service entries of container_stats and systemd_services.

local M = {}

local CONNECTIONS = { [0] = "none", [1] = "ssh", [2] = "websocket" }
local SERVICE_STATES = { [0] = "active", [1] = "inactive", [2] = "failed", [3] = "activating", [4] = "deactivating", [5] = "reloading" }
local SERVICE_SUBS = { [0] = "dead", [1] = "running", [2] = "exited", [3] = "failed", [4] = "unknown" }
local CPU_BREAKDOWN = { "user", "system", "iowait", "steal", "idle" }
local SERVICE_RANK = { failed = 0, active = 1 }

local function listOf(value)
    if type(value) == "table" then
        return value
    end
    return {}
end

local function clampPercent(value)
    local number = tonumber(value)
    if number == nil then
        return nil
    end
    return math.max(0, math.min(100, number))
end

local function detailsOf(record)
    local expanded = record.expand and record.expand.system_details_via_system
    if type(expanded) ~= "table" then
        return {}
    end
    if expanded.id ~= nil then
        return expanded
    end
    return expanded[1] or {}
end

local function firstWifi(wifiMap)
    for _, network in pairs(listOf(wifiMap)) do
        return { ssid = network.s, dbm = tonumber(network.r) }
    end
    return nil
end

function M.system(record)
    local info = listOf(record.info)
    local details = detailsOf(record)
    local load = listOf(info.la)
    local services = listOf(info.sv)
    local updates = listOf(info.pu)
    local battery = listOf(info.bat)

    return {
        id = tostring(record.id or ""),
        name = tostring(record.name or details.hostname or record.id or "unknown"),
        status = tostring(record.status or "down"),
        updated = record.updated,
        uptime = tonumber(info.u),
        cpu = clampPercent(info.cpu),
        memory = clampPercent(info.mp),
        disk = clampPercent(info.dp),
        temperature = tonumber(info.dt),
        load = { tonumber(load[1]), tonumber(load[2]), tonumber(load[3]) },
        agentVersion = info.v,
        connection = CONNECTIONS[tonumber(info.ct) or -1],
        services = { total = tonumber(services[1]) or 0, failed = tonumber(services[2]) or 0 },
        updates = { total = tonumber(updates[1]) or 0, security = tonumber(updates[2]) },
        battery = (tonumber(battery[1]) or 0) > 0 and { percent = tonumber(battery[1]) } or nil,
        wifi = firstWifi(info.wf),
        journal = info.jl == true,
        details = {
            hostname = details.hostname,
            os = details.os_name or details.os,
            kernel = details.kernel,
            cpuModel = details.cpu_model or details.cpu,
            cores = tonumber(details.cores),
            threads = tonumber(details.threads),
            memoryBytes = tonumber(details.memory),
            arch = details.arch,
        },
    }
end

local function interfaceTraffic(stats)
    local total = 0
    for _, counters in pairs(listOf(stats.ni)) do
        total += (tonumber(counters[1]) or 0) + (tonumber(counters[2]) or 0)
    end
    return total
end

function M.stats(raw)
    local stats = listOf(raw)
    local memory = listOf(stats.mem)
    local swap = listOf(stats.swap)
    local disk = listOf(stats.dio)
    local diskTotals = listOf(stats.diot)
    local diskPressure = listOf(stats.dios)
    local breakdownValues = listOf(stats.cpub)
    local interfaces = {}

    for name, counters in pairs(listOf(stats.ni)) do
        table.insert(interfaces, {
            name = tostring(name),
            upload = tonumber(counters[1]) or 0,
            download = tonumber(counters[2]) or 0,
            totalSent = tonumber(counters[3]),
            totalReceived = tonumber(counters[4]),
        })
    end
    table.sort(interfaces, function(a, b)
        return a.name < b.name
    end)

    local cores = {}
    for index, value in ipairs(listOf(stats.cpus)) do
        cores[index] = clampPercent(value)
    end

    local breakdown = {}
    for index, key in ipairs(CPU_BREAKDOWN) do
        breakdown[index] = { key = key, value = clampPercent(breakdownValues[index]) }
    end

    return {
        memory = { total = tonumber(memory[1]), used = tonumber(memory[2]), cache = tonumber(memory[3]) },
        swap = { total = tonumber(swap[1]), used = tonumber(swap[2]) },
        cores = cores,
        cpuBreakdown = breakdown,
        disk = {
            read = tonumber(disk[1]),
            write = tonumber(disk[2]),
            utilisation = tonumber(diskPressure[3]),
            readLatency = tonumber(diskPressure[4]),
            writeLatency = tonumber(diskPressure[5]),
            totalRead = tonumber(diskTotals[1]),
            totalWritten = tonumber(diskTotals[2]),
        },
        interfaces = interfaces,
    }
end

-- Records arrive newest first. The series is returned oldest first so the
-- last point is the current value.
function M.history(items)
    if type(items) ~= "table" or #items == 0 then
        return nil
    end
    local series = { cpu = {}, memory = {}, network = {} }
    local latest = nil
    for index = #items, 1, -1 do
        local stats = listOf(items[index].stats)
        table.insert(series.cpu, clampPercent(stats.cpu) or 0)
        table.insert(series.memory, clampPercent(stats.mp) or 0)
        table.insert(series.network, interfaceTraffic(stats))
        latest = stats
    end
    return { series = series, latest = latest }
end

function M.containers(record)
    local list = {}
    if type(record) ~= "table" then
        return list
    end
    for _, entry in ipairs(listOf(record.stats)) do
        local traffic = listOf(entry.b)
        table.insert(list, {
            name = tostring(entry.n or "?"),
            cpu = tonumber(entry.c) or 0,
            memoryMb = tonumber(entry.m),
            sent = tonumber(traffic[1]),
            received = tonumber(traffic[2]),
        })
    end
    table.sort(list, function(a, b)
        if a.cpu ~= b.cpu then
            return a.cpu > b.cpu
        end
        return a.name < b.name
    end)
    return list
end

function M.services(items)
    local list = {}
    for _, entry in ipairs(listOf(items)) do
        local state = SERVICE_STATES[tonumber(entry.state) or -1] or "unknown"
        table.insert(list, {
            name = tostring(entry.name or "?"),
            state = state,
            sub = SERVICE_SUBS[tonumber(entry.sub) or -1] or "unknown",
            cpu = tonumber(entry.cpu) or 0,
            memory = tonumber(entry.memory),
            rank = SERVICE_RANK[state] or 2,
        })
    end
    table.sort(list, function(a, b)
        if a.rank ~= b.rank then
            return a.rank < b.rank
        end
        return a.name < b.name
    end)
    return list
end

return M
