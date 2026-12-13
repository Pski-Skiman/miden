-- 三套色板对比样张：lantern / book / map / character
local root = app.fs.currentPath
local lib = dofile(app.fs.joinPath(root, "assets-src", "tools", "lib.lua"))
local PREVIEW = app.fs.joinPath(root, "build", "asset-preview") .. app.fs.pathSeparator
app.fs.makeAllDirectories(PREVIEW)

local function draw_lantern(img, C, L)
  L.put(img, 8, 0, C.mid)
  L.rect(img, 7, 1, 9, 1, C.goldDeep)
  L.put(img, 8, 2, C.goldDeep)
  L.rect(img, 6, 2, 10, 2, C.goldDeep)
  L.rect(img, 5, 3, 11, 3, C.dark)
  local rows = {{4,6,9},{5,5,10},{6,4,11},{7,4,11},{8,4,11},{9,4,11},{10,4,11},{11,5,10}}
  for _, r in ipairs(rows) do
    L.rect(img, r[2], r[1], r[3], r[1], C.paper)
    L.put(img, r[2], r[1], C.light)
    L.put(img, r[3], r[1], C.paperDim)
  end
  L.rect(img, 5, 6, 10, 6, C.paperDim)
  L.rect(img, 5, 9, 10, 9, C.paperDim)
  L.rect(img, 7, 7, 8, 8, C.ember)
  L.put(img, 7, 7, C.paper)
  L.rect(img, 4, 12, 11, 12, C.goldDeep)
  L.rect(img, 5, 13, 10, 13, C.dark)
  L.put(img, 8, 14, C.goldDeep)
end

local function draw_book(img, C, L)
  L.rect(img, 3, 3, 13, 12, C.paper)
  L.rect(img, 3, 3, 4, 13, C.goldDeep)
  L.rect(img, 3, 3, 3, 13, C.gold)
  L.rect(img, 5, 4, 12, 12, C.accentDeep)
  L.rect(img, 5, 4, 8, 12, C.accent)
  L.rect(img, 5, 3, 13, 3, C.paper)
  L.rect(img, 5, 13, 13, 13, C.paperDim)
  L.rect(img, 9, 3, 10, 6, C.red)
  L.rect(img, 6, 7, 9, 7, C.accentDeep)
end

local function draw_map(img, C, L)
  L.rect(img, 2, 3, 13, 12, C.paper)
  L.rect(img, 6, 3, 6, 12, C.paperDim)
  L.rect(img, 10, 3, 10, 12, C.paperDim)
  L.line(img, 4, 10, 6, 7, C.red)
  L.line(img, 6, 7, 9, 9, C.red)
  L.line(img, 9, 9, 12, 5, C.red)
  L.disc(img, 4, 10, 1, C.redDeep)
  L.disc(img, 12, 5, 1, C.red)
  L.rect(img, 3, 4, 4, 4, C.goldDeep)
end

local function draw_character(img, C, L)
  L.disc(img, 8, 5, 3, C.paperDim)
  L.rect(img, 5, 2, 11, 3, C.dark)
  L.rect(img, 5, 2, 5, 5, C.dark)
  L.rect(img, 11, 2, 11, 5, C.dark)
  L.put(img, 7, 5, C.outline)
  L.put(img, 9, 5, C.outline)
  L.rect(img, 5, 9, 10, 9, C.accentDeep)
  L.rect(img, 4, 10, 11, 12, C.accentDeep)
  L.rect(img, 4, 13, 11, 13, C.accent)
  L.rect(img, 7, 9, 8, 9, C.paperDim)
  L.rect(img, 4, 10, 4, 12, C.accent)
end

local palettes = {
  { "amethyst", lib.PALETTES.amethyst },
  { "paperInk", lib.PALETTES.paperInk },
  { "inkBlue", lib.PALETTES.inkBlue },
}
local draws = {
  { "lantern", draw_lantern }, { "book", draw_book },
  { "map", draw_map }, { "character", draw_character },
}

for _, pal in ipairs(palettes) do
  lib.C = lib.makePalette(pal[2])
  for _, d in ipairs(draws) do
    local img = Image(16, 16)
    d[2](img, lib.C, lib)
    lib.round(img)
    lib.outline(img, lib.C.mid)
    lib.bottomShade(img)
    img:saveAs(PREVIEW .. "pal_" .. pal[1] .. "_" .. d[1] .. ".png")
  end
end
print("palette samples done")
