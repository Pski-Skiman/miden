-- MIDEN 全套 16x16 界面图标（27 个）
local root = app.fs.currentPath
local lib = dofile(app.fs.joinPath(root, "assets-src", "tools", "lib.lua"))
local C = lib.C
local OUT = app.fs.joinPath(root, "assets-src", "ui") .. app.fs.pathSeparator
local PNG = app.fs.joinPath(root, "assets", "ui") .. app.fs.pathSeparator
app.fs.makeDirectory(OUT); app.fs.makeDirectory(PNG)

local function icon_lantern(img)
  lib.put(img, 8, 0, C.mid)
  lib.rect(img, 7, 1, 9, 1, C.goldDeep)
  lib.put(img, 8, 2, C.goldDeep)
  lib.rect(img, 6, 2, 10, 2, C.goldDeep)
  lib.rect(img, 5, 3, 11, 3, C.dark)
  local rows = {
    {4, 6, 9}, {5, 5, 10}, {6, 4, 11}, {7, 4, 11},
    {8, 4, 11}, {9, 4, 11}, {10, 4, 11}, {11, 5, 10},
  }
  for _, r in ipairs(rows) do
    lib.rect(img, r[2], r[1], r[3], r[1], C.paper)
    lib.put(img, r[2], r[1], C.light)
    lib.put(img, r[3], r[1], C.paperDim)
  end
  lib.rect(img, 5, 6, 10, 6, C.paperDim)
  lib.rect(img, 5, 9, 10, 9, C.paperDim)
  lib.rect(img, 7, 7, 8, 8, C.ember)
  lib.put(img, 7, 7, C.paper)
  lib.rect(img, 4, 12, 11, 12, C.goldDeep)
  lib.rect(img, 5, 13, 10, 13, C.dark)
  lib.put(img, 8, 14, C.goldDeep)
end

local function icon_book(img)
  lib.rect(img, 3, 3, 13, 12, C.paper)
  lib.rect(img, 3, 3, 4, 13, C.goldDeep)
  lib.rect(img, 3, 3, 3, 13, C.gold)
  lib.rect(img, 5, 4, 12, 12, C.accentDeep)
  lib.rect(img, 5, 4, 8, 12, C.accent)
  lib.rect(img, 5, 3, 13, 3, C.paper)
  lib.rect(img, 5, 13, 13, 13, C.paperDim)
  lib.rect(img, 9, 3, 10, 6, C.red)
  lib.rect(img, 6, 7, 9, 7, C.accentDeep)
end

local function icon_chapter(img)
  lib.rect(img, 3, 2, 12, 13, C.paper)
  -- 折角
  lib.rect(img, 9, 2, 12, 4, C.paperDim)
  lib.put(img, 9, 3, C.paper); lib.put(img, 9, 4, C.paper)
  -- 文字行
  lib.rect(img, 5, 6, 10, 6, C.mid)
  lib.rect(img, 5, 8, 10, 8, C.mid)
  lib.rect(img, 5, 10, 10, 10, C.mid)
  lib.rect(img, 5, 12, 8, 12, C.mid)
  -- 首行标题
  lib.rect(img, 5, 4, 8, 4, C.dark)
end

local function icon_character(img)
  lib.disc(img, 8, 5, 3, C.paperDim)
  lib.rect(img, 5, 2, 11, 3, C.dark)
  lib.rect(img, 5, 2, 5, 5, C.dark)
  lib.rect(img, 11, 2, 11, 5, C.dark)
  lib.put(img, 7, 5, C.outline)
  lib.put(img, 9, 5, C.outline)
  lib.rect(img, 5, 9, 10, 9, C.accentDeep)
  lib.rect(img, 4, 10, 11, 12, C.accentDeep)
  lib.rect(img, 4, 13, 11, 13, C.accent)
  lib.rect(img, 7, 9, 8, 9, C.paperDim)
  lib.rect(img, 4, 10, 4, 12, C.accent)
end

local function icon_tag(img)
  lib.put(img, 8, 0, C.mid)
  lib.rect(img, 7, 1, 9, 1, C.mid)
  lib.rect(img, 3, 4, 12, 12, C.gold)
  lib.rect(img, 3, 4, 12, 4, C.goldDeep)
  lib.rect(img, 4, 11, 11, 12, C.goldDeep)
  -- 孔
  lib.put(img, 7, 4, C.outline); lib.put(img, 8, 4, C.outline)
  -- 字
  lib.rect(img, 5, 6, 10, 6, C.goldDeep)
  lib.rect(img, 5, 8, 9, 8, C.goldDeep)
  lib.rect(img, 5, 10, 8, 10, C.goldDeep)
end

local function icon_map(img)
  lib.rect(img, 2, 3, 13, 12, C.paper)
  lib.rect(img, 6, 3, 6, 12, C.paperDim)
  lib.rect(img, 10, 3, 10, 12, C.paperDim)
  lib.line(img, 4, 10, 6, 7, C.red)
  lib.line(img, 6, 7, 9, 9, C.red)
  lib.line(img, 9, 9, 12, 5, C.red)
  lib.disc(img, 4, 10, 1, C.redDeep)
  lib.disc(img, 12, 5, 1, C.red)
  lib.rect(img, 3, 4, 4, 4, C.goldDeep)
end

local function icon_compass(img)
  lib.disc(img, 8, 8, 6, C.stoneDeep)
  lib.disc(img, 8, 8, 4, C.paper)
  -- 北红南蓝
  lib.rect(img, 8, 4, 8, 7, C.red)
  lib.rect(img, 8, 9, 8, 12, C.blue)
  lib.put(img, 8, 8, C.gold)
  -- 刻度
  for _, p in ipairs({{8,2},{8,14},{2,8},{14,8}}) do lib.put(img, p[1], p[2], C.light) end
end

local function icon_chart(img)
  lib.rect(img, 3, 9, 5, 13, C.green)
  lib.rect(img, 7, 6, 9, 13, C.greenDeep)
  lib.rect(img, 11, 3, 13, 13, C.green)
  lib.line(img, 4, 8, 8, 5, C.red)
  lib.line(img, 8, 5, 12, 2, C.red)
  lib.put(img, 12, 2, C.paper)
end

local function icon_quill(img)
  -- 羽杆
  lib.line(img, 11, 3, 5, 12, C.gold)
  -- 羽枝
  lib.line(img, 11, 4, 8, 6, C.goldDeep)
  lib.line(img, 10, 6, 7, 8, C.goldDeep)
  lib.line(img, 9, 8, 6, 10, C.goldDeep)
  lib.line(img, 12, 5, 10, 8, C.gold)
  lib.line(img, 10, 7, 8, 10, C.gold)
  -- 笔尖与笔根
  lib.put(img, 4, 13, C.dark)
  lib.put(img, 5, 12, C.woodDeep)
  lib.put(img, 11, 2, C.goldDeep)
  lib.put(img, 12, 3, C.goldDeep)
end

local function icon_player(img)
  -- 唱片机底座
  lib.rect(img, 2, 11, 13, 14, C.woodDeep)
  lib.rect(img, 3, 10, 12, 10, C.wood)
  -- 唱片
  lib.disc(img, 8, 6, 5, C.dark)
  lib.disc(img, 8, 6, 3, C.stoneDeep)
  lib.disc(img, 8, 6, 1, C.ember)
  lib.put(img, 8, 6, C.paper)
  -- 高光
  lib.put(img, 5, 4, C.light); lib.put(img, 6, 3, C.mid)
  -- 唱臂
  lib.line(img, 12, 3, 10, 8, C.stone)
  lib.put(img, 12, 2, C.stoneDeep)
end

local function icon_record(img)
  lib.disc(img, 8, 8, 6, C.dark)
  lib.disc(img, 8, 8, 5, C.accentDeep)
  lib.disc(img, 8, 8, 2, C.paper)
  lib.put(img, 8, 8, C.mid)
  -- 纹路与高光
  lib.put(img, 4, 6, C.mid); lib.put(img, 5, 4, C.mid); lib.put(img, 6, 3, C.light)
end

local function icon_rule(img)
  lib.disc(img, 8, 8, 6, C.redDeep)
  lib.disc(img, 8, 8, 5, C.red)
  for i = 0, 3 do
    lib.rect(img, 8 - i, 8 - (3 - i), 8 + i, 8 - (3 - i), C.gold)
    lib.rect(img, 8 - i, 8 + (3 - i), 8 + i, 8 + (3 - i), C.gold)
  end
  lib.put(img, 8, 8, C.paper)
  for _, p in ipairs({{8,2},{8,14},{2,8},{14,8}}) do lib.put(img, p[1], p[2], C.gold) end
end

local function icon_gem(img)
  lib.rect(img, 6, 2, 9, 2, C.light)
  lib.rect(img, 5, 3, 10, 3, C.accent)
  lib.rect(img, 4, 4, 11, 4, C.accent)
  lib.rect(img, 3, 5, 12, 9, C.accent)
  for y = 5, 9 do
    lib.rect(img, 3, y, 5, y, C.accentDeep)
    lib.rect(img, 10, y, 12, y, C.accent)
  end
  lib.rect(img, 5, 10, 10, 10, C.accentDeep)
  lib.rect(img, 6, 11, 9, 11, C.accentDeep)
  lib.rect(img, 7, 12, 8, 12, C.accentDeep)
  lib.put(img, 6, 4, C.paper); lib.put(img, 7, 4, C.light)
  lib.put(img, 4, 6, C.paper)
end

local function icon_sprout(img)
  lib.rect(img, 8, 8, 8, 13, C.greenDeep)
  lib.rect(img, 5, 7, 7, 9, C.green)
  lib.rect(img, 9, 5, 12, 7, C.green)
  lib.rect(img, 10, 5, 12, 5, C.light)
  lib.rect(img, 4, 13, 11, 14, C.woodDeep)
  lib.rect(img, 5, 13, 10, 13, C.wood)
end

local function icon_clock(img)
  lib.disc(img, 8, 8, 6, C.dark)
  lib.disc(img, 8, 8, 4, C.paper)
  lib.rect(img, 8, 4, 8, 7, C.outline)
  lib.rect(img, 8, 8, 11, 8, C.outline)
  lib.put(img, 8, 8, C.red)
  for _, p in ipairs({{8,4},{8,12},{4,8},{12,8}}) do lib.put(img, p[1], p[2], C.mid) end
end

local function icon_plum(img)
  -- 五瓣梅
  local petals = {{8, 4}, {12, 7}, {10, 12}, {6, 12}, {4, 7}}
  for _, p in ipairs(petals) do
    lib.disc(img, p[1], p[2], 2, C.accent)
    lib.put(img, p[1] - 1, p[2] - 1, C.light)
  end
  lib.disc(img, 8, 8, 2, C.accentDeep)
  lib.put(img, 8, 8, C.gold)
end

local function icon_blossom(img)
  local petals = {{8, 4}, {12, 7}, {10, 12}, {6, 12}, {4, 7}}
  for _, p in ipairs(petals) do
    lib.disc(img, p[1], p[2], 2, C.paper)
    lib.put(img, p[1], p[2] + 2, C.accent)
  end
  lib.disc(img, 8, 8, 1, C.gold)
  lib.put(img, 8, 7, C.accent)
end

local function icon_moss(img)
  lib.disc(img, 8, 10, 5, C.greenDeep)
  lib.disc(img, 8, 9, 4, C.green)
  -- 亮簇与暗点
  lib.put(img, 6, 8, C.light); lib.put(img, 9, 7, C.light); lib.put(img, 5, 10, C.light)
  lib.put(img, 10, 11, C.greenDeep); lib.put(img, 7, 12, C.greenDeep)
end

local function icon_grass(img)
  lib.rect(img, 3, 14, 12, 14, C.woodDeep)
  lib.rect(img, 3, 13, 12, 13, C.wood)
  lib.line(img, 4, 13, 3, 8, C.greenDeep)
  lib.line(img, 6, 13, 5, 6, C.green)
  lib.line(img, 8, 13, 8, 4, C.green)
  lib.line(img, 10, 13, 11, 7, C.green)
  lib.line(img, 12, 13, 13, 9, C.greenDeep)
  lib.put(img, 8, 4, C.light)
end

local function icon_sand(img)
  lib.rect(img, 2, 12, 13, 13, C.sand)
  lib.rect(img, 3, 10, 12, 11, C.sand)
  lib.rect(img, 5, 8, 11, 9, C.sand)
  -- 明暗
  lib.rect(img, 3, 10, 4, 10, C.gold)
  lib.rect(img, 5, 8, 6, 8, C.gold)
  lib.rect(img, 2, 13, 13, 13, C.goldDeep)
  -- 沙点
  lib.put(img, 7, 11, C.paperDim); lib.put(img, 9, 9, C.paperDim)
end

local function icon_slate(img)
  lib.rect(img, 2, 3, 13, 12, C.stone)
  lib.rect(img, 2, 3, 13, 3, C.light)
  lib.rect(img, 2, 11, 13, 12, C.stoneDeep)
  lib.line(img, 5, 5, 6, 10, C.stoneDeep)
  lib.line(img, 9, 4, 10, 9, C.stoneDeep)
  lib.put(img, 4, 9, C.light)
end

local function icon_snow(img)
  lib.disc(img, 8, 11, 5, C.snow)
  lib.disc(img, 8, 10, 4, C.paper)
  lib.rect(img, 4, 13, 11, 13, C.paperDim)
  lib.put(img, 6, 9, C.paper); lib.put(img, 9, 8, C.paper)
  lib.put(img, 7, 7, C.light); lib.put(img, 10, 10, C.paperDim)
end

local function icon_stone(img)
  lib.rect(img, 3, 5, 12, 11, C.stone)
  lib.rect(img, 4, 4, 11, 4, C.stone)
  lib.rect(img, 4, 4, 7, 4, C.light)
  lib.rect(img, 3, 11, 12, 12, C.stoneDeep)
  lib.line(img, 6, 6, 7, 10, C.stoneDeep)
  lib.put(img, 9, 6, C.light)
end

local function icon_water(img)
  for i = 0, 15 do
    local y = 5 + math.floor(1.5 + 1.5 * math.sin(i / 16 * math.pi * 4))
    lib.put(img, i, y, C.blue)
    lib.put(img, i, y + 1, C.blueDeep)
    lib.put(img, i, 10 + math.floor(1.5 + 1.5 * math.sin(i / 16 * math.pi * 4 + 1)), C.blue)
  end
  lib.put(img, 4, 4, C.light); lib.put(img, 10, 4, C.light)
end

local function icon_wood(img)
  lib.rect(img, 2, 4, 13, 12, C.wood)
  lib.rect(img, 2, 7, 13, 7, C.woodDeep)
  lib.rect(img, 2, 10, 13, 10, C.woodDeep)
  lib.disc(img, 9, 8, 1, C.woodDeep)
  lib.rect(img, 4, 5, 6, 5, C.goldDeep)
  lib.rect(img, 11, 11, 13, 11, C.goldDeep)
end

local function icon_button(img)
  lib.rect(img, 2, 5, 13, 11, C.dark)
  lib.rect(img, 3, 5, 12, 10, C.accent)
  lib.rect(img, 4, 5, 11, 5, C.light)
  lib.rect(img, 3, 10, 12, 10, C.accentDeep)
  lib.put(img, 8, 8, C.paper)
end

local function icon_link(img)
  -- 左右两个环，中间连杆
  lib.disc(img, 5, 8, 3, C.accent)
  lib.disc(img, 5, 8, 2, C.paper)
  lib.disc(img, 11, 8, 3, C.accentDeep)
  lib.disc(img, 11, 8, 2, C.paper)
  lib.rect(img, 7, 8, 9, 8, C.gold)
  lib.put(img, 3, 6, C.light)
end

local jobs = {
  { "lantern", icon_lantern }, { "book", icon_book }, { "chapter", icon_chapter },
  { "character", icon_character }, { "tag", icon_tag }, { "map", icon_map },
  { "compass", icon_compass }, { "chart", icon_chart }, { "quill", icon_quill },
  { "player", icon_player }, { "record", icon_record }, { "rule", icon_rule },
  { "gem", icon_gem }, { "sprout", icon_sprout }, { "clock", icon_clock },
  { "plum", icon_plum }, { "blossom", icon_blossom }, { "moss", icon_moss },
  { "grass", icon_grass }, { "sand", icon_sand }, { "slate", icon_slate },
  { "snow", icon_snow }, { "stone", icon_stone }, { "water", icon_water },
  { "wood", icon_wood }, { "button", icon_button }, { "link", icon_link },
}
for _, job in ipairs(jobs) do
  local img = Image(16, 16)
  job[2](img)
  lib.finish(job[1], img, OUT, PNG)
end
print("ui icons: " .. #jobs)
