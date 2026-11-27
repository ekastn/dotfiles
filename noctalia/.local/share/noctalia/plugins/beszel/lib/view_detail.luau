--!nonstrict
-- Per-system detail view with tabs for overview, disks, network, containers
-- and services.

local M = {}

local TAB_NAMES = { "overview", "disks", "network", "containers", "services" }

local function orDash(ctx, value)
    return ctx.F.orDash(value)
end

local function loadingCard(ctx, key)
    return ctx.U.card(key, { ctx.U.empty(key .. "-text", ctx.tr("detail.loading")) })
end

local function kvCard(ctx, key, title, entries)
    local children = { ctx.U.section(title) }
    for _, entry in ipairs(entries) do
        table.insert(children, ctx.U.kv(entry[1], entry[2]))
    end
    return ctx.U.card(key, children)
end

local function scaled(values, divisor)
    local out = {}
    for index, value in ipairs(values) do
        out[index] = math.max(0, math.min(1, value / divisor))
    end
    return out
end

local function relativeTo(values)
    local peak = 0
    for _, value in ipairs(values) do
        peak = math.max(peak, value)
    end
    local out = {}
    for index, value in ipairs(values) do
        out[index] = peak > 0 and value / peak or 0
    end
    return out
end

local function lastValue(values)
    return values[#values] or 0
end

local function swapPercent(swap)
    if swap.total == nil or swap.total == 0 or swap.used == nil then
        return nil
    end
    return swap.used / swap.total * 100
end

local function meterRow(ctx, system)
    local stats = system.stats
    return ctx.U.card("live", {
        ctx.U.section(ctx.tr("detail.section_live")),
        ui.row({ gap = 12, align = "center" }, {
            ctx.U.meter(ctx, "detail-cpu", ctx.tr("detail.cpu"), system.cpu),
            ctx.U.meter(ctx, "detail-ram", ctx.tr("detail.ram"), system.memory),
            ctx.U.meter(ctx, "detail-disk", ctx.tr("detail.disk"), system.disk),
            ctx.U.meter(ctx, "detail-swap", ctx.tr("detail.swap"), swapPercent(stats.swap)),
        }),
    })
end

local CORES_PER_ROW = 4

local function coreMeterRows(ctx, coreValues)
    local rows = {}
    local current = {}
    for index, value in ipairs(coreValues) do
        table.insert(current, ctx.U.meter(ctx, "core-" .. index, ctx.tr("detail.core", { index = index - 1 }), value))
        if #current == CORES_PER_ROW then
            table.insert(rows, ui.row({ key = "core-row-" .. index, gap = 12, align = "center" }, current))
            current = {}
        end
    end
    if #current > 0 then
        table.insert(rows, ui.row({ key = "core-row-last", gap = 12, align = "center" }, current))
    end
    return rows
end

local function overviewTab(ctx, system)
    local details = system.details
    local stats = system.stats
    local load = system.load
    local loadText = string.format("%s · %s · %s", ctx.F.load(load[1]), ctx.F.load(load[2]), ctx.F.load(load[3]))
    local coresText = details.cores and ctx.tr("detail.cores_value", { cores = details.cores, threads = orDash(ctx, details.threads) }) or "–"
    local connection = ctx.tr("connections." .. (system.connection or "unknown"))

    local identity = kvCard(ctx, "identity", ctx.tr("detail.section_identity"), {
        { ctx.tr("detail.hostname"), orDash(ctx, details.hostname) },
        { ctx.tr("detail.os"), orDash(ctx, details.os) },
        { ctx.tr("detail.kernel"), orDash(ctx, details.kernel) },
        { ctx.tr("detail.cpu_model"), orDash(ctx, details.cpuModel) },
        { ctx.tr("detail.cores"), coresText },
        { ctx.tr("detail.memory"), ctx.F.bytes(details.memoryBytes) },
        { ctx.tr("detail.agent"), orDash(ctx, system.agentVersion) },
        { ctx.tr("detail.connection"), connection },
        { ctx.tr("detail.last_seen"), ctx.F.utcMinute(system.updated) },
    })

    local status = kvCard(ctx, "status", ctx.tr("detail.section_status"), {
        { ctx.tr("detail.temperature"), ctx.F.temperature(system.temperature) },
        { ctx.tr("detail.load"), loadText },
        { ctx.tr("detail.uptime"), ctx.F.uptime(system.uptime) },
        { ctx.tr("detail.containers"), system.loaded.containers and tostring(#system.containers) or ctx.tr("detail.loading") },
        { ctx.tr("detail.services"), ctx.tr("detail.services_value", { total = system.services.total, failed = system.services.failed }) },
        { ctx.tr("detail.updates"), ctx.tr("detail.updates_value", { total = system.updates.total, security = orDash(ctx, system.updates.security) }) },
        { ctx.tr("detail.battery"), system.battery and ctx.F.percent(system.battery.percent) or "–" },
        { ctx.tr("detail.wifi"), system.wifi and (orDash(ctx, system.wifi.ssid) .. " · " .. orDash(ctx, system.wifi.dbm) .. " dBm") or "–" },
        { ctx.tr("detail.journal"), system.journal and ctx.tr("detail.yes") or ctx.tr("detail.no") },
    })

    local children = { meterRow(ctx, system), identity, status }
    if not system.loaded.history then
        table.insert(children, loadingCard(ctx, "trends-loading"))
        return children
    end

    local cpuValues = scaled(system.history.cpu, 100)
    local memoryValues = scaled(system.history.memory, 100)
    local networkValues = relativeTo(system.history.network)
    table.insert(children, ui.column({ key = "trends", gap = 8 }, {
        ctx.U.section(ctx.tr("detail.section_trends")),
        ctx.U.trend("trend-cpu", ctx.tr("detail.trend_cpu"), ctx.F.percent(system.cpu), cpuValues, ctx.P.cpu),
        ctx.U.trend("trend-ram", ctx.tr("detail.trend_ram"), ctx.F.percent(system.memory), memoryValues, ctx.P.memory),
        ctx.U.trend("trend-network", ctx.tr("detail.trend_network"), ctx.F.rate(lastValue(system.history.network)), networkValues, ctx.P.network),
    }))

    local coreRows = coreMeterRows(ctx, stats.cores)
    if #coreRows > 0 then
        table.insert(children, ctx.U.card("cores", { ctx.U.section(ctx.tr("detail.section_cores")), table.unpack(coreRows) }))
    end
    return children
end

local function disksTab(ctx, system)
    if not system.loaded.history then
        return { loadingCard(ctx, "disks-loading") }
    end
    local disk = system.stats.disk
    return {
        ctx.U.card("disk-usage", {
            ctx.U.section(ctx.tr("detail.section_disk_io")),
            ctx.U.meter(ctx, "disk-usage-meter", ctx.tr("detail.disk"), system.disk),
            ctx.U.kv(ctx.tr("detail.disk_read"), ctx.F.rate(disk.read)),
            ctx.U.kv(ctx.tr("detail.disk_write"), ctx.F.rate(disk.write)),
            ctx.U.kv(ctx.tr("detail.disk_utilisation"), ctx.F.percent(disk.utilisation)),
            ctx.U.kv(ctx.tr("detail.disk_read_latency"), ctx.F.milliseconds(disk.readLatency)),
            ctx.U.kv(ctx.tr("detail.disk_write_latency"), ctx.F.milliseconds(disk.writeLatency)),
            ctx.U.kv(ctx.tr("detail.disk_total_read"), ctx.F.bytes(disk.totalRead)),
            ctx.U.kv(ctx.tr("detail.disk_total_written"), ctx.F.bytes(disk.totalWritten)),
        }),
    }
end

local function networkTab(ctx, system)
    if not system.loaded.history then
        return { loadingCard(ctx, "network-loading") }
    end
    local children = { ctx.U.section(ctx.tr("detail.section_interfaces")) }
    for _, interface in ipairs(system.stats.interfaces) do
        table.insert(children, kvCard(ctx, "iface-" .. interface.name, interface.name, {
            { ctx.tr("detail.upload"), ctx.F.rate(interface.upload) },
            { ctx.tr("detail.download"), ctx.F.rate(interface.download) },
            { ctx.tr("detail.total_sent"), ctx.F.bytes(interface.totalSent) },
            { ctx.tr("detail.total_received"), ctx.F.bytes(interface.totalReceived) },
        }))
    end
    if #system.stats.interfaces == 0 then
        table.insert(children, ctx.U.empty("no-interfaces", ctx.tr("detail.no_interfaces")))
    end
    return children
end

local FIRST_COLUMN_GROW = 1
local DATA_COLUMN_WIDTH = 90

local function columnProps(index)
    if index == 1 then
        return { flexGrow = FIRST_COLUMN_GROW }
    end
    return { width = DATA_COLUMN_WIDTH }
end

local function tableHeader(ctx, labels)
    local cells = {}
    for index, label in ipairs(labels) do
        local props = columnProps(index)
        props.text = ctx.tr(label)
        props.fontSize = 10
        props.color = "on_surface_variant"
        table.insert(cells, ui.label(props))
    end
    return ui.row({ gap = 12, align = "center", paddingH = 10 }, cells)
end

local function tableCell(text, isFirstColumn, color)
    local props
    if isFirstColumn then
        props = { flexGrow = FIRST_COLUMN_GROW }
    else
        props = { width = DATA_COLUMN_WIDTH }
    end
    props.text = text
    props.fontSize = 11
    props.color = color or "on_surface"
    props.maxLines = 1
    return ui.label(props)
end

local function containersTab(ctx, system)
    if not system.loaded.containers then
        return { loadingCard(ctx, "containers-loading") }
    end
    local rows = { tableHeader(ctx, { "detail.name", "detail.cpu", "detail.memory", "detail.sent", "detail.received" }) }
    for _, container in ipairs(system.containers) do
        table.insert(rows, ui.row({ key = "ct-" .. container.name, gap = 12, align = "center", paddingH = 10, paddingV = 6, radius = 6 }, {
            tableCell(container.name, 1),
            tableCell(ctx.F.percent(container.cpu), 0),
            tableCell(ctx.F.megabytes(container.memoryMb), 0),
            tableCell(ctx.F.bytes(container.sent), 0),
            tableCell(ctx.F.bytes(container.received), 0),
        }))
    end
    if #system.containers == 0 then
        table.insert(rows, ctx.U.empty("no-containers", ctx.tr("detail.containers_empty")))
    end
    return { ctx.U.card("containers", rows) }
end

local function servicesTab(ctx, system)
    if not system.loaded.services then
        return { loadingCard(ctx, "services-loading") }
    end
    local rows = { tableHeader(ctx, { "detail.name", "detail.state", "detail.sub_state", "detail.cpu", "detail.memory" }) }
    for _, service in ipairs(system.serviceList) do
        local color = service.state == "failed" and ctx.P.down or nil
        table.insert(rows, ui.row({ key = "svc-" .. service.name, gap = 12, align = "center", paddingH = 10, paddingV = 6, radius = 6 }, {
            tableCell(service.name, 1, color),
            tableCell(ctx.tr("states." .. service.state), 0, color),
            tableCell(ctx.tr("subs." .. service.sub), 0),
            tableCell(ctx.F.percent(service.cpu), 0),
            tableCell(ctx.F.bytes(service.memory), 0),
        }))
    end
    if #system.serviceList == 0 then
        table.insert(rows, ctx.U.empty("no-services", ctx.tr("detail.services_empty")))
    end
    return { ctx.U.card("services", rows) }
end

local TAB_BUILDERS = {
    overview = overviewTab,
    disks = disksTab,
    network = networkTab,
    containers = containersTab,
    services = servicesTab,
}

local function tabBar(ctx, active, onTab)
    local buttons = {}
    for _, name in ipairs(TAB_NAMES) do
        table.insert(buttons, ui.button({
            key = "tab-" .. name,
            text = ctx.tr("detail.tabs." .. name),
            variant = "ghost",
            controlSize = "sm",
            selected = name == active,
            onClick = function()
                onTab(name)
            end,
        }))
    end
    return ui.row({ gap = 4, align = "center" }, buttons)
end

function M.build(ctx, model)
    local body = TAB_BUILDERS[model.tab](ctx, model.system)
    return ui.column({ key = "detail", gap = 10, flexGrow = 1 }, {
        tabBar(ctx, model.tab, model.onTab),
        ui.scroll({ key = "detail-body", flexGrow = 1, gap = 10 }, body),
    })
end

return M
