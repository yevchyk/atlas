-- osm2pgsql flex style for Atlas.
-- Imports only what the game needs from OpenStreetMap: areas (terrain, forbidden zones),
-- lines (roads, railways, rivers) and a few kinds of points (peaks, places, landmarks).
-- Tags are kept as jsonb; how tags map to terrain lives in content/world/terrain.json, not here.
-- Run through `pnpm --filter @atlas/server world:import <file.osm.pbf>`.

local tables = {}

tables.areas = osm2pgsql.define_table({
    name = 'osm_areas',
    -- Area ids: positive for ways, negative for multipolygon relations.
    ids = { type = 'area', id_column = 'osm_id' },
    columns = {
        { column = 'tags', type = 'jsonb', not_null = true },
        { column = 'geom', type = 'multipolygon', projection = 4326, not_null = true },
    },
})

tables.lines = osm2pgsql.define_table({
    name = 'osm_lines',
    ids = { type = 'way', id_column = 'osm_id' },
    columns = {
        { column = 'tags', type = 'jsonb', not_null = true },
        { column = 'geom', type = 'linestring', projection = 4326, not_null = true },
    },
})

tables.points = osm2pgsql.define_table({
    name = 'osm_points',
    ids = { type = 'node', id_column = 'osm_id' },
    columns = {
        { column = 'tags', type = 'jsonb', not_null = true },
        { column = 'geom', type = 'point', projection = 4326, not_null = true },
    },
})

-- Keys copied into the tags column. Everything else is dropped to keep the import small.
local kept_keys = {
    landuse = true, natural = true, leisure = true, amenity = true, military = true,
    water = true, waterway = true, highway = true, railway = true, place = true,
    tourism = true, historic = true, aeroway = true, access = true, wetland = true,
    name = true, ['name:uk'] = true, wikidata = true,
}

-- A closed way with one of these keys is an area (unless area=no).
local area_keys = {
    landuse = true, natural = true, leisure = true, amenity = true, military = true,
    water = true, place = true, tourism = true, historic = true, aeroway = true,
}

-- natural=* values that are lines even when the way happens to be closed.
local linear_natural = { coastline = true, tree_row = true, cliff = true, ridge = true, arete = true }

local point_natural = {
    peak = true, volcano = true, saddle = true, spring = true, cave_entrance = true, rock = true, stone = true,
}

local function keep(tags)
    local kept = {}
    local any = false
    for key, value in pairs(tags) do
        if kept_keys[key] then
            kept[key] = value
            any = true
        end
    end
    return any and kept or nil
end

local function is_area(object)
    local tags = object.tags
    if tags.area == 'no' then return false end
    if tags.area == 'yes' then return true end
    if tags.waterway == 'riverbank' or tags.waterway == 'dock' then return true end
    if tags.natural and linear_natural[tags.natural] then return false end
    for key in pairs(area_keys) do
        if tags[key] then return true end
    end
    return false
end

local function is_line(tags)
    return tags.highway or tags.railway or tags.waterway or (tags.natural and linear_natural[tags.natural])
end

function osm2pgsql.process_node(object)
    local tags = object.tags
    local wanted = (tags.natural and point_natural[tags.natural]) or tags.place or tags.tourism
        or tags.historic or tags.military
    if not wanted then return end
    local kept = keep(tags)
    if kept then tables.points:insert({ tags = kept, geom = object:as_point() }) end
end

function osm2pgsql.process_way(object)
    local kept = keep(object.tags)
    if not kept then return end
    if object.is_closed and is_area(object) then
        tables.areas:insert({ tags = kept, geom = object:as_multipolygon() })
    elseif is_line(object.tags) then
        tables.lines:insert({ tags = kept, geom = object:as_linestring() })
    end
end

function osm2pgsql.process_relation(object)
    if object.tags.type ~= 'multipolygon' or not is_area(object) then return end
    local kept = keep(object.tags)
    if kept then tables.areas:insert({ tags = kept, geom = object:as_multipolygon() }) end
end
