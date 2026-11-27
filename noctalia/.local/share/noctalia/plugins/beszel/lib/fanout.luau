--!nonstrict
-- Runs async jobs one after another and collects their results. One request
-- in flight at a time keeps the hub and the Noctalia HTTP queue calm.

local M = {}

function M.series(jobs, onDone)
    local results = {}

    local function step(index)
        if index > #jobs then
            onDone(results)
            return
        end
        jobs[index](function(value)
            results[index] = value
            step(index + 1)
        end)
    end

    step(1)
end

return M
