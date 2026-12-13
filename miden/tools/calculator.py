"""Bounded, deterministic authoring calculations. No user expression is executed as code."""
import ast
import re
import uuid
from decimal import Decimal, DecimalException, localcontext, ROUND_CEILING, ROUND_FLOOR, ROUND_HALF_UP

D = Decimal
LIMIT = D('1e30')


def number(value, label='数值'):
    if isinstance(value, bool) or value is None or str(value).strip() == '':
        raise ValueError(f'{label}：请填写数值')
    try:
        result = D(str(value))
    except (DecimalException, ValueError):
        raise ValueError(f'{label}：无效数值') from None
    if not result.is_finite() or result.copy_abs() > LIMIT:
        raise ValueError(f'{label}：超出有限数值范围（绝对值不超过10^30）')
    return result


def display(value):
    value = number(value)
    return format(value, 'f').rstrip('0').rstrip('.') if '.' in format(value, 'f') else format(value, 'f')


def scenario(kind='experience'):
    return dict(id=uuid.uuid4().hex, name='未命名方案', kind=kind, values={},
                formula='', variables='', unit='', source='', rounding='ceil')


def initial():
    s = scenario()
    return dict(activeId=s['id'], scenarios=[s])


def validate(data):
    if not isinstance(data, dict) or not isinstance(data.get('scenarios'), list) or not 1 <= len(data['scenarios']) <= 12:
        raise ValueError('计算器应包含1至12个方案')
    ids = []
    for s in data['scenarios']:
        if not isinstance(s, dict) or s.get('kind') not in ('experience', 'profit', 'custom'):
            raise ValueError('计算方案类型无效')
        for key in ('id', 'name', 'formula', 'variables', 'unit', 'source', 'rounding'):
            if not isinstance(s.get(key), str) or len(s[key]) > (2048 if key in ('variables', 'source') else 512):
                raise ValueError('计算方案字段无效或过长：'+key)
        if not s['id'] or s['rounding'] not in ('ceil', 'floor', 'round'):
            raise ValueError('方案ID或取整方式无效')
        values = s.get('values')
        if not isinstance(values, dict) or len(values) > 24 or any(not isinstance(k, str) or not isinstance(v, str) or len(v)>128 for k,v in values.items()):
            raise ValueError('参数应为有限长度的文字值；空白可保存为草稿')
        ids.append(s['id'])
    if len(ids) != len(set(ids)) or data.get('activeId') not in ids:
        raise ValueError('方案ID重复或当前方案不存在')


class Expression:
    def __init__(self, source):
        if not isinstance(source, str) or not source.strip():
            raise ValueError('请填写公式')
        if len(source)>512:
            raise ValueError('公式过长')
        self.source = source.replace('^', '**')
        try:
            self.tree = ast.parse(self.source, mode='eval')
        except (SyntaxError, RecursionError):
            raise ValueError('公式语法错误') from None
        if sum(1 for _ in ast.walk(self.tree)) > 100:
            raise ValueError('公式过于复杂')

    def run(self, env):
        def walk(n, depth=0):
            if depth>24:
                raise ValueError('公式嵌套过深')
            sub=lambda x: walk(x, depth+1)
            if isinstance(n, ast.Constant) and type(n.value) in (int,float):
                return number(ast.get_source_segment(self.source, n), '公式常数')
            if isinstance(n, ast.Name):
                if n.id not in env: raise ValueError('未知变量：'+n.id)
                return number(env[n.id], n.id)
            if isinstance(n, ast.UnaryOp) and isinstance(n.op,(ast.UAdd,ast.USub)):
                return number(sub(n.operand)*(1 if isinstance(n.op,ast.UAdd) else -1))
            if isinstance(n, ast.BinOp):
                a,b=sub(n.left),sub(n.right)
                if isinstance(n.op,ast.Add): v=a+b
                elif isinstance(n.op,ast.Sub): v=a-b
                elif isinstance(n.op,ast.Mult): v=a*b
                elif isinstance(n.op,ast.Div):
                    if not b: raise ValueError('公式不能除以0')
                    v=a/b
                elif isinstance(n.op,ast.Pow):
                    if abs(b)>12: raise ValueError('幂指数须在-12至12之间')
                    if a<0 and b!=b.to_integral_value(): raise ValueError('负数底数不支持小数次幂')
                    if not a and b<=0: raise ValueError('0的非正次幂无效')
                    v=a**b
                else: raise ValueError('不支持的运算符')
                return number(v,'公式结果')
            if isinstance(n, ast.Call) and isinstance(n.func,ast.Name) and not n.keywords:
                args=[sub(x) for x in n.args]; name=n.func.id
                if name in ('min','max') and 1<=len(args)<=8: return (min if name=='min' else max)(args)
                if name=='abs' and len(args)==1: return abs(args[0])
                if name in ('ceil','floor','round') and len(args)==1:
                    return args[0].to_integral_value(rounding={'ceil':ROUND_CEILING,'floor':ROUND_FLOOR,'round':ROUND_HALF_UP}[name])
                raise ValueError('函数仅支持min/max/abs/ceil/floor/round及其规定参数')
            if isinstance(n,ast.IfExp) and isinstance(n.test,ast.Compare) and len(n.test.ops)==1:
                a,b=sub(n.test.left),sub(n.test.comparators[0]); op=n.test.ops[0]
                checks={ast.Lt:a<b,ast.LtE:a<=b,ast.Gt:a>b,ast.GtE:a>=b,ast.Eq:a==b,ast.NotEq:a!=b}
                if type(op) not in checks: raise ValueError('分段条件仅支持数值比较')
                return sub(n.body if checks[type(op)] else n.orelse)
            raise ValueError('不支持此表达式；不能访问属性、文件或执行代码')
        return number(walk(self.tree.body),'公式结果')


def variables(source, reserved):
    env={}
    for line in source.splitlines():
        if not line.strip(): continue
        if '=' not in line: raise ValueError('变量按每行 name = 数值或公式 填写')
        name,expr=map(str.strip,line.split('=',1))
        if not re.fullmatch(r'[A-Za-z][A-Za-z0-9_]{0,31}',name) or name in reserved or name in env:
            raise ValueError('变量名无效、重复或占用保留名称：'+name)
        if len(env)>=24: raise ValueError('最多24个变量')
        # Only earlier variables are available: forward and cyclic dependencies are rejected.
        env[name]=Expression(expr).run(env)
    return env


def compute(s):
    vals=s['values']
    def value(key,label,minimum=None,integer=False):
        v=number(vals.get(key,''),label)
        if minimum is not None and v<minimum: raise ValueError(label+'低于允许范围')
        if integer and v!=v.to_integral_value(): raise ValueError(label+'必须是整数')
        return v
    rows=[]; metrics={}; kind=s['kind']; unit=s['unit'].strip()
    if kind=='experience':
        start=value('start','起始等级',1,True); target=value('target','目标等级',1,True)
        if target<start or target>10000 or target-start>500: raise ValueError('目标等级须不低于起始等级，最大10000，跨度不超过500')
        current=value('current','当前级内经验',0)
        expression=Expression(s['formula']); env=variables(s['variables'],{'L'})
        rounding={'ceil':ROUND_CEILING,'floor':ROUND_FLOOR,'round':ROUND_HALF_UP}[s['rounding']]
        total=D(0);series_need=[];series_total=[]
        for level in range(int(start),int(target)):
            raw=expression.run(dict(env,L=D(level)))
            if raw<=0: raise ValueError(f'{level}级所需经验必须大于0')
            need=raw.to_integral_value(rounding=rounding)
            if need<=0: raise ValueError(f'{level}级经验取整后必须大于0')
            if level==int(start) and current>=need: raise ValueError('当前级内经验须小于本级升级需求；请先调整等级')
            total=number(total+need)
            rows.append([str(level),display(need),display(total)])
            series_need.append([str(level),display(need)])
            series_total.append([str(level),display(total)])
        remaining=max(D(0),total-current) if target>start else D(0)
        metrics={'累计所需经验':display(total),'剩余经验':display(remaining)}
        query_raw=str(vals.get('query','')).strip()
        query_level=int(value('query','查看等级',1,True)) if query_raw else int(start)
        if query_level>10000: raise ValueError('查看等级最大10000')
        query_need=expression.run(dict(env,L=D(query_level)))
        if query_need<=0: raise ValueError(f'{query_level}级所需经验必须大于0')
        query_need=query_need.to_integral_value(rounding=rounding)
        if query_need<=0: raise ValueError(f'{query_level}级经验取整后必须大于0')
        query_total=D(0)
        if query_level>int(start):
            if query_level-int(start)>5000: raise ValueError('查看等级与起始等级跨度过大')
            for lv in range(int(start),query_level):
                raw=expression.run(dict(env,L=D(lv)))
                query_total=number(query_total+raw.to_integral_value(rounding=rounding))
        level_query=dict(level=str(query_level),need=display(query_need),cumulative=display(query_total),
                         share=display((query_total/total*100).quantize(D('0.1'),rounding=ROUND_HALF_UP)) if total and query_level>int(start) else '0',
                         inRange='1' if int(start)<=query_level<int(target) else '0')
        if vals.get('reward','').strip():
            reward=value('reward','每次行动经验')
            if reward<=0: raise ValueError('每次行动经验必须大于0')
            actions=(remaining/reward).to_integral_value(rounding=ROUND_CEILING)
            metrics['行动次数']=display(actions)
            if vals.get('minutes','').strip():
                minutes=value('minutes','每次行动分钟')
                if minutes<=0: raise ValueError('每次行动分钟必须大于0')
                metrics['总分钟']=display(actions*minutes)
        elif vals.get('minutes','').strip(): raise ValueError('计算时间前请填写每次行动经验')
        columns=['等级 L → L+1','本级经验','累计经验']; unit='经验'; x_label='等级 L'; y_label='经验'
        series=[dict(key='need',label='本级升级经验',points=series_need),dict(key='total',label='累计经验',points=series_total)]
        assumptions='每级先取整再累计；行动经验跨级保留，不考虑突破门槛、等待或每日上限。'
    elif kind=='profit':
        if not unit: raise ValueError('请填写统一计价货币，所有金额须使用同一币种')
        quantity=value('quantity','产量',0); price=value('price','单价',0); ratio=value('sold','售出比例',0)
        if ratio>1: raise ValueError('售出比例应在0至1之间')
        material=value('material','材料总成本',0); fixed=value('fixed','其他总成本',0)
        income=number(quantity*price*ratio); cost=number(material+fixed); profit=number(income-cost)
        money=lambda n:format(n.quantize(D('.01'),rounding=ROUND_HALF_UP),'.2f')
        metrics={'总收入':money(income),'总成本':money(cost),'净收益':money(profit)}
        if vals.get('hours','').strip():
            hours=value('hours','耗时小时')
            if hours<=0: raise ValueError('耗时小时必须大于0')
            metrics['每小时净收益']=money(number(profit/hours))
        rows=[['收入',money(income)],['成本',money(cost)],['净收益',money(profit)]]
        columns=['项目',unit]; x_label='项目'; y_label=unit
        assumptions='未售库存不计现金收入；全部金额以所填同一币种计价，结果按四舍五入保留两位小数。'
    else:
        if not unit: raise ValueError('请填写结果单位')
        start=value('start','扫描起点'); end=value('end','扫描终点'); step=value('step','扫描步长')
        if step<=0 or end<start: raise ValueError('步长必须大于0，终点须不小于起点')
        intervals=(end-start)/step
        if intervals>=500: raise ValueError('扫描最多500个点')
        count=int(intervals)+1
        expression=Expression(s['formula']); env=variables(s['variables'],{'x'})
        for i in range(count):
            x=start+step*i; result=expression.run(dict(env,x=x)); rows.append([display(x),display(result)])
        ys=[D(row[1]) for row in rows]; metrics={'最小值':display(min(ys)),'最大值':display(max(ys)),'点数':str(count)}
        columns=['x',unit]; x_label='x'; y_label=unit
        assumptions='自定义变量为无量纲数值，结果单位由作者声明；不自动推导量纲或换算货币。变量只能引用前面已定义的变量。'
    result=dict(metrics=metrics,rows=rows,columns=columns,unit=unit,xLabel=x_label,yLabel=y_label,assumptions=assumptions)
    if kind=='experience': result.update(series=series,levelQuery=level_query)
    return result


def calculate(data):
    validate(data)
    results=[]
    with localcontext() as ctx:
        ctx.prec=50
        for s in data['scenarios']:
            result=dict(id=s['id'],name=s['name'],kind=s['kind'])
            try: result.update(compute(s))
            except (ValueError,DecimalException,OverflowError,RecursionError) as e:
                result['error']=str(e) if isinstance(e,ValueError) else '计算超出支持范围，请缩小参数'
            results.append(result)
    return dict(results=results)
