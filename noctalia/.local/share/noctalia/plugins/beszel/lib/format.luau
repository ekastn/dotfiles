--!nonstrict
-- Display formatting for sizes, rates, percentages and durations.

local M = {}

local DASH = "–"
local BYTE_UNITS = { "B", "KB", "MB", "GB", "TB" }
local BYTES_PER_MEGABYTE = 1048576

function M.orDash(value)
    if value == nil or value == "" then
        return DASH
    end
    return tostring(value)
end

function M.percent(value)
    local number = tonumber(value)
    if number == nil then
        return DASH
    end
    return string.format("%d%%", math.floor(number + 0.5))
end

function M.bytes(value)
    local number = tonumber(value)
    if number == nil then
        return DASH
    end
    local index = 1
    while number >= 1024 and index < #BYTE_UNITS do
        number = number / 1024
        index += 1
    end
    if index == 1 then
        return string.format("%.0f B", number)
    end
    return string.format("%.1f %s", number, BYTE_UNITS[index])
end

function M.megabytes(value)
    local number = tonumber(value)
    if number == nil then
        return DASH
    end
    return M.bytes(number * BYTES_PER_MEGABYTE)
end

function M.rate(value)
    local number = tonumber(value)
    if number == nil then
        return DASH
    end
    return M.bytes(number) .. "/s"
end

function M.milliseconds(value)
    local number = tonumber(value)
    if number == nil then
        return DASH
    end
    return string.format("%.1f ms", number)
end

function M.temperature(value)
    local number = tonumber(value)
    if number == nil then
        return DASH
    end
    return string.format("%.0f°C", number)
end

function M.load(value)
    local number = tonumber(value)
    if number == nil then
        return DASH
    end
    return string.format("%.2f", number)
end

function M.uptime(seconds)
    local value = tonumber(seconds)
    if value == nil or value <= 0 then
        return DASH
    end
    local days = math.floor(value / 86400)
    local hours = math.floor((value % 86400) / 3600)
    local minutes = math.floor((value % 3600) / 60)
    if days > 0 then
        return string.format("%dd %dh", days, hours)
    elseif hours > 0 then
        return string.format("%dh %dm", hours, minutes)
    end
    return string.format("%dm", minutes)
end

function M.utcMinute(timestamp)
    if type(timestamp) ~= "string" or #timestamp < 16 then
        return DASH
    end
    return string.sub(timestamp, 1, 16) .. " UTC"
end

return M
