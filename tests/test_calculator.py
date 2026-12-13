import copy
import json
import tempfile
import unittest
from pathlib import Path
from miden.tools.calculator import initial, calculate, Expression, D
from miden.workspace.resources import NovelProject, ResourceConflict


class CalculatorTests(unittest.TestCase):
    def xp(self):
        data=initial();s=data['scenarios'][0]
        s.update(formula='base * L^2',variables='base = 100',values=dict(start='1',target='10',current='0',reward='250',minutes='3'))
        return data

    def test_experience_and_rounding(self):
        data=self.xp();r=calculate(data)['results'][0]
        self.assertEqual(r['metrics'],{'累计所需经验':'28500','剩余经验':'28500','行动次数':'114','总分钟':'342'})
        s=data['scenarios'][0];s.update(formula='1.1',values=dict(start='1',target='3',current='0'))
        self.assertEqual(calculate(data)['results'][0]['metrics']['累计所需经验'],'4')
        s['values']['target']='1';self.assertEqual(calculate(data)['results'][0]['metrics']['剩余经验'],'0')
        s.update(formula='base * L^2',variables='base = 100');s['values'].update(target='10',query='5');r=calculate(data)['results'][0];self.assertEqual(r['levelQuery']['level'],'5');self.assertEqual(r['levelQuery']['need'],'2500');self.assertEqual(r['levelQuery']['cumulative'],'3000');self.assertEqual(len(r['series'][0]['points']),9);self.assertEqual(r['series'][1]['points'][0],['1','100'])

    def test_profit_decimal_and_loss(self):
        data=initial();s=data['scenarios'][0];s.update(kind='profit',unit='金币',values=dict(quantity='10',price='50',sold='0.8',material='200',fixed='50',hours='2'))
        self.assertEqual(calculate(data)['results'][0]['metrics']['每小时净收益'],'75.00')
        s['values'].update(quantity='3',price='0.1',sold='1',material='0.3',fixed='0')
        self.assertEqual(calculate(data)['results'][0]['metrics']['净收益'],'0.00')
        s['values']['fixed']='1';self.assertEqual(calculate(data)['results'][0]['metrics']['净收益'],'-1.00')

    def test_safe_formulas_and_piecewise(self):
        for expr in ["__import__('os')",'(1).__class__','[1][0]','2^1000000','1/0','1e1000000','open(1)','(lambda:1)()']:
            with self.subTest(expr=expr),self.assertRaises(ValueError): Expression(expr).run({})
        self.assertEqual(Expression('ceil(a/3) if L < 10 else max(100,a)').run({'a':D(10),'L':D(5)}),D(4))

    def test_actual_novel_fractional_growth(self):
        formula='ceil((100+15*(L-1)+2*(L-1)^1.5)*(1 if L<10 else (1.3 if L<30 else (6 if L<60 else 30))))'
        # Independent expected values from the source document, spanning each tier.
        for level, expected in [(1,100),(9,266),(10,376),(29,1062),(30,5085),(60,56742),(100,106653)]:
            self.assertEqual(Expression(formula).run({'L':D(level)}),D(expected))
        self.assertEqual(Expression('0^1.5').run({}),D(0))
        with self.assertRaises(ValueError): Expression('(-1)^1.5').run({})

    def test_scan_and_dependency_limits(self):
        data=initial();s=data['scenarios'][0];s.update(kind='custom',unit='点',formula='b*x',variables='a = 2\nb = a + 3',values=dict(start='1',end='3',step='1'))
        self.assertEqual(calculate(data)['results'][0]['rows'],[['1','5'],['2','10'],['3','15']])
        s['values']['step']='1e-99999';self.assertIn('error',calculate(data)['results'][0])
        s['values']['step']='1';s['variables']='a = b\nb = a';self.assertIn('error',calculate(data)['results'][0])

    def test_invalid_parameters_do_not_produce_numbers(self):
        for change in [dict(current='100'),dict(target='0'),dict(target='502'),dict(reward='0'),dict(minutes='0'),dict(start=''),dict(start='1.5')]:
            data=self.xp();data['scenarios'][0]['values'].update(change)
            with self.subTest(change=change):self.assertIn('error',calculate(data)['results'][0])

    def test_resource_persistence_history_conflict_and_copy(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=NovelProject(Path(tmp)/'书');p.root.mkdir();doc=p.create('calculator','经验.midencalc')
            # 标题里带的旧后缀会被剥离，新建统一用新后缀。
            self.assertEqual(doc['path'],'01_设定/经验.midencalc')
            old=doc;data=self.xp();doc=p.save(doc['path'],json.dumps(data),doc['revision'])
            self.assertEqual(json.loads(p.document(doc['path'])['text']),data)
            self.assertEqual(p.symbols(),[])
            self.assertEqual(p.tree()[1]['resourceType'],'calculator')
            self.assertTrue(p.history_entries(doc['path']))
            with self.assertRaises(ResourceConflict):p.save(doc['path'],old['text'],old['revision'])
            invalid=copy.deepcopy(data);invalid['scenarios'][0]['formula']='1 /'
            saved=p.save(doc['path'],json.dumps(invalid),doc['revision'])
            self.assertIn('error',calculate(json.loads(saved['text']))['results'][0])
            second=copy.deepcopy(data['scenarios'][0]);second['id']='second';second['values']['target']='2';data['scenarios'].append(second)
            self.assertEqual(calculate(data)['results'][0]['metrics']['累计所需经验'],'28500')
            self.assertEqual(calculate(data)['results'][1]['metrics']['累计所需经验'],'100')
