--!nonstrict
-- Reads plugin settings into one table. Invalid settings return a message key.

local M = {}

local MIN_REFRESH_SECONDS = 10
local DEFAULT_REFRESH_SECONDS = 60

function M.baseUrl(url)
    if type(url) ~= "string" then
        return ""
    end
    local trimmed = string.match(url, "^%s*(.-)%s*$")
    return (string.gsub(trimmed, "/+$", ""))
end

function M.refreshSeconds(getSetting)
    return math.max(MIN_REFRESH_SECONDS, tonumber(getSetting("refresh_seconds")) or DEFAULT_REFRESH_SECONDS)
end

function M.read(getSetting)
    local hub = M.baseUrl(getSetting("hub_url"))
    local email = getSetting("email")
    local passwordFile = getSetting("password_file")

    if hub == "" then
        return nil, { key = "errors.no_hub" }
    end
    if type(email) ~= "string" or email == "" then
        return nil, { key = "errors.no_email" }
    end
    if type(passwordFile) ~= "string" or passwordFile == "" then
        return nil, { key = "errors.no_password_file" }
    end

    return {
        hub = hub,
        email = email,
        passwordFile = passwordFile,
        refresh = M.refreshSeconds(getSetting),
        insecure = getSetting("insecure_tls") == true,
        notifyOnDown = getSetting("notify_on_down") == true,
    }
end

function M.signature(config)
    return table.concat({ config.hub, config.email, config.passwordFile, tostring(config.insecure) }, "|")
end

return M
