const assert=require('node:assert/strict'),g=require('../app/studio/globe-view.js');
const cartography = require('../app/studio/globe-cartography.js');
assert(Math.abs(cartography.angle([0, 0], [90, 0]) - Math.PI / 2) < 1e-12);
assert(Math.abs(cartography.angle([179, 0], [-179, 0]) - Math.PI / 90) < 1e-12);
assert(cartography.contains([[170, -10], [-170, -10], [-170, 10], [170, 10]], [179, 0]));
assert(cartography.sample([[0, 0], [180, 0]]).every(point =>
  point.every(Number.isFinite) && Math.abs(Math.hypot(...point) - 1) < 1e-8));
const old=g.mesh(3),fine=g.mesh(6),types=['water','plain','forest','mountain','desert','snow'];
const data={layout:'sphere',subdivision:3,width:32,height:21,tiles:Object.fromEntries(old.map(c=>[c.x+','+c.y,types[c.id%6]])),markers:old.filter(c=>c.id%17===0).map(c=>({id:'m'+c.id,x:c.x,y:c.y,label:'测试'+c.id,entityId:'entity'+c.id,symbol:'★'})),cartography:{regions:[{id:'area',points:[[1,2],[3,4],[5,6]]}],lines:[{id:'river',points:[[1,2],[3,4]]}]}};
const original=JSON.stringify(data),next=g.refine(data,6);assert.equal(JSON.stringify(data),original);assert.equal(fine.length,40962);assert.equal(Object.keys(next.tiles).length,40962);assert.equal(next.width,256);assert.equal(next.height,161);assert.deepEqual(next.cartography,data.cartography);
for(const c of old){assert.deepEqual(fine[c.id].center,c.center);assert.equal(next.tiles[fine[c.id].x+','+fine[c.id].y],data.tiles[c.x+','+c.y]);}
for(let i=0;i<next.markers.length;i++){const a=data.markers[i],b=next.markers[i];assert.equal(b.y*next.width+b.x,a.y*data.width+a.x);assert.deepEqual({...b,x:a.x,y:a.y},a);}
// Check the fast lookup against an independent exhaustive search, including seams/poles.
for(let i=0;i<80;i++){const lon=i*2.3999632297,lat=Math.asin(2*(i+.5)/80-1),p=[Math.sin(lon)*Math.cos(lat),Math.sin(lat),Math.cos(lon)*Math.cos(lat)];let best=-Infinity,id=0;for(const c of old){const d=c.center.reduce((s,v,j)=>s+v*p[j],0);if(d>best){best=d;id=c.id;}}assert.equal(g.nearest(old,p).id,id);const parent=g.nearest(old,fine[1000+i*317].center);assert.equal(next.tiles[fine[1000+i*317].x+','+fine[1000+i*317].y],data.tiles[parent.x+','+parent.y]);}
assert.throws(()=>g.refine(next,5));console.log(JSON.stringify({passed:true,cells:[old.length,fine.length],checks:['migration preserves input, geographic overlays and every old cell-center terrain','all marker identities, metadata and exact centers survive changed storage stride','fine terrain inherits nearest coarse cell; lookup checked against exhaustive search','lossy downgrade rejected']}));
