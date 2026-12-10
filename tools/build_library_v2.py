"""
由咨询端《新华人寿·方案管理指标库_v2.xlsx》生成前端指标库配置（只读源文件）：
  - 02 常用指标库 → common（常用指标，只读层）
  - 03 基础本体   → ontologies（基础指标页；可用于构建自定义指标）
  - 04 维度库     → dimensions / categoryDims（指标分类 × 过滤维度）
  - 05 参数登记   → params；06 阈值档位 → tiers；07 枚举值 → 维度取值
  - 08、09 为统计表，不导入
并把上一版 standard-library.json 中与新维度含义相同的筛选项（保单筛选 D04、人员筛选 D05）取值对齐到 07 的新枚举值（ALIGN，对不上的不动）。
上一版 json 的基础指标（IDX-xx）、指标维度、机构清单保持不变，供已有方案与自定义指标回显。

工作表按表名末段识别，列按表头名称识别，不依赖列位置。脚本只读 xlsx，不执行其中任何内容。
用法（在 前端设计稿 目录下）：
  python3 -I tools/build_library_v2.py tools/source/新华人寿·方案管理指标库_v2.xlsx prototype/src/mock/standard-library-v2.json prototype/src/mock/standard-library.json
第三个参数（上一版 json）可省略，省略时不做筛选项取值对齐。咨询端更新指标库后重跑即可；LEGACY、IMPORT_IDS 两张对照为项目侧维护，更新时一并核对。
"""
import json, re, sys
from pathlib import Path
import openpyxl

src, out = sys.argv[1], sys.argv[2]
old_path = sys.argv[3] if len(sys.argv) > 3 else None
wb = openpyxl.load_workbook(src, data_only=True, read_only=True)
issues = []

def sheet(key):
    ws = [w for w in wb.worksheets if w.title.split()[0] == key][0]
    rows = [['' if c is None else str(c).strip() for c in r] for r in ws.iter_rows(values_only=True)]
    head = rows[2]
    return [dict(zip(head, r)) for r in rows[3:] if r and r[0]]

split = lambda s, sep='；': [x.strip() for x in re.split(sep, s) if x.strip()]
ALL_CHANNELS = ['个险', '团险', '银代', '收展']
def channels(s):
    return ALL_CHANNELS[:] if s in ('全渠道', '') else [c for c in re.split(r'[＋+、]', s) if c]

# ---------- 07 枚举值 ----------
enum = {}
for r in sheet('07'):
    e = enum.setdefault(r['维度编码'], {'name': r['维度项'], 'values': [], 'multi': False})
    if not r['取值类别'].startswith('维度值'): continue      # 指标变体不参与过滤
    if '可多选' in r['取值类别']: e['multi'] = True
    if r['枚举值'] not in e['values']: e['values'].append(r['枚举值'])
# 不作为可选取值的占位项：全部××、不限、全国（即“不筛选”）
placeholder = lambda v: v.startswith('全部') or v in ('不限', '全国', '/')

# ---------- 04 维度库 ----------
# 与系统已有“统计范围 / 统计期间 / 统计方式 / 适用机构”重叠的口径维度：登记在维度清单中，但不作为本体的可选过滤维度（见说明文档）
OVERLAP = {'Q-03': '统计期间', 'Q-04': '统计期间', 'Q-05': '统计范围', 'Q-06': '统计范围', 'Q-07': '统计范围',
           'R-01': '统计范围', 'R-02': '统计范围', 'R-03': '适用机构与统计范围', 'R-04': '适用机构与统计范围', 'R-05': '适用机构与统计范围', 'R-06': '适用机构与统计范围'}
dims, cat_dims = {}, {}
for r in sheet('04'):
    code, cat = r['维度编码'], r['指标分类']
    cat_dims.setdefault(cat, []).append(code)
    d = dims.setdefault(code, {'code': code, 'name': r['维度名称'], 'channels': channels(r['适用渠道']), 'channelScope': r['适用渠道'], 'multi': False,
                               'defaultValue': r['默认值'], 'valueType': r['值域类型'], 'categories': [], 'values': [], 'overlap': OVERLAP.get(code)})
    d['categories'].append(cat)
    if r['是否多选'] == '是': d['multi'] = True
    if r['适用渠道'] != d['channelScope']:
        issues.append(f"维度 {code} {d['name']} 适用渠道不一致：{d['channelScope']} / {r['适用渠道']}（{cat}）")
        d['channels'] = sorted(set(d['channels']) | set(channels(r['适用渠道'])), key=ALL_CHANNELS.index); d['channelScope'] = '；'.join(dict.fromkeys([d['channelScope'], r['适用渠道']]))
for code, d in dims.items():
    e = enum.get(code)
    if e:
        d['values'] = [v for v in e['values'] if not placeholder(v)]
        d['multi'] = d['multi'] or e['multi']
    else:
        issues.append(f"维度 {code} {d['name']}（{d['valueType']}）无枚举值")
    if not d['overlap']: del d['overlap']
selectable = lambda code: code in dims and not dims[code].get('overlap') and len(dims[code]['values']) >= 1
CATS = [c for c in cat_dims if c != '全类别']
GLOBAL = [c for c in cat_dims.get('全类别', []) if selectable(c)]

# ---------- 05 参数、06 阈值档位 ----------
def num(s):
    s = s.replace(',', '').replace('，', '')
    return (float(s) if '.' in s else int(s)) if re.fullmatch(r'-?\d+(\.\d+)?', s) else None
params = [{'id': r['参数编码'], 'name': r['参数名称'], 'channels': channels(r['适用渠道']), 'channelScope': r['适用渠道'], 'kind': r['参数类别'], 'unit': r['单位'],
           'note': r['口径说明'], 'type': r['参数类型'], 'defaultText': r['默认值'], 'defaultValue': num(r['默认值'])} for r in sheet('05')]
param_ids = {p['id'] for p in params}
tiers = [{'id': r['档位编码'], 'param': r['参数编码'], 'anchor': r['主锚点'], 'seq': int(r['档位序号']), 'op': r['比较符'], 'min': num(r['下限']), 'max': num(r['上限']), 'label': r['档位标签'],
          'unit': r['单位'], 'indicators': split(r['关联指标编码'], '、'), 'note': r['适用说明'], 'level': r['适用层级'], 'channels': channels(r['适用渠道']), 'channelScope': r['适用渠道'], 'combine': r['组合方式']} for r in sheet('06')]

# ---------- 03 基础本体 ----------
AGG = {'求和': 'SUM', '去重计数': 'COUNT DISTINCT', '计数': 'COUNT', '比率': 'RATIO', '平均值': 'AVG', '加权': 'RATIO', '最小值': 'MIN', '最大值': 'MAX'}
PART = [('object', '统计对象'), ('measure', '算什么量'), ('anchor', '时间锚点'), ('scope', '范围')]
def parts(text):
    m = re.fullmatch(r'统计对象：(.*?)；算什么量：(.*?)；时间锚点：(.*?)；范围：(.*)', text, re.S)
    return dict(zip([k for k, _ in PART], [x.strip().rstrip('。') for x in m.groups()])) if m else None
# 需导入数据的本体：活动量类，以及来源系统无逐笔记录的出勤、参会、培训、客户拜访与活动、投标类（项目侧维护）
IMPORT_IDS = {'B-HR-07', 'B-HR-08', 'B-HR-09', 'B-HR-11', 'B-HR-15', 'B-PN-03', 'B-PN-04', 'B-PN-06', 'B-PN-07', 'B-OR-04', 'B-CS-05', 'B-CS-06'}
# 业绩类本体（适用业绩认定时间与险种折算）：保费类求和口径、保单件数、FYC
PERF_EXTRA = {'B-CS-01', 'B-CS-02', 'B-CS-03', 'B-CM-01'}
onts = []
for r in sheet('03'):
    code, cat = r['本体编码'], r['指标类别']
    p = parts(r['本体定义（对象＋量＋时间锚点＋范围）'])
    if not p: issues.append(f"本体 {code} 定义未按四段写，整段显示")
    onts.append({'id': code, 'name': r['本体名称'], 'category': cat, 'definition': r['本体定义（对象＋量＋时间锚点＋范围）'], 'parts': p, 'unit': r['计量单位'].replace('％', '%'),
                 'aggregateLabel': r['默认聚合'], 'aggregate': AGG.get(r['默认聚合'], r['默认聚合']),
                 'perf': (cat == '保费类' and r['默认聚合'] == '求和') or code in PERF_EXTRA,
                 'dataStatus': 'import' if cat == '活动量类' or code in IMPORT_IDS else 'mapped',
                 'dims': [c for c in cat_dims.get(cat, []) if selectable(c)] + [c for c in GLOBAL if c not in cat_dims.get(cat, [])], 'extraDims': [], 'usedBy': []})
ont = {o['id']: o for o in onts}

# ---------- 02 常用指标 ----------
def norm(s):
    return s.translate(str.maketrans({'（': '(', '）': ')', '＋': '+', '－': '-', '−': '-', '÷': '/', '×': '*'}))
def simple_formula(combo, objects):
    """组合定义为“若干不同本体的加减乘除”时，转为复合指标公式；否则返回 None。竖线、逗号之后的文字为口径备注。"""
    head = re.split(r'[｜，；]', combo)[0]
    s = re.sub(r'\*\s*100%\s*$', '', norm(head)).strip()
    pos, outp, used, notes = 0, [], [], []
    tok = re.compile(r'\s*(?:(B-[A-Z]{2}-\d{2})\s*([^\s()+\-*/]*)(\([^()B]*\))?|([()+\-*/]))')
    while pos < len(s):
        m = tok.match(s, pos)
        if not m: return None
        pos = m.end()
        if m.group(1):
            if m.group(1) not in ont or m.group(1) in used: return None
            used.append(m.group(1)); outp.append(f"[{ont[m.group(1)]['name']}]")
            if m.group(3): notes.append(f"{ont[m.group(1)]['name']}{m.group(3).replace('(', '（').replace(')', '）')}")
        else:
            outp.append({'/': '÷', '*': '×', '+': '＋', '-': '－'}.get(m.group(4), m.group(4)))
    if len(used) < 2 or set(used) - set(objects): return None
    text = ' '.join(outp).replace('( ', '(').replace(' )', ')')
    return {'text': text, 'refs': {ont[c]['name']: c for c in used}, 'notes': notes}

# 人工在组合编辑器中试配通过的条目。来源口径变动后须重新核对。
trial_formulas = json.loads((Path(__file__).parent / 'source' / '已试配组合公式.json').read_text(encoding='utf-8'))
common = []
for r in sheet('02'):
    code = r['指标编码']
    objects = split(r['对象编码'])
    for o in objects:
        if o not in ont: issues.append(f"{code} 对象编码 {o} 不在 03")
        else: ont[o]['usedBy'].append(code)
    pcodes = split(r['参数（见 05）'])
    for p in pcodes:
        if p not in param_ids: issues.append(f"{code} 参数 {p} 不在 05")
    bcodes, bvals = split(r['过滤维度编码']), split(r['过滤维度取值'])
    if len(bcodes) != len(bvals): issues.append(f"{code} 过滤维度编码与取值个数不一致")
    main = ont.get(objects[0]) if objects else None
    bound, preset, notes = [], {}, []
    for c, v in zip(bcodes, bvals):
        d = dims.get(c)
        if not d: issues.append(f"{code} 过滤维度 {c} 不在 04"); continue
        if r['指标分类'] not in d['categories'] and '全类别' not in d['categories']: issues.append(f"{code}（{r['指标分类']}）绑定了本类维度集之外的 {c} {d['name']}")
        is_default = v == d['defaultValue'] or placeholder(v)
        vals = split(v, '、')
        known = all(x in d['values'] for x in vals)
        b = {'code': c, 'name': d['name'], 'value': v, 'isDefault': is_default}
        bound.append(b)
        if is_default: continue
        if d.get('overlap') or not known:
            notes.append({'code': c, 'name': d['name'], 'value': v, 'why': f"由方案的{d['overlap']}设置" if d.get('overlap') else '取值不在枚举值内'})
            if not d.get('overlap') and not known: issues.append(f"{code} {c} {d['name']} 取值“{v}”不在 07 枚举值内")
            continue
        preset[d['name']] = v
        if main and c not in main['dims'] and c not in main['extraDims']: main['extraDims'].append(c)   # 照实际绑定带出
    kind = r['对象类型']
    formula = simple_formula(r['组合定义'], objects) if kind == '组合' else None
    if formula and preset: formula = None                   # 组成本体带有非默认过滤条件的，不转公式
    mode = 'ontology' if kind == '本体' else 'ratio' if formula else 'complex'
    if mode == 'ratio':                                     # 公式不逐项带过滤维度，备注原样保留
        notes += [{'code': '', 'name': '组成说明', 'value': n, 'why': ''} for n in formula['notes']]
    org = r['机构范围']
    common.append({
        'id': code, 'name': r['指标名称'], 'category': r['指标分类'], 'orgScope': org, 'orgs': [] if org in ('全国', '总公司') else split(org, '、'),
        'channelScope': r['渠道范围'], 'channels': channels(r['渠道范围']), 'alias': split(r['指标别称/关键词'], '、'), 'definition': r['指标定义'],
        'objects': objects, 'objectType': kind, 'mode': mode, 'aggregateLabel': r['指标取数聚合'], 'aggregate': AGG.get(r['指标取数聚合'], r['指标取数聚合']),
        'bound': bound, 'preset': preset, 'notes': notes, 'combo': r['组合定义'] or None, **({'formula': {'text': formula['text'], 'refs': formula['refs']}} if mode == 'ratio' else {}),
        'threshold': r['阈值（方案判定门槛）'], 'params': pcodes, 'tiers': [t['id'] for t in tiers if code in t['indicators']], 'unit': r['计量单位'].replace('％', '%'), 'period': r['适用期间'],
        'dataStatus': 'import' if any(ont[o]['dataStatus'] == 'import' for o in objects if o in ont) else 'mapped',
    })
for c in common:
    trial = trial_formulas.get(c['id'])
    if not trial or c['mode'] != 'complex':
        continue
    if any(trial[key] != c[key] for key in ('definition', 'combo', 'bound', 'params', 'unit')) or any(
            ref not in ont or ont[ref]['name'] != name for name, ref in trial['refs'].items()):
        issues.append(f"{c['id']} 组合口径或本体已变更，使用前请重新试配")
        continue
    c['mode'] = 'formula'
    c['formula'] = {k: trial[k] for k in ('text', 'refs')}

ids = [c['id'] for c in common] + [o['id'] for o in onts]
if len(ids) != len(set(ids)): issues.append('存在重复编码')
for t in tiers:
    if t['param'] not in param_ids: issues.append(f"档位 {t['id']} 参数 {t['param']} 不在 05")
    for i in t['indicators']:
        if i not in ids: issues.append(f"档位 {t['id']} 关联指标 {i} 不在 02")
for o in onts:
    o['dims'] = o['dims'] + o.pop('extraDims')

# ---------- 上一版基础指标（IDX）与新库的对应：项目侧比对结果，None = 新库无对应 ----------
LEGACY = {
    'IDX-01': 'A-01', 'IDX-02': None, 'IDX-03': None, 'IDX-04': 'A-10', 'IDX-05': 'C-01', 'IDX-06': 'A-21', 'IDX-07': 'A-08', 'IDX-08': 'E-01', 'IDX-09': 'B-52', 'IDX-10': 'B-HR-04',
    'IDX-11': 'B-35', 'IDX-12': 'B-36', 'IDX-13': 'B-01', 'IDX-14': 'B-42', 'IDX-15': 'B-39', 'IDX-16': 'B-HR-07', 'IDX-17': 'B-51', 'IDX-18': 'B-HR-05', 'IDX-19': 'B-HR-06', 'IDX-20': 'B-HR-11',
    'IDX-21': None, 'IDX-22': 'F-07', 'IDX-23': 'H-12', 'IDX-24': 'H-13', 'IDX-25': 'H-20', 'IDX-26': 'B-PN-04', 'IDX-27': 'B-15', 'IDX-28': 'B-04', 'IDX-29': 'B-23', 'IDX-30': 'B-53',
    'IDX-31': 'D-04', 'IDX-32': 'B-PN-02', 'IDX-33': 'B-14', 'IDX-34': 'F-01', 'IDX-35': 'G-02', 'IDX-36': None, 'IDX-37': None, 'IDX-38': None, 'IDX-39': 'A-35', 'IDX-40': None,
    'IDX-42': 'B-77', 'IDX-43': 'B-26', 'IDX-44': 'B-16', 'IDX-45': 'A-37', 'IDX-46': 'A-36', 'IDX-47': None, 'IDX-48': 'B-43', 'IDX-49': 'C-02', 'IDX-50': 'B-73', 'IDX-51': 'B-44',
    'IDX-52': 'B-45', 'IDX-53': 'B-46', 'IDX-54': 'B-48', 'IDX-55': 'B-HR-09', 'IDX-56': 'B-OR-03', 'IDX-57': 'B-PN-03', 'IDX-58': 'C-03', 'IDX-59': 'B-CM-02', 'IDX-60': 'A-14',
    'IDX-61': 'A-16', 'IDX-62': 'A-21', 'IDX-64': 'A-17', 'IDX-65': None, 'IDX-66': 'B-03',
}
# 无对应项的相近指标（供咨询端判断是否补入）
NEAR = {
    'IDX-02': '相近：A-02 新单规模保费（期交+趸交），新库不再单分“新单期交”', 'IDX-03': '相近：A-04 趸交保费（按缴费年期=趸交取数），新库无“规模保费-新单趸交”一条',
    'IDX-21': '相近：B-52 新增人力；新库无按推荐关系统计的“增员人数”', 'IDX-36': '新库仅在 Q-01 继续率维度中有“退保率”取值，无对应指标', 'IDX-37': '相近：F-06 二次最终月未收回保费（仅二次最终月时点）',
    'IDX-38': '新库无管理津贴、主任津贴、增员奖合计口径', 'IDX-40': '新库无排名类指标', 'IDX-47': '相近：B-78 团队实动系数（实动人力÷规模人力），口径不同',
    'IDX-65': '相近：B-37 达鑫人力（人力达成状态=达标）；新库无“判定指标+阈值”的通用达标人力',
}
names = {c['id']: c['name'] for c in common} | {o['id']: o['name'] for o in onts}
legacy = {k: {'to': v, 'toName': names.get(v) if v else None, **({'note': NEAR[k]} if k in NEAR else {})} for k, v in LEGACY.items()}
for k, v in LEGACY.items():
    if v and v not in names: issues.append(f"LEGACY {k} → {v} 不存在")

result = {
    'source': '新华人寿·方案管理指标库_v2（02 常用指标库、03 基础本体、04 维度库、05 参数登记、06 阈值档位、07 枚举值）',
    'categories': CATS, 'categoryDims': cat_dims, 'dimensions': list(dims.values()), 'ontologies': onts, 'common': common, 'params': params, 'tiers': tiers, 'legacy': legacy,
}
json.dump(result, open(out, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

# ---------- 筛选项取值对齐（上一版 json 的 dimensions） ----------
if old_path:
    lib = json.load(open(old_path, encoding='utf-8'))
    ALIGN = {'D04-02': 'P-06', 'D04-03': 'P-01', 'D04-06': 'P-02', 'D04-10': 'P-07', 'D04-28': 'P-03', 'D04-29': 'P-04', 'D04-30': 'P-05',
             'D05-04': 'O-04', 'D05-10': 'O-04', 'D05-11': 'O-04', 'D05-25': 'O-10', 'D05-37': 'O-08'}   # 机构（D05-28、D04-26）沿用现有机构清单
    changed = []
    for d in lib['dimensions']:
        code = ALIGN.get(d['id'])
        if not code: continue
        vals = [v for v in dims[code]['values'] if not v.startswith('≠')]      # “≠××”是排除写法，筛选项用“不属于”表达
        lost = [o['value'] for o in (d.get('options') or []) if o['value'] not in vals]
        if lost: issues.append(f"筛选项 {d['id']} 原取值 {lost} 不在新枚举值内，保留原取值"); vals += lost
        if [o['value'] for o in (d.get('options') or [])] != vals: changed.append(f"{d['id']} {d['name']} {len(d.get('options') or [])}→{len(vals)}")
        d['options'] = [{'value': v, 'label': v} for v in vals]
        d['origin'] = f"指标库枚举值 {code}"
    json.dump(lib, open(old_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('筛选项取值对齐', changed)

from collections import Counter
print('常用指标', len(common), Counter(c['mode'] for c in common), '本体', len(onts), '维度', len(dims), '参数', len(params), '档位', len(tiers))
print('简单比率', [(c['id'], c['name'], c['formula']['text']) for c in common if c['mode'] == 'ratio'])
print('复杂组合', [(c['id'], c['name']) for c in common if c['mode'] == 'complex'])
print('不预设的绑定取值', [(c['id'], n['name'], n['value'], n['why']) for c in common for n in c['notes'] if n['code']])
print('无对应旧指标', [k for k, v in LEGACY.items() if not v])
print('需导入', [o['id'] for o in onts if o['dataStatus'] == 'import'])
print('问题', len(issues)); [print('  ', x) for x in issues]
