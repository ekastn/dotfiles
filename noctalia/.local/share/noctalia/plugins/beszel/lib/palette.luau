--!nonstrict
-- Theme tokens for status and metric colours. Change colours here, not in views.

local M = {}

M.up = "primary"
M.down = "error"
M.attention = "tertiary"
M.muted = "on_surface_variant"
M.text = "on_surface"
M.cpu = "primary"
M.memory = "tertiary"
M.network = "secondary"

function M.status(status)
    if status == "up" then
        return M.up
    elseif status == "paused" or status == "pending" then
        return M.muted
    end
    return M.down
end

function M.load(percent)
    local number = tonumber(percent)
    if number == nil then
        return M.muted
    elseif number >= 90 then
        return M.down
    elseif number >= 75 then
        return M.attention
    end
    return M.up
end

return M
