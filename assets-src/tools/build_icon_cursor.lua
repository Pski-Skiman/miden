-- MIDEN 应用图标（64/16）与专属鼠标指针（24x24）
local root = app.fs.currentPath
local lib = dofile(app.fs.joinPath(root, "assets-src", "tools", "lib.lua"))
local C = lib.C
local PREVIEW = app.fs.joinPath(root, "build", "asset-preview") .. app.fs.pathSeparator
app.fs.makeAllDirectories(PREVIEW)
local APP = app.fs.joinPath(root, "assets", "app") .. app.fs.pathSeparator
local UI = app.fs.joinPath(root, "assets", "ui") .. app.fs.pathSeparator
app.fs.makeDirectory(APP); app.fs.makeDirectory(UI)

local function cut_corner(img, x, y, sx, sy, n)
  for i = 0, n - 1 do for j = 0, n - 1 do
    if i + j < n - 1 then lib.put(img, x + sx * i, y + sy * j, Color{r=0,g=0,b=0,a=0}) end
  end end
end

-- 64x64 应用图标：纸底 + 灯 + 书
local app64 = Image(64, 64)
lib.rect(app64, 4, 4, 59, 59, C.paper)
cut_corner(app64, 4, 4, 1, 1, 6)
cut_corner(app64, 59, 4, -1, 1, 6)
cut_corner(app64, 4, 59, 1, -1, 6)
cut_corner(app64, 59, 59, -1, -1, 6)
-- 灯
lib.rect(app64, 31, 7, 32, 12, C.goldDeep)
lib.rect(app64, 25, 13, 38, 14, C.goldDeep)
lib.rect(app64, 23, 15, 40, 15, C.dark)
local rows = {
  {17, 28, 35}, {18, 27, 36}, {19, 26, 37}, {20, 26, 37},
  {21, 25, 38}, {22, 25, 38}, {23, 25, 38}, {24, 25, 38},
  {25, 25, 38}, {26, 25, 38}, {27, 25, 38}, {28, 25, 38},
  {29, 26, 37}, {30, 26, 37}, {31, 27, 36},
}
for _, r in ipairs(rows) do
  lib.rect(app64, r[2], r[1], r[3], r[1], C.paper)
  lib.put(app64, r[2], r[1], C.light)
  lib.put(app64, r[3], r[1], C.paperDim)
end
for _, y in ipairs({20, 25, 30}) do lib.rect(app64, 27, y, 36, y, C.paperDim) end
lib.rect(app64, 29, 22, 34, 28, C.ember)
lib.put(app64, 30, 22, C.paper); lib.put(app64, 33, 27, C.paper)
lib.rect(app64, 25, 32, 38, 33, C.goldDeep)
lib.rect(app64, 27, 34, 36, 34, C.dark)
-- 书
lib.rect(app64, 13, 40, 50, 55, C.paper)
lib.rect(app64, 13, 40, 17, 55, C.goldDeep)
lib.rect(app64, 13, 40, 14, 55, C.gold)
lib.rect(app64, 18, 41, 49, 54, C.accentDeep)
lib.rect(app64, 18, 41, 31, 54, C.accent)
lib.rect(app64, 18, 40, 49, 40, C.paper)
lib.rect(app64, 18, 55, 49, 55, C.paperDim)
lib.rect(app64, 37, 40, 39, 48, C.red)
lib.round(app64)
lib.outline(app64, C.mid)
app64:saveAs(APP.."icon-64.png")
app64:saveAs(PREVIEW.."app-icon-64.png")

-- 16x16 简版（ico 小尺寸专用）
local app16 = Image(16, 16)
lib.rect(app16, 1, 1, 14, 14, C.paper)
cut_corner(app16, 1, 1, 1, 1, 3)
cut_corner(app16, 14, 1, -1, 1, 3)
cut_corner(app16, 1, 14, 1, -1, 3)
cut_corner(app16, 14, 14, -1, -1, 3)
-- 灯
lib.rect(app16, 7, 1, 8, 2, C.goldDeep)
lib.rect(app16, 6, 3, 9, 3, C.goldDeep)
lib.rect(app16, 5, 4, 10, 4, C.dark)
lib.rect(app16, 5, 5, 10, 9, C.paper)
lib.rect(app16, 7, 6, 8, 8, C.ember)
lib.rect(app16, 5, 10, 10, 10, C.goldDeep)
-- 书
lib.rect(app16, 3, 11, 12, 14, C.paper)
lib.rect(app16, 3, 11, 4, 14, C.goldDeep)
lib.rect(app16, 5, 12, 11, 13, C.accentDeep)
lib.round(app16)
lib.outline(app16, C.mid)
app16:saveAs(APP.."icon-16.png")
app16:saveAs(PREVIEW.."app-icon-16.png")

-- 指针：24x24 像素地图（# 填充）
local function draw_map(img, rows, ox, oy, color)
  for y, row in ipairs(rows) do
    for x = 1, #row do
      if row:sub(x, x) == '#' then lib.put(img, ox + x - 1, oy + y - 1, color) end
    end
  end
end

local function white_ring(img)
  local w, h = img.width, img.height
  local fill = {}
  for y = 0, h - 1 do
    fill[y] = {}
    for x = 0, w - 1 do fill[y][x] = app.pixelColor.rgbaA(img:getPixel(x, y)) > 0 end
  end
  local add = {}
  for y = 0, h - 1 do for x = 0, w - 1 do
    if not fill[y][x] then
      local near = (x > 0 and fill[y][x - 1]) or (x < w - 1 and fill[y][x + 1])
                or (y > 0 and fill[y - 1][x]) or (y < h - 1 and fill[y + 1][x])
      if near then add[#add + 1] = { x, y } end
    end
  end end
  for _, p in ipairs(add) do img:putPixel(p[1], p[2], C.paper) end
end

local function cursor(name, rows, ox, oy, hotspot)
  local img = Image(24, 24)
  draw_map(img, rows, ox, oy, C.outline)
  white_ring(img)
  img:saveAs(UI..name..".png")
  img:saveAs(PREVIEW..name.."_x4.png")
  return img
end

local arrow = {
  "##.................",
  "###................",
  "####...............",
  "#####..............",
  "######.............",
  "#######............",
  "########...........",
  "#########..........",
  "##########.........",
  "###########........",
  "##########.........",
  "#####..####........",
  "####....###........",
  "###......##........",
  "##........#........",
}
local beam = {
  "...........",
  "...#####...",
  "....###....",
  ".....#.....",
  ".....#.....",
  ".....#.....",
  ".....#.....",
  ".....#.....",
  ".....#.....",
  ".....#.....",
  ".....#.....",
  "....###....",
  "...#####...",
  "...........",
}
local hand = {
  "......##........",
  ".....####.......",
  ".....####.......",
  ".....####.......",
  ".....####..##...",
  ".....####.####..",
  ".....##########.",
  ".....##########.",
  ".....##########.",
  ".....##########.",
  ".....##########.",
  "......#########.",
  "......########..",
  ".......######...",
}
cursor("cursor-arrow", arrow, 3, 2, {2, 1})
cursor("cursor-text", beam, 7, 5, {12, 11})
cursor("cursor-pointer", hand, 5, 2, {8, 1})
print("icon + cursors saved")
