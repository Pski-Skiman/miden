-- 湖上书楼。宽屏以 2 倍显示；建筑与月亮放在右半，左侧留给标题和操作。
local base=staging or app.fs.currentPath
local src=base.."/assets-src/background/"
local out=base.."/assets/background/"
app.fs.makeAllDirectories(src)
app.fs.makeAllDirectories(out)
local W,H=448,112
local pc=app.pixelColor
local function rgba(v) return pc.rgba(v>>16,(v>>8)&255,v&255,255) end
local function draw(day)
  local seed=318
  local function rand(n)
    seed=(seed*48271)%2147483647
    return seed % n
  end
  local canvas=Sprite(W,H)
  local img=canvas.cels[1].image
  canvas.layers[1].name="sky"
  local function layer(name)
    local l=canvas:newLayer()
    l.name=name
    img=canvas:newCel(l,1,Image(W,H)).image
  end
  local function dot(x,y,c)
    if x>=0 and x<W and y>=0 and y<H then img:drawPixel(x,y,rgba(c)) end
  end
  local function box(x,y,w,h,c)
    for j=y,y+h-1 do for i=x,x+w-1 do dot(i,j,c) end end
  end
  local function line(x,y,u,v,c)
    local n=math.max(1,math.abs(u-x),math.abs(v-y))
    for i=0,n do dot(math.floor(x+(u-x)*i/n+0.5),math.floor(y+(v-y)*i/n+0.5),c) end
  end
  local function disc(x,y,r,c)
    for j=-r,r do
      local w=math.floor(math.sqrt((r+.2)^2-j*j))
      box(x-w,y+j,w*2+1,1,c)
    end
  end
  local function bands(start,values,stop)
    for y=start,stop do box(0,y,W,1,values[1+math.floor((y-start)*#values/(stop-start+1))]) end
  end
  local sky=day and {0x75b4bb,0x86c0bd,0x99cbbf,0xb4d6c6,0xcadfc4,0xe5e5c9,0xffebc7,0xffdbac,0xfbc79b}
    or {0x18233e,0x1e2b49,0x233353,0x2d4063,0x42557b,0x625e83,0x8e7089,0xc8888b,0xffaf81}
  bands(0,sky,76)
  local light=day and 0xfff8d3 or 0xffecc2
  local glint=day and 0xffedbe or 0xffbb77
  if not day then
    for i=1,125 do
      local x,y=rand(W),rand(44)
      dot(x,y,rand(5)==1 and 0xded8ba or 0x68718c)
    end
    for _,p in ipairs({{187,16},{225,33},{321,11},{394,26},{244,7},{127,27}}) do
      box(p[1]-1,p[2],3,1,0x9c9eb3);box(p[1],p[2]-1,1,3,0x9c9eb3);dot(p[1],p[2],light)
    end
  end
  -- 轮廓光与薄云横切圆盘，日夜版本共用位置。
  local mx=280
  disc(mx,32,18,day and 0xe8e8c6 or 0x49587b)
  disc(mx,32,15,day and 0xffefc4 or 0x726f89)
  disc(mx,32,13,light)
  disc(mx,31,12,day and 0xfffcde or 0xfff6d8)
  layer("cloud ribbons")
  local cloud=day and 0xfff2d2 or 0x786983
  local bright=day and 0xfffad8 or 0xb68191
  local function cloudbank(x,y,w,t)
    local c=sky[t]
    local h=1
    for i=0,w do
      if i%3==0 then h=math.max(1,math.min(h+rand(5)-2,math.floor(math.sin(math.pi*i/w)*9+1))) end
      box(x+i,y-h,1,h,c)
      if h>1 then dot(x+i,y-h,cloud) end
    end
    box(x-6,y,w+16,1,cloud)
    box(x+w//3,y+2,w//2,1,bright)
    box(x+w+14,y,8,1,bright)
  end
  cloudbank(140,36,70,5);cloudbank(230,43,42,6)
  cloudbank(302,32,59,5);cloudbank(360,43,86,6)
  cloudbank(407,11,40,4);cloudbank(171,54,112,7)
  for _,p in ipairs({{249,25},{258,21},{266,26},{241,29},{314,40}}) do
    local x,y=p[1],p[2]
    line(x-2,y-1,x,y,0x314353);line(x,y,x+2,y-2,0x314353)
  end
  layer("mist and islands")
  local function ridge(points,col,face,pines)
    for i=2,#points do
      local a,b=points[i-1],points[i]
      for x=a[1],b[1]-1 do
        local y=math.floor(a[2]+(b[2]-a[2])*(x-a[1])/(b[1]-a[1]))+rand(3)-1
        if pines and rand(4)==0 then
          local n=1+rand(6)
          box(x,y-n,1,n,col);box(x-1,y-n//2,3,n//2+2,col)
        end
        box(x,y,1,78-y,col)
        if b[2]<a[2] and x>155 and (x%17<10 or rand(3)==1) then
          local h=1+rand(4)
          line(x,y,x-h,y+h*2,face)
        end
      end
    end
  end
  ridge({{0,51},{123,45},{170,56},{199,36},{214,49},{223,46},{236,54},{252,48},{279,63},{307,55},{316,50},{333,42},{360,53},{396,34},{423,56},{448,47}},
    day and 0x77a1a1 or 0x675777,day and 0xa8bfac or 0x946d84,false)
  for i=1,26 do box(130+rand(208),59+rand(10),5+rand(22),1,day and 0xccdabb or 0x9d7280) end
  ridge({{0,68},{155,50},{184,52},{208,59},{223,55},{239,64},{250,65},{268,72},{305,64},{322,55},{351,62},{410,49},{448,58}},
    day and 0x487e84 or 0x36405f,day and 0x61938b or 0x4e4d72,true)
  ridge({{0,73},{125,60},{165,56},{187,61},{198,69},{209,65},{228,72},{253,75},{280,77},{298,73},{314,70},{329,65},{363,60},{399,44},{448,60}},
    day and 0x28595e or 0x202e4a,day and 0x397271 or 0x2a3653,true)
  for i=1,30 do
    local x=202+rand(36)
    box(x,73-rand(2),1+rand(2),1,day and 0xf4c892 or glint)
  end
  layer("water and reflected light")
  local water=day and {0x87bcb2,0x74acab,0x579b9c,0x498b8d,0x3b797e,0x30636e} or
    {0x755974,0x564f70,0x404666,0x303a59,0x283451,0x1e2b45}
  bands(76,water,H-1)
  for i=1,360 do
    local x,y=rand(W),76+rand(36)
    box(x,y,rand(11)+1,1,water[math.max(1,math.min(6,(y-76)//6+rand(3)))])
  end
  for y=76,111 do
    local span=6+rand(11)+(y-76)//3
    for i=1,4 do box(mx+rand(span*2)-span,y,rand(6)+1,1,day and 0xd8dec0 or 0xb58286) end
    box(mx+rand(8)-8,y,2+rand(11),1,y<94 and light or glint)
    for _,x in ipairs({330,352,367,385}) do
      if rand(3)>0 then box(x+rand(6)-4,y,2+rand(5),1,day and 0xc3a773 or 0xc87145) end
    end
  end
  -- 帆船和岸边石基用于交代尺度。
  local ink=day and 0x193f4c or 0x121d33
  local wood=day and 0x743d31 or 0x492737
  local tile=day and 0x266064 or 0x253456
  local edge=day and 0x69958a or 0x585878
  layer("boat and pier")
  local x,y=248,87
  box(x-10,y,21,1,ink);box(x-8,y+1,16,1,ink);box(x-5,y+2,11,1,wood)
  box(x,y-15,1,16,wood)
  for i=0,11 do box(x-1-(i//2),y-14+i,1+(i//2),1,i%4==3 and 0xe09e72 or 0xffd695) end
  for i=0,6 do box(x+1,y-9+i,1+i//2,1,0xe8a972) end
  box(x-8,y-2,2,2,glint);box(x-7,y+4,13,1,tile)
  for i=0,6 do box(309+i*9,81,2,9+rand(3),ink) end
  box(306,81,75,3,ink);box(306,81,75,1,0xcd7040)
  box(325,76,90,6,ink)
  for i=1,48 do
    local x=321+rand(102)
    box(x,77+rand(6),2+rand(6),1,rand(2)==1 and tile or wood)
  end
  layer("lantern house")
  local red=day and 0xb94e34 or 0x803238
  local function room(cx,y,w,h)
    box(cx-w,y,2*w+1,h,wood)
    box(cx-w+1,y+2,2*w-1,h-3,red)
    for x=cx-w+3,cx+w-5,6 do
      box(x,y+3,5,h-6,0xf2833b)
      box(x+1,y+4,3,h-8,0xffd162)
      box(x+1,y+4,2,3,light)
      box(x+2,y+3,1,h-6,0xb84f27)
      box(x,y+6,5,1,0xbc552b)
    end
    for x=cx-w,cx+w,12 do box(x,y,2,h,wood);box(x,y+2,1,h-3,0xcf5835) end
    box(cx-w-2,y+h-2,w*2+5,2,ink)
    box(cx-w-2,y+h-3,w*2+5,1,0xe08b41)
  end
  local function roof(cx,y,w,h)
    for i=-w,w do
      local r=math.abs(i)/w
      local lower=y-math.floor(4*r^7)
      local top=y-h+math.floor(h*(1-(1-r)^2.5))-math.floor(5*r^8)-1
      box(cx+i,top,1,lower-top+2,ink)
      box(cx+i,top,1,math.max(1,lower-top-1),i%4==0 and edge or tile)
      dot(cx+i,top,edge)
      if math.abs(i)<w-2 then dot(cx+i,lower,0xbd5434) end
      if i<0 then dot(cx+i,top-1,day and 0x97b7a2 or 0x967079) end
    end
    for _,t in ipairs({-1,1}) do
      local x=cx+t*w
      box(x,y-8,1,4,ink);dot(x,y-9,glint)
      box(x-1,y-6,3,2,tile)
    end
    box(cx-1,y-h-3,3,4,ink);box(cx,y-h-7,1,6,ink);dot(cx,y-h-7,glint)
  end
  local function lantern(x,y)
    box(x,y-3,1,11,wood);box(x-1,y,3,5,0xff6c32)
    box(x-2,y+1,5,3,0xff922f);box(x-1,y+1,3,3,0xffde67);dot(x,y+2,light)
    box(x,y+5,1,2,red)
  end
  room(356,58,25,20);room(356,40,17,16);room(356,25,10,14)
  roof(356,26,19,10);roof(356,41,26,11);roof(356,59,35,13)
  room(396,65,14,13);roof(396,65,21,10)
  box(352,65,8,12,wood);box(353,66,6,10,0xe8914b);box(355,66,2,11,wood)
  for i=0,5 do box(349-i,76+i,14+2*i,1,i%2==1 and ink or edge) end
  for _,xy in ipairs({{328,60},{384,60},{334,42},{378,42},{341,27},{371,27},{391,66},{405,66}}) do lantern(xy[1],xy[2]) end
  for i=0,8 do box(307+i*4,77,1,4,wood) end
  box(307,77,33,1,0xcd6943);box(307,79,33,1,wood)
  for _,x in ipairs({309,322}) do box(x,70,1,10,ink);lantern(x,71) end
  layer("pines and shore")
  local greens=day and {0x193c40,0x235b53,0x407b5c,0x799851,0xb8b85f} or {0x101b30,0x162e3a,0x1f4547,0x356455,0x5f8665}
  local function tuft(x,y,w,t)
    for i=-w,w do
      local h=math.floor(math.sqrt(w*w-i*i)*0.5)+rand(3)
      box(x+i,y-h,1,h+rand(3),greens[t])
      if h>2 then box(x+i,y-h,1,h//2,greens[t+1]) end
      if h>3 and i<0 and rand(3)>0 then box(x+i,y-h,1,rand(2)+1,greens[t+2]) end
    end
  end
  local function pine(x,y,h)
    for i=0,h do
      local xx=x+math.floor(2*math.sin(i*.13))
      box(xx,y-i,math.max(1,(h-i)//14),1,ink)
      if i>h*.24 and i%4==0 then
        local side=i%8==0 and 1 or -1
        local size=math.floor((h+5-i)/4)+rand(5)
        line(xx,y-i,xx+size*side,y-i-4,ink)
        tuft(xx+size*side,y-i-4,5+rand(4),1+rand(2))
      end
    end
    tuft(x,y-h,5,2)
  end
  pine(411,79,47);pine(430,80,67);pine(321,77,20);pine(401,76,23)
  for i=0,69 do
    local y=90-i//4+rand(4)
    box(379+i,y,1,H-y,ink)
    if i%3==0 then tuft(379+i,y,4+rand(6),1+rand(2)) end
  end
  for i=0,106 do
    local y=110-i//6+rand(5)
    box(342+i,y,1,H-y,greens[1])
    if i%4==1 then tuft(342+i,y,5+rand(6),2+rand(2)) end
  end
  for i=1,34 do
    local x=355+rand(93)
    box(x,109-(x-355)//7-rand(6),2,1,rand(2)==0 and glint or 0xda5b42)
  end
  -- 左前景坡岸和松树剪影。标题区在应用中由同色渐变压暗。
  for i=0,215 do
    local y=65+(i//5)+rand(4)
    box(i,y,1,112-y,ink)
    if i%5==0 then tuft(i,y,5+rand(8),1+rand(2)) end
  end
  pine(180,108,45);pine(158,101,66);pine(197,111,22)
  local name=day and "lakeside_day" or "lakeside_night"
  canvas:saveAs(src..name..".aseprite")
  local render=Image(W,H)
  render:drawSprite(canvas,1)
  render:saveAs(out..name..".png")
  canvas:close()
end
draw(false)
draw(true)
