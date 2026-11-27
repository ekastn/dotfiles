--!nonstrict
-- System list: one row per system with its meters and attention badges.

local M = {}

local function metaLine(ctx, system)
    local parts = {}
    if system.details.os then
        table.insert(parts, system.details.os)
    end
    if system.details.cores then
        table.insert(parts, ctx.tr("row.cores", { count = system.details.cores }))
    end
    if system.uptime then
        table.insert(parts, ctx.tr("row.uptime", { value = ctx.F.uptime(system.uptime) }))
    end
    if system.load[1] then
        table.insert(parts, ctx.tr("row.load", { value = ctx.F.load(system.load[1]) }))
    end
    if #parts == 0 then
        return "–"
    end
    return table.concat(parts, " · ")
end

local function badge(text, color)
    return ui.label({ text = text, fontSize = 10, fontWeight = "bold", color = color })
end

local function attentionBadges(ctx, system)
    local badges = {}
    if ctx.S.isHighDisk(system) then
        table.insert(badges, badge(ctx.tr("row.disk_high", { value = ctx.F.percent(system.disk) }), ctx.P.attention))
    end
    if system.services.failed > 0 then
        table.insert(badges, badge(ctx.tr("row.failed_services", { count = system.services.failed }), ctx.P.down))
    end
    if system.updates.total > 0 then
        table.insert(badges, badge(ctx.tr("row.updates", { count = system.updates.total }), ctx.P.attention))
    end
    return badges
end

local function row(ctx, system, onOpen)
    local id = system.id
    local statusColor = ctx.P.status(system.status)
    return ui.row({
        key = "system-" .. id,
        gap = 12,
        align = "center",
        paddingH = 10,
        paddingV = 9,
        radius = 8,
        border = "outline_variant",
        borderWidth = 1,
        tooltip = ctx.tr("panel.open_detail"),
        onClick = onOpen,
    }, {
        ui.glyph({ key = "dot-" .. id, name = "circle-filled", size = 10, color = statusColor }),
        ui.column({ key = "info-" .. id, gap = 3, flexGrow = 1 }, {
            ui.row({ gap = 8, align = "center" }, {
                ui.label({ text = system.name, fontWeight = "bold", fontSize = 13 }),
                ui.label({ text = ctx.tr(ctx.S.statusKey(system.status)), fontSize = 10, fontWeight = "bold", color = statusColor }),
            }),
            ui.label({ text = metaLine(ctx, system), fontSize = 10, color = "on_surface_variant", maxLines = 1 }),
            ui.row({ gap = 8, align = "center" }, attentionBadges(ctx, system)),
        }),
        ui.row({ gap = 10, align = "center", width = 340 }, {
            ctx.U.meter(ctx, "cpu-" .. id, ctx.tr("detail.cpu"), system.cpu),
            ctx.U.meter(ctx, "ram-" .. id, ctx.tr("detail.ram"), system.memory),
            ctx.U.meter(ctx, "disk-" .. id, ctx.tr("detail.disk"), system.disk),
        }),
        ui.glyph({ name = "chevron-right", size = 14, color = "on_surface_variant" }),
    })
end

function M.build(ctx, model)
    local rows = {}
    for _, system in ipairs(model.systems) do
        if ctx.S.matches(system, model.filter) then
            table.insert(rows, row(ctx, system, function()
                model.onOpen(system.id)
            end))
        end
    end

    if #rows == 0 then
        local message = #model.systems == 0 and ctx.tr("panel.waiting_systems") or ctx.tr("panel.no_match")
        table.insert(rows, ctx.U.empty("empty", message))
    end

    return ui.scroll({ key = "systems", flexGrow = 1, gap = 6 }, rows)
end

return M
