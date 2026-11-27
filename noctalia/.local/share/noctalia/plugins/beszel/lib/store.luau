--!nonstrict
-- Saves the monitoring flag and the last good snapshot in the plugin data directory.

local M = {}

local RUNNING_FILE = "monitoring.json"
local SNAPSHOT_FILE = "last.json"

M.SNAPSHOT_VERSION = 2

local function pathIn(directory, name)
    if directory == nil then
        return nil
    end
    return directory .. "/" .. name
end

local function readJson(directory, name)
    local path = pathIn(directory, name)
    if path == nil then
        return nil
    end
    local raw = noctalia.readFile(path)
    if raw == nil then
        return nil
    end
    local value = noctalia.json.decode(raw)
    if type(value) ~= "table" then
        return nil
    end
    return value
end

local function writeJson(directory, name, value)
    local path = pathIn(directory, name)
    if path == nil then
        return
    end
    local encoded = noctalia.json.encode(value)
    if encoded == nil then
        return
    end
    noctalia.writeFile(path, encoded)
end

function M.loadRunning(directory)
    local value = readJson(directory, RUNNING_FILE)
    return value ~= nil and value.running == true
end

function M.saveRunning(directory, running)
    writeJson(directory, RUNNING_FILE, { running = running })
end

-- Snapshots from an older layout are ignored rather than rendered partly.
function M.loadSnapshot(directory)
    local value = readJson(directory, SNAPSHOT_FILE)
    if value == nil or value.version ~= M.SNAPSHOT_VERSION or type(value.systems) ~= "table" then
        return nil
    end
    return value
end

function M.saveSnapshot(directory, snapshot)
    writeJson(directory, SNAPSHOT_FILE, snapshot)
end

return M
