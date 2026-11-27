--!nonstrict
-- Hub access: sign-in, token reuse, one retry after a 401, and paged list reads.
-- The password is read from its file for each sign-in and kept only in memory.

local M = {}
local Client = {}
Client.__index = Client

local PAGE_SIZE = 200

local function encode(text)
    return (string.gsub(tostring(text), "[^%w%-_%.~]", function(char)
        return string.format("%%%02X", string.byte(char))
    end))
end

local function responseMessage(body, status)
    local value = noctalia.json.decode(body or "")
    if type(value) == "table" and type(value.message) == "string" and value.message ~= "" then
        return value.message
    end
    return string.format("HTTP %d", status)
end

local function readPassword(path)
    local raw, readError = noctalia.readFile(path)
    if raw == nil then
        return nil, { key = "errors.password_unreadable", subst = { detail = tostring(readError or "unknown error") } }
    end
    local password = string.match(raw, "^%s*(.-)%s*$")
    if password == "" then
        return nil, { key = "errors.password_empty" }
    end
    return password
end

function M.new(config)
    return setmetatable({ config = config, token = nil }, Client)
end

M.encode = encode

function Client:signIn(callback)
    local password, failure = readPassword(self.config.passwordFile)
    if password == nil then
        callback(false, failure)
        return
    end

    local body = noctalia.json.encode({ identity = self.config.email, password = password })
    if body == nil then
        callback(false, { key = "errors.encode" })
        return
    end

    local queued = noctalia.http({
        url = self.config.hub .. "/api/collections/users/auth-with-password",
        method = "POST",
        body = body,
        headers = { "Content-Type: application/json", "Accept: application/json" },
        allow_insecure_tls = self.config.insecure,
    }, function(response)
        if not response.ok then
            callback(false, { key = "errors.unreachable" })
            return
        end
        if response.status < 200 or response.status >= 300 then
            callback(false, { key = "errors.sign_in_failed", subst = { detail = responseMessage(response.body, response.status) } })
            return
        end
        local value = noctalia.json.decode(response.body)
        if type(value) ~= "table" or type(value.token) ~= "string" then
            callback(false, { key = "errors.no_token" })
            return
        end
        self.token = value.token
        callback(true)
    end)

    if not queued then
        callback(false, { key = "errors.unreachable" })
    end
end

function Client:ensureToken(callback)
    if self.token ~= nil then
        callback(true)
        return
    end
    self:signIn(callback)
end

function Client:send(path, callback)
    local queued = noctalia.http({
        url = self.config.hub .. path,
        headers = { "Accept: application/json", "Authorization: Bearer " .. self.token },
        allow_insecure_tls = self.config.insecure,
    }, callback)

    if not queued then
        callback({ ok = false })
    end
end

local TRANSPORT_RETRIES = 1

function Client:get(path, callback)
    local function attempt(transportRetries, authRetried)
        self:ensureToken(function(signedIn, failure)
            if not signedIn then
                callback(false, failure)
                return
            end
            self:send(path, function(response)
                if not response.ok then
                    if transportRetries > 0 then
                        attempt(transportRetries - 1, authRetried)
                        return
                    end
                    callback(false, { key = "errors.unreachable" })
                    return
                end
                if response.status == 401 and not authRetried then
                    self.token = nil
                    attempt(transportRetries, true)
                    return
                end
                if response.status < 200 or response.status >= 300 then
                    callback(false, { key = "errors.request_failed", subst = { detail = responseMessage(response.body, response.status) } })
                    return
                end
                local value = noctalia.json.decode(response.body)
                if type(value) ~= "table" then
                    callback(false, { key = "errors.bad_response" })
                    return
                end
                callback(true, value)
            end)
        end)
    end
    attempt(TRANSPORT_RETRIES, false)
end

function Client:getAll(path, callback)
    local items = {}
    local separator = string.find(path, "?", 1, true) and "&" or "?"

    local function fetchPage(page)
        local pagePath = string.format("%s%spage=%d&perPage=%d", path, separator, page, PAGE_SIZE)
        self:get(pagePath, function(ok, value)
            if not ok then
                callback(false, value)
                return
            end
            for _, item in ipairs(value.items or {}) do
                table.insert(items, item)
            end
            if (value.totalPages or page) > page then
                fetchPage(page + 1)
                return
            end
            callback(true, items)
        end)
    end

    fetchPage(1)
end

return M
