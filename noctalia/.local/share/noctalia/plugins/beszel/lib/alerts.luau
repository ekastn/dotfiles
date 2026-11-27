--!nonstrict
-- Detects systems that went down or came back between two snapshots.

local M = {}

local function isDown(status)
    return status ~= "up" and status ~= "paused" and status ~= "pending"
end

function M.statusMap(systems)
    local map = {}
    for _, system in ipairs(systems) do
        map[system.id] = system.status
    end
    return map
end

function M.transitions(previous, systems)
    local events = {}
    if previous == nil then
        return events
    end
    for _, system in ipairs(systems) do
        local before = previous[system.id]
        if before ~= nil and isDown(before) ~= isDown(system.status) then
            table.insert(events, { name = system.name, down = isDown(system.status) })
        end
    end
    return events
end

return M
