-- MIDEN 全景背景 128x72
local root = app.fs.currentPath
local lib = dofile(app.fs.joinPath(root, "assets-src", "tools", "lib.lua"))
local C = lib.C
local OUT = app.fs.joinPath(root, "assets-src", "background") .. app.fs.pathSeparator
local PNG = app.fs.joinPath(root, "assets", "background") .. app.fs.pathSeparator
app.fs.makeDirectory(OUT); app.fs.makeDirectory(PNG)

local W, H = 128, 72
local img = Image(W, H)
local rnd = lib.rng(lib.seedOf("panorama"))

-- 夜空：四段渐变
local sky = {
  {0, 18, {26,28,42}}, {19, 34, {34,36,56}}, {35, 48, {44,46,72}}, {49, 55, {58,58,88}},
}
for _, band in ipairs(sky) do
  local c = band[3]
  for y = band[1], band[2] do for x = 0, W - 1 do
    local j = rnd(7) - 3
    lib.put(img, x, y, Color{r=c[1]+j, g=c[2]+j, b=c[3]+j, a=255})
  end end
end

-- 星
for _ = 1, 46 do
  local x, y = rnd(W), rnd(44)
  lib.put(img, x, y, (rnd(3) == 0) and C.light or C.mid)
end

-- 月
lib.disc(img, 104, 16, 7, C.paper)
lib.disc(img, 106, 15, 5, C.paperDim)
lib.put(img, 100, 13, C.light)

-- 远山（两层剪影）
local function ridge(baseY, amp, color, phase)
  for x = 0, W - 1 do
    local y = baseY - math.floor(amp * (0.5 + 0.5 * math.sin(x / 26 + phase)))
    for yy = y, 56 do lib.put(img, x, yy, color) end
  end
end
ridge(34, 10, Color{r=38,g=40,b=62,a=255}, 0.4)
ridge(44, 8, Color{r=30,g=32,b=52,a=255}, 1.7)

-- 地面
for y = 52, H - 1 do for x = 0, W - 1 do
  local j = rnd(5) - 2
  lib.put(img, x, y, Color{r=26+j, g=27+j, b=32+j, a=255})
end end
lib.rect(img, 0, 52, W - 1, 52, Color{r=34,g=36,b=46,a=255})

-- 小屋：墙体、屋顶、暖窗
lib.rect(img, 22, 46, 40, 56, C.woodDeep)
lib.rect(img, 22, 46, 40, 47, C.wood)
for i = 0, 8 do
  lib.rect(img, 22 + i, 46 - i, 40 - i, 46 - i, Color{r=60,g=46,b=42,a=255})
end
-- 暖窗
lib.rect(img, 27, 50, 30, 53, C.ember)
lib.put(img, 28, 51, C.paper)
lib.put(img, 29, 52, C.paper)
-- 窗框
lib.rect(img, 28, 50, 28, 53, C.woodDeep)
lib.rect(img, 27, 51, 30, 51, C.woodDeep)
-- 门
lib.rect(img, 34, 51, 36, 56, C.dark)

-- 前景：草簇与树影
for _ = 1, 30 do
  local x = rnd(W)
  local h = 2 + rnd(4)
  for i = 0, h do lib.put(img, x, H - 1 - i, Color{r=30,g=40,b=34,a=255}) end
end
for x = 60, W - 1 do
  local y = 58 + math.floor(3 * math.sin(x / 9))
  for yy = y, H - 1 do lib.put(img, x, yy, Color{r=22,g=28,b=26,a=255}) end
end

lib.save("panorama", img, OUT, PNG)
print("panorama saved " .. W .. "x" .. H)
