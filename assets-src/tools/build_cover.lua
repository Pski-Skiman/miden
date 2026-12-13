-- MIDEN 13 个 32x32 封面与装饰小图标
local root = app.fs.currentPath
local lib = dofile(app.fs.joinPath(root, "assets-src", "tools", "lib.lua"))
local C = lib.C
local W, H = 32, 32
local OUT = app.fs.joinPath(root, "assets-src", "cover") .. app.fs.pathSeparator
local PNG = app.fs.joinPath(root, "assets", "cover") .. app.fs.pathSeparator
app.fs.makeDirectory(OUT); app.fs.makeDirectory(PNG)

local function img32() return Image(W, H) end

-- 大书（写满 / 空白共用主体）
local function book_body(img, coverColor, coverLight, written)
  lib.rect(img, 5, 4, 27, 27, C.paper)          -- 页块
  lib.rect(img, 5, 4, 8, 28, C.goldDeep)        -- 书脊
  lib.rect(img, 5, 4, 6, 28, C.gold)
  lib.rect(img, 9, 5, 27, 27, coverColor)       -- 封面
  lib.rect(img, 9, 5, 18, 27, coverLight)       -- 左受光
  lib.rect(img, 9, 4, 27, 4, C.paper)           -- 顶部页边
  lib.rect(img, 9, 28, 27, 28, C.paperDim)      -- 底部页边
  lib.rect(img, 20, 4, 23, 12, C.red)           -- 书签
  if written then
    local lines = { {11, 24}, {11, 21}, {11, 25}, {11, 19}, {11, 23}, {11, 17} }
    for i, l in ipairs(lines) do
      lib.rect(img, l[1], 9 + (i - 1) * 3, l[2], 9 + (i - 1) * 3, C.paperDim)
    end
  else
    lib.rect(img, 12, 12, 24, 20, C.paper)      -- 空白页
    lib.rect(img, 12, 12, 24, 12, C.paperDim)
    lib.rect(img, 12, 12, 12, 20, C.paperDim)
  end
end

local function cover_written_book(img) book_body(img, C.accentDeep, C.accent, true) end
local function cover_writable_book(img) book_body(img, C.paperDim, C.paper, false) end
local function cover_book(img) book_body(img, C.accentDeep, C.accent, true) end

local function cover_bookshelf(img)
  lib.rect(img, 3, 3, 28, 28, C.woodDeep)
  lib.rect(img, 3, 3, 28, 5, C.wood)
  local shelves = { 8, 17, 26 }
  for _, y in ipairs(shelves) do
    lib.rect(img, 3, y, 28, y + 1, C.wood)
    lib.rect(img, 4, y + 2, 27, y + 7, C.dark)
  end
  -- 书脊
  local colors = { C.redDeep, C.blueDeep, C.greenDeep, C.accentDeep, C.goldDeep }
  local x = 5
  for i = 1, 5 do
    local h = 5 + (i % 2)
    lib.rect(img, x, shelves[1] + 2 + (5 - h), x + 2, shelves[1] + 6, colors[i])
    x = x + 4
    if i == 3 then x = x + 2 end
  end
  x = 5
  for i = 1, 4 do
    lib.rect(img, x, shelves[2] + 3, x + 3, shelves[2] + 6, colors[(i + 2) % 5 + 1])
    x = x + 6
  end
  for i = 1, 3 do
    lib.rect(img, 6 + i * 7, shelves[3] + 3, 10 + i * 7, shelves[3] + 6, colors[i])
  end
end

local function cover_plum_block(img)
  lib.rect(img, 2, 2, 29, 29, C.accentDeep)
  for y = 2, 29 do for x = 2, 29 do
    local d = math.abs(x - 15) + math.abs(y - 15)
    if d <= 6 then lib.put(img, x, y, C.accent)
    elseif d <= 10 then lib.put(img, x, y, C.accentDeep) end
  end end
  -- 菱形脉络
  for i = 0, 5 do
    lib.rect(img, 15 - i, 15 - (6 - i), 15 + i, 15 - (6 - i), C.light)
    lib.rect(img, 15 - i, 15 + (6 - i), 15 + i, 15 + (6 - i), C.accent)
  end
  lib.put(img, 15, 15, C.paper)
  -- 明暗边
  lib.rect(img, 2, 2, 29, 3, C.accent)
  lib.rect(img, 2, 28, 29, 29, C.outline)
end

local function cover_blossom_planks(img)
  lib.rect(img, 2, 2, 29, 29, C.wood)
  for y = 2, 29 do
    local row = math.floor((y - 2) / 7)
    for x = 2, 29 do
      local off = (row % 2) * 4
      if (x + off) % 8 == 0 then lib.put(img, x, y, C.woodDeep) end
    end
  end
  lib.rect(img, 2, 8, 29, 9, C.woodDeep)
  lib.rect(img, 2, 17, 29, 18, C.woodDeep)
  lib.rect(img, 2, 25, 29, 26, C.woodDeep)
  lib.disc(img, 22, 13, 2, C.woodDeep)
  lib.put(img, 21, 12, C.goldDeep); lib.put(img, 23, 14, C.goldDeep)
  -- 樱花瓣小点缀
  lib.put(img, 9, 5, C.accent); lib.put(img, 24, 21, C.accent)
end

local function cover_clock(img)
  lib.disc(img, 16, 16, 13, C.dark)
  lib.disc(img, 16, 16, 12, C.woodDeep)
  lib.disc(img, 16, 16, 10, C.paper)
  lib.rect(img, 16, 8, 16, 15, C.outline)
  lib.rect(img, 16, 16, 24, 16, C.outline)
  lib.put(img, 16, 16, C.red)
  for i = 0, 11 do
    local a = i / 12 * math.pi * 2
    lib.put(img, 16 + math.floor(math.sin(a) * 8 + 0.5), 16 - math.floor(math.cos(a) * 8 + 0.5), C.mid)
  end
end

local function cover_compass(img)
  lib.disc(img, 16, 16, 13, C.goldDeep)
  lib.disc(img, 16, 16, 12, C.stoneDeep)
  lib.disc(img, 16, 16, 10, C.paper)
  -- 指针
  lib.rect(img, 16, 7, 16, 15, C.red)
  lib.rect(img, 16, 17, 16, 24, C.blue)
  lib.put(img, 16, 16, C.gold)
  lib.put(img, 15, 9, C.paperDim); lib.put(img, 17, 22, C.stoneDeep)
  for _, p in ipairs({{16,4},{16,28},{4,16},{28,16}}) do lib.put(img, p[1], p[2], C.light) end
end

local function cover_jade(img)
  lib.disc(img, 16, 17, 11, C.jadeDeep)
  lib.disc(img, 16, 17, 10, C.jade)
  lib.disc(img, 16, 17, 4, C.paper)
  lib.disc(img, 16, 17, 3, C.woodDeep)
  -- 高光与绳
  lib.put(img, 11, 12, C.light); lib.put(img, 12, 11, C.paper)
  lib.rect(img, 15, 2, 16, 6, C.redDeep)
  lib.put(img, 14, 3, C.red); lib.put(img, 17, 3, C.red)
end

local function cover_ink_bottle(img)
  lib.rect(img, 20, 3, 24, 7, C.goldDeep)   -- 瓶塞
  lib.rect(img, 19, 7, 25, 8, C.gold)
  lib.rect(img, 8, 9, 26, 27, C.dark)       -- 瓶身
  lib.rect(img, 9, 10, 25, 26, C.mid)
  lib.rect(img, 10, 18, 24, 26, C.outline)  -- 墨
  lib.rect(img, 11, 11, 14, 16, C.light)    -- 高光
  lib.put(img, 12, 12, C.paper)
  lib.rect(img, 12, 20, 22, 20, C.blueDeep)
end

local function cover_quill(img)
  -- 羽杆
  lib.line(img, 25, 5, 8, 27, C.goldDeep)
  lib.line(img, 24, 6, 9, 26, C.gold)
  -- 羽枝
  for i = 0, 6 do
    local x = 22 - i * 2
    local y = 7 + i * 3
    lib.line(img, x, y, x - 6, y + 2, C.gold)
    lib.line(img, x, y + 1, x - 5, y + 4, C.goldDeep)
  end
  lib.put(img, 8, 28, C.dark)
  lib.put(img, 7, 28, C.dark)
  -- 墨滴
  lib.disc(img, 11, 28, 1, C.outline)
end

local function cover_map(img)
  lib.rect(img, 3, 6, 28, 25, C.paper)
  lib.rect(img, 11, 6, 11, 25, C.paperDim)
  lib.rect(img, 20, 6, 20, 25, C.paperDim)
  lib.line(img, 6, 21, 11, 15, C.red)
  lib.line(img, 11, 15, 17, 18, C.red)
  lib.line(img, 17, 18, 25, 11, C.red)
  lib.disc(img, 6, 21, 2, C.redDeep)
  lib.disc(img, 25, 11, 2, C.red)
  -- 罗盘玫瑰
  lib.disc(img, 25, 21, 4, C.stoneDeep)
  lib.put(img, 25, 21, C.gold)
  lib.line(img, 25, 18, 25, 24, C.red)
  lib.line(img, 22, 21, 28, 21, C.blue)
end

local function cover_name_tag(img)
  lib.rect(img, 4, 8, 27, 24, C.woodDeep)
  lib.rect(img, 5, 9, 26, 23, C.wood)
  lib.rect(img, 5, 9, 26, 10, C.gold)
  lib.put(img, 15, 9, C.outline); lib.put(img, 16, 9, C.outline)
  lib.rect(img, 9, 14, 22, 14, C.woodDeep)
  lib.rect(img, 9, 17, 20, 17, C.woodDeep)
  lib.rect(img, 9, 20, 16, 20, C.woodDeep)
  -- 绳
  lib.line(img, 8, 8, 12, 3, C.goldDeep)
  lib.line(img, 23, 8, 19, 3, C.goldDeep)
end

local jobs = {
  { "book", cover_book }, { "writable_book", cover_writable_book },
  { "written_book", cover_written_book }, { "bookshelf", cover_bookshelf },
  { "plum_block", cover_plum_block }, { "blossom_planks", cover_blossom_planks },
  { "clock", cover_clock }, { "compass", cover_compass }, { "jade", cover_jade },
  { "ink_bottle", cover_ink_bottle }, { "quill", cover_quill }, { "map", cover_map },
  { "name_tag", cover_name_tag },
}
for _, job in ipairs(jobs) do
  local img = img32()
  job[2](img)
  lib.finish(job[1], img, OUT, PNG)
end
print("covers: " .. #jobs)
