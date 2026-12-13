-- MIDEN 像素资产绘制库（Aseprite Lua）
-- 坐标 0 基；颜色 Color{r,g,b,a}；RGBA 打包为 (r<<24)|(g<<16)|(b<<8)|a
local M = {}

-- 默认色板：纸墨灯（主强调琥珀、次强调青黛，语义红绿只用于反馈）
function M.makePalette(p)
  local C = {}
  for k, v in pairs(p) do C[k] = Color{r = v[1], g = v[2], b = v[3], a = v[4] or 255} end
  return C
end

M.PALETTES = {
  -- 旧方案：紫晶石板
  amethyst = {
    outline = {20,21,28}, dark = {58,59,71}, mid = {107,111,133}, light = {201,204,221},
    paper = {250,247,240}, paperDim = {222,218,208}, accent = {197,165,220}, accentDeep = {140,105,170},
    gold = {218,182,127}, goldDeep = {166,130,78}, green = {123,176,107}, greenDeep = {74,116,66},
    blue = {90,143,196}, blueDeep = {54,92,140}, red = {201,97,106}, redDeep = {140,58,70},
    ember = {232,161,92}, wood = {169,116,74}, woodDeep = {110,74,48},
    stone = {138,143,156}, stoneDeep = {96,100,112}, snow = {232,236,242}, sand = {216,195,142},
    jade = {126,190,160}, jadeDeep = {78,136,112},
  },
  -- 纸墨灯：暖纸、墨线、琥珀灯、青黛次强调
  paperInk = {
    outline = {26,24,20}, dark = {58,54,46}, mid = {110,102,92}, light = {201,194,180},
    paper = {247,243,232}, paperDim = {221,213,196}, accent = {224,164,88}, accentDeep = {169,116,47},
    gold = {214,178,120}, goldDeep = {156,118,70}, green = {127,163,106}, greenDeep = {78,107,66},
    blue = {127,179,200}, blueDeep = {78,122,140}, red = {192,91,77}, redDeep = {134,58,48},
    ember = {232,161,92}, wood = {169,116,74}, woodDeep = {110,74,48},
    stone = {154,148,138}, stoneDeep = {106,101,92}, snow = {232,236,242}, sand = {216,195,142},
    jade = {126,190,160}, jadeDeep = {78,136,112},
  },
  -- 青黛墨：冷墨、宣纸、青黛主强调、朱砂点缀
  inkBlue = {
    outline = {20,24,30}, dark = {52,58,68}, mid = {100,108,120}, light = {196,202,212},
    paper = {244,246,248}, paperDim = {214,218,224}, accent = {127,179,200}, accentDeep = {78,122,140},
    gold = {214,178,120}, goldDeep = {156,118,70}, green = {127,163,106}, greenDeep = {78,107,66},
    blue = {127,179,200}, blueDeep = {78,122,140}, red = {192,91,77}, redDeep = {134,58,48},
    ember = {232,161,92}, wood = {169,116,74}, woodDeep = {110,74,48},
    stone = {154,148,138}, stoneDeep = {106,101,92}, snow = {232,236,242}, sand = {216,195,142},
    jade = {126,190,160}, jadeDeep = {78,136,112},
  },
}

M.C = M.makePalette(M.PALETTES.paperInk)

local function rgba(c)
  local v = tonumber(c)
  return math.floor(v / 16777216) % 256, math.floor(v / 65536) % 256,
         math.floor(v / 256) % 256, v % 256
end
M.rgba = rgba

function M.put(img, x, y, c)
  if x >= 0 and y >= 0 and x < img.width and y < img.height then img:putPixel(x, y, c) end
end

function M.rect(img, x0, y0, x1, y1, c)
  for y = y0, y1 do for x = x0, x1 do M.put(img, x, y, c) end end
end

function M.line(img, x0, y0, x1, y1, c)
  local dx, dy = math.abs(x1 - x0), math.abs(y1 - y0)
  local sx = x0 < x1 and 1 or -1
  local sy = y0 < y1 and 1 or -1
  local err = dx - dy
  while true do
    M.put(img, x0, y0, c)
    if x0 == x1 and y0 == y1 then break end
    local e2 = 2 * err
    if e2 > -dy then err = err - dy; x0 = x0 + sx end
    if e2 < dx then err = err + dx; y0 = y0 + sy end
  end
end

function M.disc(img, cx, cy, r, c)
  for y = cy - r, cy + r do for x = cx - r, cx + r do
    local dx, dy = x - cx, y - cy
    if dx * dx + dy * dy <= r * r + r * 0.4 then M.put(img, x, y, c) end
  end end
end

function M.rng(seed)
  local s = seed % 2147483647
  if s <= 0 then s = s + 2147483646 end
  return function(n)
    s = (s * 16807) % 2147483647
    if n then return s % n end
    return s / 2147483647
  end
end

function M.seedOf(str)
  local v = 0
  for i = 1, #str do v = (v * 131 + str:byte(i)) % 2147483647 end
  return v
end

local function alphaAt(img, x, y)
  if x < 0 or y < 0 or x >= img.width or y >= img.height then return 0 end
  return app.pixelColor.rgbaA(img:getPixel(x, y))
end

-- 选择性描边：左上受光侧用中间色，其余近黑
function M.outline(img, lightColor)
  local w, h = img.width, img.height
  local filled, a = {}, {}
  for y = 0, h - 1 do
    filled[y] = {}
    for x = 0, w - 1 do filled[y][x] = alphaAt(img, x, y) > 0 end
  end
  for y = 0, h - 1 do for x = 0, w - 1 do
    if filled[y][x] then
      local l = (x > 0 and filled[y][x - 1]) or false
      local r = (x < w - 1 and filled[y][x + 1]) or false
      local t = (y > 0 and filled[y - 1][x]) or false
      local b = (y < h - 1 and filled[y + 1][x]) or false
      if not (l and r and t and b) then
        if (not l) or (not t) then
          img:putPixel(x, y, lightColor or M.C.mid)
        else
          img:putPixel(x, y, M.C.outline)
        end
      end
    end
  end end
end

-- 圆角化：削掉外角（对角有填充才算外角，避免削断细线端点）
function M.round(img)
  local w, h = img.width, img.height
  local function filled(x, y)
    return alphaAt(img, x, y) > 0
  end
  local cuts = {}
  for y = 0, h - 1 do for x = 0, w - 1 do
    if filled(x, y) then
      local l, r, t, b = filled(x - 1, y), filled(x + 1, y), filled(x, y - 1), filled(x, y + 1)
      local corner =
        ((not l) and (not t) and filled(x - 1, y - 1)) or
        ((not r) and (not t) and filled(x + 1, y - 1)) or
        ((not l) and (not b) and filled(x - 1, y + 1)) or
        ((not r) and (not b) and filled(x + 1, y + 1))
      if corner then cuts[#cuts + 1] = { x, y } end
    end
  end end
  for _, p in ipairs(cuts) do img:putPixel(p[1], p[2], Color{r = 0, g = 0, b = 0, a = 0}) end
end

-- 底部接地暗面：每列最底 2 个主体像素压暗一档（保留黑描边与受光描边）
function M.bottomShade(img)
  local w, h = img.width, img.height
  local pc = app.pixelColor
  local dr, dg, db = M.C.dark.red, M.C.dark.green, M.C.dark.blue
  for x = 0, w - 1 do
    local seen = 0
    for y = h - 1, 0, -1 do
      local v = img:getPixel(x, y)
      local a = pc.rgbaA(v)
      if a > 0 then
        local r, g, b = pc.rgbaR(v), pc.rgbaG(v), pc.rgbaB(v)
        local isEdge = (r == M.C.outline.red and g == M.C.outline.green and b == M.C.outline.blue)
          or (r == M.C.mid.red and g == M.C.mid.green and b == M.C.mid.blue)
        if not isEdge and seen < 2 then
          img:putPixel(x, y, pc.rgba(
            math.floor(r * 0.8 + dr * 0.2),
            math.floor(g * 0.8 + dg * 0.2),
            math.floor(b * 0.8 + db * 0.2), 255))
          seen = seen + 1
        end
      end
    end
  end
end

function M.save(name, img, outDir, pngDir)
  local sprite = Sprite(img.width, img.height)
  local layer = sprite:newLayer()
  layer.name = "BASE"
  sprite:newCel(layer, 1, img)
  sprite:saveAs(outDir .. name .. ".aseprite")
  img:saveAs(pngDir .. name .. ".png")
end

function M.save4x(name, img, pngDir)
  local big = Image(img.width * 4, img.height * 4)
  for y = 0, img.height - 1 do for x = 0, img.width - 1 do
    local c = img:getPixel(x, y)
    for dy = 0, 3 do for dx = 0, 3 do big:putPixel(x * 4 + dx, y * 4 + dy, c) end end
  end end
  big:saveAs(pngDir .. name .. "_x4.png")
end

function M.finish(name, img, outDir, pngDir)
  M.round(img)
  M.outline(img, M.C.mid)
  M.bottomShade(img)
  M.save(name, img, outDir, pngDir)
end

return M
