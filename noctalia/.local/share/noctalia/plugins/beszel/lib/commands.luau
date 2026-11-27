--!nonstrict
-- Widget and panel send actions through one state key. Each nonce is a clock
-- reading, so senders agree on order without sharing a counter.

local M = {}

function M.sender(stateKey)
    local lastNonce = 0
    return function(action)
        lastNonce = math.max(math.floor(noctalia.nowMs()), lastNonce + 1)
        noctalia.state.set(stateKey, { nonce = lastNonce, action = action })
    end
end

function M.receiver(apply)
    local lastNonce = 0
    return function(command)
        if type(command) ~= "table" then
            return
        end
        local nonce = tonumber(command.nonce) or 0
        if nonce <= lastNonce then
            return
        end
        lastNonce = nonce
        apply(command.action)
    end
end

return M
