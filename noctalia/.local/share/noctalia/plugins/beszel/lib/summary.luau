--!nonstrict
-- Counts, filters and ordering shared by the bar, the panel and notifications.

local M = {}

M.HIGH_DISK_PERCENT = 80

local SORT_RANK = { down = 1, paused = 2, pending = 2, up = 3 }
local STATUS_KEYS = { up = "status.up", paused = "status.paused", pending = "status.pending" }

function M.isDown(status)
    return status ~= "up" and status ~= "paused" and status ~= "pending"
end

function M.statusKey(status)
    return STATUS_KEYS[status] or "status.down"
end

function M.isHighDisk(system)
    return system.disk ~= nil and system.disk >= M.HIGH_DISK_PERCENT
end

function M.summarize(systems)
    local summary = {
        total = #systems,
        up = 0,
        down = 0,
        paused = 0,
        highDisk = 0,
        failedServices = 0,
        updates = 0,
        downNames = {},
    }
    for _, system in ipairs(systems) do
        if system.status == "up" then
            summary.up += 1
        elseif M.isDown(system.status) then
            summary.down += 1
            table.insert(summary.downNames, system.name)
        else
            summary.paused += 1
        end
        if M.isHighDisk(system) then
            summary.highDisk += 1
        end
        summary.failedServices += system.services.failed
        if system.updates.total > 0 then
            summary.updates += 1
        end
    end
    return summary
end

function M.matches(system, filter)
    if filter == "down" then
        return M.isDown(system.status)
    elseif filter == "disk" then
        return M.isHighDisk(system)
    elseif filter == "services" then
        return system.services.failed > 0
    elseif filter == "updates" then
        return system.updates.total > 0
    end
    return true
end

function M.sort(systems)
    table.sort(systems, function(a, b)
        local rankA = SORT_RANK[a.status] or 1
        local rankB = SORT_RANK[b.status] or 1
        if rankA ~= rankB then
            return rankA < rankB
        end
        return string.lower(a.name) < string.lower(b.name)
    end)
end

return M
