--!nonstrict
-- Builders shared by the panel views. ctx carries the format, palette and
-- translate helpers so this module needs no requires of its own.

local M = {}

function M.meter(ctx, key, label, value)
    local number = tonumber(value)
    return ui.column({ key = key, gap = 3, flexGrow = 1, minWidth = 100 }, {
        ui.row({ justify = "space_between", align = "center" }, {
            ui.label({ text = label, fontSize = 10, color = "on_surface_variant" }),
            ui.label({ text = ctx.F.percent(value), fontSize = 10, fontWeight = "bold" }),
        }),
        ui.progress({ progress = (number or 0) / 100, fill = ctx.P.load(number), height = 5, flexGrow = 1 }),
    })
end

function M.kv(label, value)
    return ui.row({ gap = 12, align = "center" }, {
        ui.label({ text = label, fontSize = 11, color = "on_surface_variant", width = 170 }),
        ui.label({ text = value, fontSize = 11, fontWeight = "bold", flexGrow = 1, maxLines = 2 }),
    })
end

function M.section(text)
    return ui.label({ text = text, fontSize = 11, fontWeight = "bold", color = "on_surface_variant" })
end

function M.card(key, children)
    return ui.column({ key = key, gap = 8, padding = 12, fill = "surface_container", radius = 8 }, children)
end

function M.empty(key, text)
    return ui.column({ key = key, padding = 12 }, {
        ui.label({ text = text, fontSize = 12, color = "on_surface_variant" }),
    })
end

function M.trend(key, title, current, values, color)
    local graph
    if #values > 1 then
        graph = ui.graph({ key = key .. "-graph", values = values, color = color, lineWidth = 2, fillOpacity = 0.15, height = 56, flexGrow = 1 })
    else
        graph = ui.label({ text = "–", fontSize = 11, color = "on_surface_variant" })
    end
    return M.card(key, {
        ui.row({ justify = "space_between", align = "center" }, {
            M.section(title),
            ui.label({ text = current, fontSize = 11, fontWeight = "bold" }),
        }),
        graph,
    })
end

return M
