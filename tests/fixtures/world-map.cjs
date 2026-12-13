// 通过与桌面工作台相同的接口，在测试实例里创建可独立运行的地图样件。
async function createWorldMapFixture(url) {
  const bootstrap = await fetch(new URL('/api/bootstrap', url));
  if (!bootstrap.ok) throw new Error(`读取测试实例配置失败 (${bootstrap.status})`);
  const { token } = await bootstrap.json();
  const headers = { 'Content-Type': 'application/json', 'X-Workspace-Token': token };

  async function create(route, body) {
    const response = await fetch(new URL(route, url), {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`创建地图样件失败 (${route}, ${response.status}): ${await response.text()}`);
    return response.json();
  }

  const { name: book } = await create('/api/book/new', { title: '地图回归样例' });
  const { path } = await create('/api/w/new', { book, kind: 'world_map', title: '样例世界地图' });
  await create('/api/w/new', { book, kind: 'nation', title: '样例海港国' });
  return { book, path };
}

module.exports = { createWorldMapFixture };
