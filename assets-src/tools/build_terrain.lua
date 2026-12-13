-- MIDEN 26 个 16x16 可平铺地形贴图 + 25 个 4 倍放大
local root = app.fs.currentPath
local lib = dofile(app.fs.joinPath(root, "assets-src", "tools", "lib.lua"))
local C = lib.C
local OUT = app.fs.joinPath(root, "assets-src", "terrain") .. app.fs.pathSeparator
local PNG = app.fs.joinPath(root, "assets", "terrain") .. app.fs.pathSeparator
app.fs.makeDirectory(OUT); app.fs.makeDirectory(PNG)

-- name -> {底色, 亮, 暗, 图案}
local T = {
  basalt       = { {43,40,48},   {62,58,68},   {30,28,36},   "speck" },
  coarse_soil  = { {122,91,62},  {148,114,82}, {98,72,48},   "pebble" },
  pine_floor   = { {63,82,54},   {84,104,70},  {46,62,40},   "tuft" },
  ember_moss   = { {140,43,58},  {174,64,76},  {106,32,44},  "speck" },
  deep_rock    = { {74,74,82},   {96,96,104},  {56,56,64},   "speck" },
  trail_top    = { {138,106,68}, {164,130,88}, {110,84,54},  "speck" },
  turf_top     = { {111,154,74}, {136,180,94}, {86,122,58},  "tuft" },
  gravel       = { {125,122,114},{150,147,138},{100,98,92},  "pebble" },
  hill_grass   = { {107,143,90}, {130,168,110},{84,114,70},  "tuft" },
  ice          = { {159,201,230},{192,222,242},{128,170,204},"crack" },
  jungle_floor = { {76,107,50},  {98,130,68},  {58,84,38},   "tuft" },
  jungle_leaves= { {63,122,48},  {88,148,66},  {46,96,36},   "leaf" },
  moss_ground  = { {92,122,63},  {116,146,82}, {70,96,48},   "speck" },
  mud          = { {77,58,44},   {98,76,58},   {58,44,34},   "speck" },
  ash_rock     = { {110,43,43},  {138,60,58},  {84,32,32},   "streak" },
  oak_leaves   = { {79,122,53},  {102,146,70}, {60,96,40},   "leaf" },
  obsidian     = { {29,26,43},   {46,42,62},   {18,16,30},   "streak" },
  meadow_grass = { {122,168,85}, {148,194,106},{96,138,66},  "tuft" },
  plateau_stone= { {141,139,131},{166,164,154},{116,114,108},"speck" },
  sand         = { {220,208,162},{240,230,190},{196,182,138},"speck" },
  snow         = { {234,240,246},{252,254,255},{208,218,230},"speck" },
  ashen_sand   = { {90,70,54},   {112,90,72},  {72,54,42},   "speck" },
  spruce_leaves= { {47,90,58},   {68,112,76},  {32,70,42},   "leaf" },
  steppe_grass = { {154,168,96}, {178,192,118},{128,142,76}, "tuft" },
  stone        = { {138,143,156},{162,167,180},{112,116,128},"speck" },
  water        = { {59,110,168}, {84,140,198}, {44,88,140},  "wave" },
}

local function col(t) return Color{r=t[1], g=t[2], b=t[3], a=255} end

local function base_fill(img, base, rnd)
  for y = 0, 15 do for x = 0, 15 do
    local j = rnd(9) - 4
    lib.put(img, x, y, Color{r=math.max(0,math.min(255,base[1]+j)),
      g=math.max(0,math.min(255,base[2]+j)), b=math.max(0,math.min(255,base[3]+j)), a=255})
  end end
end

local function pattern(img, kind, rnd, light, dark)
  if kind == "speck" then
    for _ = 1, 14 do
      local x, y = rnd(16), rnd(16)
      lib.put(img, x, y, (rnd(2) == 0) and light or dark)
    end
  elseif kind == "pebble" then
    for _ = 1, 7 do
      local x, y = rnd(15), rnd(15)
      local c = (rnd(2) == 0) and light or dark
      lib.rect(img, x, y, x + 1, y + 1, c)
    end
  elseif kind == "tuft" then
    for _ = 1, 11 do
      local x, y = rnd(15), rnd(14) + 1
      lib.put(img, x, y, (rnd(2) == 0) and light or dark)
      lib.put(img, x, y + 1, dark)
    end
  elseif kind == "leaf" then
    for _ = 1, 12 do
      local x, y = rnd(14), rnd(14) + 1
      local c = (rnd(2) == 0) and light or dark
      lib.put(img, x, y, c); lib.put(img, x + 1, y, c)
      lib.put(img, x + 1, y + 1, dark)
    end
  elseif kind == "crack" then
    for _ = 1, 4 do
      local x, y = rnd(14) + 1, rnd(14) + 1
      for i = 0, 3 do lib.put(img, x + i, y + (i % 2), light) end
    end
  elseif kind == "streak" then
    for _ = 1, 6 do
      local x, y = rnd(13), rnd(16)
      local c = (rnd(2) == 0) and light or dark
      for i = 0, 2 do lib.put(img, x + i, y, c) end
    end
  elseif kind == "wave" then
    for x = 0, 15 do
      local y = 4 + math.floor(1.5 + 1.5 * math.sin(x / 16 * math.pi * 4))
      lib.put(img, x, y, light)
      lib.put(img, x, y + 1, dark)
      local y2 = 11 + math.floor(1.5 + 1.5 * math.sin(x / 16 * math.pi * 4 + 2))
      lib.put(img, x, y2, light)
    end
  end
end

local count = 0
for name, spec in pairs(T) do
  local img = Image(16, 16)
  local rnd = lib.rng(lib.seedOf("terrain/" .. name))
  base_fill(img, spec[1], rnd)
  pattern(img, spec[4], rnd, col(spec[2]), col(spec[3]))
  lib.save(name, img, OUT, PNG)
  if name ~= "meadow_grass" then lib.save4x(name, img, PNG) end
  count = count + 1
end
print("terrain: " .. count)
