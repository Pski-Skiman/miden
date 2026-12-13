import json
import tempfile
import unittest
from pathlib import Path

from miden.workspace.resources import NovelProject, ResourceConflict
from miden.service.studio import Store


class ResourceTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.p = NovelProject(Path(self.tmp.name)/'book')
        self.p.root.mkdir()

    def test_catalog_has_multiple_stable_definitions_and_move_independent_type(self):
        d = self.p.create('person_names', '同学', parent='任意分类/子目录')
        self.assertEqual(self.p.symbols(), [])  # A catalog is not itself a character.
        text = '# 人名库\n\n## 条目：甲\n- id: person-a\n- 别名: 小甲\n\n## 条目：乙\n- id: person-b\n'
        d = self.p.save(d['path'], text, d['revision'])
        syms = self.p.symbols()
        self.assertEqual([s['name'] for s in syms], ['甲', '乙'])
        self.assertEqual(syms[0]['aliases'], ['小甲'])
        self.assertEqual(syms[1]['type'], '人物')
        self.assertEqual(d['resourceType'], 'person_names')
        c = self.p.create('character', '甲的人物卡', params={'linkedEntityId':'person-a'})
        self.assertEqual(len(self.p.symbols()), 2)
        self.assertEqual(self.p.symbols()[0]['card'], c['path'])
        self.assertEqual(self.p.document(d['path'])['text'], text)
        with self.assertRaises(ResourceConflict):
            self.p.save(d['path'], 'stale', 'old-version')
        self.assertTrue(self.p.history_entries(d['path']))

    def test_graph_is_editable_native_file_not_image_or_markdown(self):
        person = self.p.create('character', '甲')
        ident = self.p.symbols()[0]['entryId']
        d = self.p.create('relationships', '关系', parent='图形')
        self.assertTrue(d['path'].endswith('.midengraph'))
        graph = {'nodes':[{'entityId':ident,'x':20,'y':35}], 'edges':[], 'viewport':{'scale':1.2,'x':1,'y':2}}
        d = self.p.save(d['path'], json.dumps(graph), d['revision'])
        self.assertEqual(json.loads(self.p.document(d['path'])['text']), graph)
        self.assertEqual(self.p.diagnostics(), [])
        self.p.path(person['path']).unlink()
        self.assertTrue(any('失效' in i['message'] for i in self.p.diagnostics()))
        graph['nodes'].append(graph['nodes'][0])
        with self.assertRaises(ValueError):
            self.p.save(d['path'], json.dumps(graph), d['revision'])
        self.assertEqual(len(json.loads(self.p.document(d['path'])['text'])['nodes']),1)

    def test_scope_is_per_request_and_no_catalog_leak(self):
        store = Store(Path(self.tmp.name)/'app')
        store.new_book('A');store.new_book('B')
        a = store.workspace({'book':'A'}); b=store.workspace({'book':'B'})
        a.create('character','只在A')
        self.assertEqual(len(a.symbols()),1)
        self.assertEqual(b.symbols(),[])
        store.open_project(a.root)
        self.assertEqual(store.workspace({'book':'B'}).symbols(),[])
        with self.assertRaises(ValueError):
            store.workspace({'root':str(store.base)})

    def test_entity_usage_uses_stable_ids_and_saved_graph_and_map_fields(self):
        self.p.create('character', '同名')
        self.p.create('place', '同名')
        entries = {entry['type']: entry['entryId'] for entry in self.p.symbols()}
        person, place = entries['人物'], entries['地点']
        relation = self.p.create('relationships', '关系')
        graph = {'nodes': [{'entityId': person}, {'entityId': place}],
                 'edges': [{'id': 'edge-1', 'label': '常去', 'from': person, 'to': place}]}
        self.p.save(relation['path'], json.dumps(graph), relation['revision'])

        world = self.p.create('world_map', '世界图')
        data = json.loads(world['text'])
        data['markers'] = [{'x': 0, 'y': 0, 'label': '门镇', 'entityId': place},
                           {'x': 1, 'y': 1, 'label': '未关联', 'entityId': ''}]
        data['cartography'] = {'version': 1,
            'regions': [{'id': 'region-1', 'kind': 'region', 'status': 'draft', 'label': '范围',
                         'points': [[5, 5], [10, 5], [7, 10]], 'entityId': place}],
            'lines': [{'id': 'line-1', 'kind': 'road', 'status': 'draft', 'label': '道路',
                       'points': [[5, 5], [10, 5]], 'entityId': place}]}
        self.p.save(world['path'], json.dumps(data), world['revision'])
        local = self.p.create('local_map', '旧城')
        data = json.loads(local['text'])
        data['markers'] = [{'x': 0, 'y': 0, 'label': '人名引用', 'entityId': person}]
        self.p.save(local['path'], json.dumps(data), local['revision'])
        (self.p.root / '损坏.midenmap').write_text('{', encoding='utf-8')

        before = {file: file.read_bytes() for file in self.p.root.rglob('*') if file.is_file()}
        usage = self.p.entity_usage(place)
        self.assertEqual({row['path']: row['counts'] for row in usage['results']}, {
            relation['path']: {'node': 1}, world['path']: {'marker': 1, 'region': 1, 'line': 1}})
        self.assertEqual(usage['unreadable'], 1)
        self.assertFalse(usage['truncated'])
        self.assertEqual({row['path'] for row in self.p.entity_usage(person)['results']},
                         {relation['path'], local['path']})
        self.assertFalse(self.p.entity_usage('同名')['results'])
        with self.assertRaises(ValueError):
            self.p.entity_usage('')
        self.assertEqual({file: file.read_bytes() for file in self.p.root.rglob('*') if file.is_file()}, before)

    def test_manuscript_search_filters_before_result_limit_and_reports_revision(self):
        notes = self.p.create('markdown', '词条资料', parent='01_设定')
        self.p.save(notes['path'], '雾港\n' * 201, notes['revision'])
        chapter = self.p.create('chapter', '雾起')
        chapter = self.p.save(chapter['path'], '🌫雾港', chapter['revision'])
        self.assertNotIn(chapter['path'], [row['path'] for row in self.p.search('雾港')])
        hits = self.p.search('雾港', manuscript=True)
        self.assertEqual(len(hits), 1)
        self.assertEqual(hits[0]['path'], chapter['path'])
        self.assertEqual((hits[0]['from'], hits[0]['to']), (2, 4))
        self.assertEqual(hits[0]['revision'], chapter['revision'])

    def test_type_creation_safety_and_empty_folders(self):
        self.p.folder('', '新目录')
        self.assertTrue(any(n['directory'] and n['path']=='新目录' for n in self.p.tree()))
        with self.assertRaises(ValueError): self.p.create('person_names','../越界')
        with self.assertRaises(ValueError): self.p.create('person_names','人名',parent='../越界')
        with self.assertRaises(ValueError): self.p.create('item_names','CON')
        first=self.p.create('outline','总纲')
        with self.assertRaises(FileExistsError): self.p.create('outline','总纲')
        self.assertEqual(self.p.document(first['path'])['revision'],first['revision'])

    def test_yaml_and_leading_whitespace_are_preserved(self):
        header='---\nresourceType: note\nunknown:\n  - 甲\n  - 乙\ncustom: {a: b}\n---\n'
        (self.p.root/'笔记.md').write_text(header+'\n正文',encoding='utf-8')
        d=self.p.document('笔记.md')
        self.assertEqual(d['text'],'\n正文')
        self.p.save(d['path'],'\n新正文',d['revision'])
        self.assertEqual((self.p.root/'笔记.md').read_text(encoding='utf-8'),header+'\n新正文')
        nested='---\n年龄:\n  初登场: 16\n  第二卷: 18\n---\n正文'
        (self.p.root/'人物.md').write_text(nested,encoding='utf-8')
        d=self.p.document('人物.md')
        with self.assertRaises(ValueError):self.p.save(d['path'],d['text'],d['revision'],{'年龄':'17'})
        self.assertEqual((self.p.root/'人物.md').read_text(encoding='utf-8'),nested)

    def test_duplicate_id_is_reported_without_merging_files(self):
        import shutil
        d=self.p.create('character','甲')
        duplicate=d['path'].replace('甲.md','乙.md')
        shutil.copyfile(self.p.path(d['path']),self.p.root/duplicate)
        self.assertTrue(any('重复文档 ID' in i['message'] for i in self.p.diagnostics()))
        second=self.p.document(duplicate)
        self.p.save(duplicate,'只改副本',second['revision'])
        self.assertNotIn('只改副本',self.p.document(d['path'])['text'])

    def test_spherical_resolution_versions_and_bounds(self):
        d=self.p.create('world_map','细度测试')
        data=json.loads(d['text'])
        self.assertEqual(data['subdivision'],5)
        for level in (3,4,5,6):
            width=2**(level+2);count=10*4**level+2
            value=dict(data,subdivision=level,width=width,height=(count+width-1)//width,
                       tiles={f'{(count-1)%width},{(count-1)//width}':'forest'},
                       markers=[dict(x=(count-1)%width,y=(count-1)//width,label='末格')],
                       camera=dict(yaw=0,pitch=0,zoom=16))
            d=self.p.save(d['path'],json.dumps(value),d['revision'])
            self.assertEqual(json.loads(self.p.document(d['path'])['text']),value)
        import copy
        for field,invalid in [('subdivision',7),('width',32),('height',160),('camera',dict(zoom=17)),
                              ('tiles',{'2,160':'forest'}),('markers',[dict(x=2,y=160,label='越界')])]:
            candidate=copy.deepcopy(value);candidate[field]=invalid
            with self.subTest(field=field),self.assertRaises(ValueError):
                self.p.save(d['path'],json.dumps(candidate),d['revision'])
            self.assertEqual(self.p.document(d['path'])['revision'],d['revision'])

    def test_cartography_persists_custom_styles_and_rejects_invalid_overlays_without_overwriting(self):
        import copy
        d=self.p.create('world_map','地理图层')
        data=json.loads(d['text'])
        data['cartography']={'version':1,'radiusKm':5788.437,'radiusBasis':'volume-estimate',
            'terrainStyles':{'custom_wetland':{'label':'湿地','color':'#668855'}},
            'layers':{'rivers':True},
            'regions':[{'id':'country-a','kind':'region','label':'草案国','status':'draft','color':'#bb8855',
                        'points':[[90,10],[110,10],[100,30]],'layer':'physical','category':'高原','description':'山脉与河源','fillOnly':True}],
            'lines':[{'id':'river-a','kind':'river','label':'测试河','status':'draft','style':'dashed','color':'#55aaff',
                      'width':3,'points':[[95,20],[110,10]]}]}
        data['tiles']['2,3']='custom_wetland'
        data['markers']=[{'x':2,'y':3,'label':'港口','kind':'port','symbol':'⚓','color':'#ff9944','labelLevel':'local','icon':'port'}]
        d=self.p.save(d['path'],json.dumps(data),d['revision'])
        self.assertEqual(json.loads(self.p.document(d['path'])['text']),data)
        variants=[]
        def altered(change):
            value=copy.deepcopy(data);change(value);variants.append(value)
        altered(lambda v:v['cartography']['lines'][0]['points'][0].__setitem__(0,float('nan')))
        altered(lambda v:v['cartography']['regions'][0].__setitem__('points',[[0,0],[1,1]]))
        altered(lambda v:v['cartography']['lines'][0].__setitem__('id','country-a'))
        altered(lambda v:v['cartography'].__setitem__('radiusKm',0))
        altered(lambda v:v['cartography']['terrainStyles']['custom_wetland'].__setitem__('color','red;display:none'))
        altered(lambda v:v['markers'][0].__setitem__('color','" onload="bad'))
        altered(lambda v:v['markers'][0].__setitem__('labelLevel','unknown'))
        altered(lambda v:v['markers'][0].__setitem__('icon','unknown-icon'))
        altered(lambda v:v['markers'][0].__setitem__('icon',{'path':'external.svg'}))
        altered(lambda v:v['cartography']['regions'][0].__setitem__('layer','unknown'))
        altered(lambda v:v['cartography']['regions'][0].__setitem__('description','长'*4001))
        altered(lambda v:v['cartography']['regions'][0].__setitem__('fillOnly','yes'))
        for value in variants:
            with self.subTest(value=value):
                with self.assertRaises(ValueError):self.p.save(d['path'],json.dumps(value),d['revision'])
                self.assertEqual(self.p.document(d['path'])['revision'],d['revision'])
                self.assertEqual(json.loads(self.p.document(d['path'])['text']),data)

    def test_maps_and_economy_have_distinct_persistent_formats(self):
        world=self.p.create('world_map','全球')
        local=self.p.create('local_map','局部')
        self.assertEqual(json.loads(world['text'])['layout'],'sphere')
        self.assertEqual(json.loads(local['text'])['layout'],'square')
        data=json.loads(world['text']);data['tiles']['2,3']='water'
        data['markers'].append({'x':2,'y':3,'label':'未定名海域','mapId':local['docId']})
        self.p.save(world['path'],json.dumps(data),world['revision'])
        self.assertEqual(json.loads(self.p.document(world['path'])['text'])['tiles']['2,3'],'water')
        sheet=self.p.create('economy','经济')
        value=json.loads(sheet['text']);value['rows']=[{'name':'测试币','kind':'币种','rate':1,'price':'','status':'测试','source':''}]
        sheet=self.p.save(sheet['path'],json.dumps(value),sheet['revision'])
        value['rows'][0]['rate']='不是数字'
        with self.assertRaises(ValueError):self.p.save(sheet['path'],json.dumps(value),sheet['revision'])


if __name__ == '__main__':
    unittest.main()
