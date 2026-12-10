"""
由咨询端《新华人寿·方案管理指标库.xlsx》更新前端标准库配置（只读源文件）：
  - 02 指标本体  → 基础指标（indicators）
  - 03 指标维度  → 各指标类别适用的指标维度（基础指标的可选维度）
  - 枚举值（原 07，更新版为 06）→ 指标维度取值；并对齐含义相同的筛选项（保单、人员属性）取值；ORG-01 机构 → 机构清单
  筛选项（保单筛选、人员筛选）：在标准维度库基础上与指标库枚举值统一名称与取值，补入缺项，移出非属性项（见下方“筛选项”一节）。
  01 指标库、04 指标口径、05 参数、06 阈值、02A 组合本体暂不导入（见设计说明）。
  另补充 2 个现有方案已使用、指标库尚未收录的基础指标（达标人力、出勤率），见 SUPPLEMENT。
  工作表按名称识别（“指标本体”“指标维度”“枚举值”），列按表头名称识别，不依赖序号与列位置。
  汇总方式：表内为中文（求和、去重计数…），界面按中文展示（aggregateLabel），程序内部沿用代码（aggregate）。
用法：python3 -I tools/build_library_from_xlsx.py tools/source/新华人寿·方案管理指标库更新.xlsx prototype/src/mock/standard-library.json
"""
import json, re, sys
import openpyxl

src, out = sys.argv[1], sys.argv[2]
wb = openpyxl.load_workbook(src, data_only=True)

def rows(key, start):
    ws = [w for w in wb.worksheets if w.title.split()[-1] == key][0]
    return [['' if c is None else str(c).strip() for c in r] for r in ws.iter_rows(min_row=start, values_only=True)]

# ---------- 07 枚举值：只取“维度值”，占位项（全部X、/）不作为可选值 ----------
enum = {}        # 维度编码 → {name, values, multi, hier}
for code, name, val, vtype, desc, _src, status in (r[:7] for r in rows('枚举值', 4)):
    if not code or status != '有效': continue
    e = enum.setdefault(code, {'name': name, 'values': [], 'multi': False, 'hier': False})
    if not vtype.startswith('维度值'): continue          # 指标变体、参数值、计量单位不参与维度筛选
    if '可多选' in vtype: e['multi'] = True
    if '层级' in vtype: e['hier'] = True
    if val == '/' or val.startswith('全部') or '占位' in desc: continue
    if val not in e['values']: e['values'].append(val)

# ---------- 03 指标维度：类别 × 维度 ----------
cat_dims = {}    # 类别 → [维度编码]
dim_meta = {}    # 维度编码 → {name, multi}
for cat, code, name, apply_, _req, multi, _default, *_ in rows('指标维度', 4):
    if not cat or apply_ != '是': continue
    cat_dims.setdefault(cat, []).append(code)
    dim_meta[code] = {'name': name, 'multi': multi == '是' or enum.get(code, {}).get('multi', False)}

# 设计判断（与 03 的差异，均在设计说明中列明）：
#  1. 出勤率（A-01）在 07 中只有“指标变体”，没有可选维度值，不作为维度展示（见第 3 条）；
#  2. 继续率（Q-01，13 个月 / 25 个月）是继续率类指标的取数口径，03 挂在人力类下，这里改挂继续率类。
#  3. 可选取值不足两个的维度（如营业部）没有选择意义，不展示。
SKIP_DIMS = {c for c in dim_meta if len(enum.get(c, {}).get('values', [])) < 2}
MOVE_DIMS = {'Q-01': {'from': '人力类', 'to': '继续率类'}}
for code, mv in MOVE_DIMS.items():
    if code in cat_dims.get(mv['from'], []):
        cat_dims[mv['from']].remove(code)
        cat_dims.setdefault(mv['to'], []).append(code)

# 定义中已固定的维度取值（不可再选）
FIXED = {
    'IDX-01': {'P-07': '新单'}, 'IDX-02': {'P-07': '新单'}, 'IDX-03': {'P-07': '新单'}, 'IDX-04': {'P-07': '新单'},
    'IDX-05': {'P-07': '新单'}, 'IDX-08': {'P-07': '新单'}, 'IDX-64': {'P-07': '新单'},
    'IDX-06': {'P-07': '续期'}, 'IDX-61': {'P-07': '续期'}, 'IDX-62': {'P-07': '续期'}, 'IDX-07': {'P-07': '复效'},
}
# 项目补充维度（指标库未收录、现有方案已使用）
EXTRA = {'IDX-05': [{'code': 'X-01', 'name': '计价口径', 'values': ['折前', '折后']}]}

ind_dims = []
used = []
for cat, codes in cat_dims.items():
    for c in codes:
        if c not in used and c not in SKIP_DIMS: used.append(c)
for c in used:
    ind_dims.append({'code': c, 'name': dim_meta[c]['name'], 'multi': dim_meta[c]['multi'], 'values': enum[c]['values'], 'source': '枚举值'})
for extra in EXTRA.values():
    for x in extra: ind_dims.append({'code': x['code'], 'name': x['name'], 'multi': False, 'values': x['values'], 'source': '项目补充'})

# ---------- 02 指标本体 ----------
PERF_CATS = ('保费类', '件数类')
inds = []
AGG = {'求和': 'SUM', '去重计数': 'COUNT DISTINCT', '计数': 'COUNT', '比率': 'RATIO', '平均值': 'AVG', '最小值': 'MIN', '最大值': 'MAX'}
AGG_LABEL = {v: k for k, v in AGG.items()}
head = rows('指标本体', 3)[0]
col = lambda r, h: r[head.index(h)]
for r in rows('指标本体', 4):
    code, name, kind, domain, definition, unit, alias, status = (col(r, h) for h in ('本体编码', '本体名称', '本体类型', '业务域', '算什么量（定义）', '计量单位', '客户别称', '状态'))
    agg_label, formula, note = col(r, '本体默认聚合'), col(r, '计算公式/分子分母'), col(r, '说明（并入／差异）')
    agg = AGG.get(agg_label, agg_label); agg_label = AGG_LABEL.get(agg, agg_label)
    if not re.match(r'IDX-\d+$', code) or status != '在用': continue
    domains = [d for d in re.split(r'[、,，]', domain) if d]
    codes = []
    for d in domains:
        for c in cat_dims.get(d, []):
            if c not in codes and c not in SKIP_DIMS: codes.append(c)
    fixed = FIXED.get(code, {})
    slices = [{'code': c, 'dimension': dim_meta[c]['name'], 'role': '定义内含（不可再配）' if c in fixed else '可选', **({'fixed': fixed[c]} if c in fixed else {})} for c in codes]
    slices += [{'code': x['code'], 'dimension': x['name'], 'role': '可选'} for x in EXTRA.get(code, [])]
    inds.append({
        'id': code, 'name': name, 'kind': kind, 'category': domains[0], 'domains': domains,
        'unit': unit.replace('％', '%'), 'aggregate': agg, 'aggregateLabel': agg_label, 'definition': definition,
        'formula': None if formula.startswith(('SUM（本体值', 'COUNT DISTINCT（本体值', 'COUNT（本体值', '求和（本体值', '去重计数（本体值', '计数（本体值')) else formula,
        'alias': None if alias in ('', '—') else alias, 'note': note or None,
        'perf': code == 'IDX-05' or (domains[0] in PERF_CATS and agg.startswith('SUM')),
        'slices': slices,
    })
# 项目补充的基础指标：现有方案已使用、指标库尚未收录，按所属类别带出指标维度（已提请咨询端补入指标库）
SUPPLEMENT = [
    {'id': 'IDX-65', 'name': '达标人力', 'kind': '派生', 'category': '人力类', 'unit': '人', 'aggregate': 'COUNT DISTINCT', 'aggregateLabel': '去重计数',
     'definition': '统计范围内判定指标达到达标阈值的人数；判定指标与阈值在指标参数中设定',
     'formula': '按人员去重计数（判定指标≥达标阈值）', 'alias': '5万P人力、万P人力、达鑫人力（非 FYC 口径时）',
     'note': '用于以 FYC 以外的指标判定达标人数，如“个人首年期交保费≥5万元的人数”；以 FYC 判定的用合格人力、绩优人力'},
    {'id': 'IDX-66', 'name': '出勤率', 'kind': '派生', 'category': '人力类', 'unit': '%', 'aggregate': 'RATIO', 'aggregateLabel': '比率',
     'definition': '实际出勤天数 / 应出勤天数（法定工作日含调休），按基本法出勤口径统计个人出勤率',
     'formula': '出勤天数 / 应出勤天数', 'alias': '出勤要求、个人出勤率',
     'note': '常用作享受前提，如新人≥60%、非新人≥40%；与参会率口径不同'},
]
for x in SUPPLEMENT:
    codes = [c for c in cat_dims.get(x['category'], []) if c not in SKIP_DIMS]
    inds.append({**x, 'domains': [x['category']], 'perf': False,
                 'slices': [{'code': c, 'dimension': dim_meta[c]['name'], 'role': '可选'} for c in codes]})
inds.sort(key=lambda i: int(i['id'][4:]))
names = {i['id']: i['name'] for i in inds}
for i in inds:
    if i['formula']: i['formula'] = re.sub(r'IDX-\d+', lambda m: names.get(m.group(0), m.group(0)), i['formula'])

# ---------- 筛选项：一套字典，两个筛选（保单筛选、人员筛选） ----------
# 原则：
#  1. 与指标维度含义相同的筛选项，名称、取值与指标库枚举值完全一致（ALIGN）；指标库有、筛选项没有的属性补入（ADD）。
#  2. 指标库没有枚举值的属性（在职状态、入司时间、业务状态、犹豫期撤单等）沿用标准维度库，清单提请咨询端补入指标库。
#  3. 不是属性的项移出筛选（RETIRED）：数据仍保留供已有配置回显，各处不再提供选择。
#     indicator = 实为“指标达到多少”，应引用指标填写门槛；conversion = 属于折算；time = 属于时间；merged = 已并入其他项。
lib = json.load(open(out, encoding='utf-8'))
ALIGN = {
    'D04-02': ('P-06', '产品'), 'D04-03': ('P-01', '险种'), 'D04-06': ('P-02', '险种类型'), 'D04-10': ('P-07', '新单／续期／复效'),
    'D05-04': ('O-04', '职级'), 'D05-10': ('O-04', None), 'D05-11': ('O-04', None), 'D05-25': ('O-10', '绩优／荣誉／聘才身份'),
    'D05-28': ('ORG-01', '机构'), 'D04-26': ('ORG-01', None),
}
RENAME = {'D04-05': '缴费年期（年数）', 'D05-03': '入司时间', 'D05-05': '年龄', 'D05-06': '学历', 'D05-07': '转正日期', 'D05-09': '签约类型', 'D05-15': '业务渠道'}
ADD = [
    {'id': 'D04-28', 'name': '主附险', 'pool': 'D04', 'group': '保单', 'enum': 'P-03', 'note': '按主险、附加险区分计入范围，如只计主险'},
    {'id': 'D04-29', 'name': '保障期限', 'pool': 'D04', 'group': '保单', 'enum': 'P-04', 'note': '按保障期限区分计入范围，如只计终身、十年期及以上'},
    {'id': 'D04-30', 'name': '缴费年期', 'pool': 'D04', 'group': '保单', 'enum': 'P-05', 'note': '按缴费年期档位选择；需要“≥N 年”这类范围时用“缴费年期（年数）”'},
    {'id': 'D05-37', 'name': '团队', 'pool': 'D05', 'group': '人员', 'enum': 'O-08', 'note': '人员所在团队的类型，如直辖组、育成组'},
]
RETIRED = {
    'D05-18': 'indicator', 'D05-21': 'indicator', 'D05-23': 'indicator', 'D05-30': 'indicator', 'D05-31': 'indicator', 'D05-32': 'indicator',
    'D05-33': 'indicator', 'D05-34': 'indicator', 'D05-35': 'indicator', 'D05-36': 'indicator',
    'D04-17': 'conversion', 'D04-18': 'conversion', 'D04-27': 'time',
    'D05-13': 'merged', 'D05-14': 'merged',
}
have = {d['id'] for d in lib['dimensions']}
for a in ADD:
    if a['id'] in have: continue
    lib['dimensions'].append({'id': a['id'], 'name': a['name'], 'pool': a['pool'], 'group': a['group'], 'valueType': 'multiEnum', 'options': None,
                              'operators': ['in', 'notIn'], 'required': False, 'note': a['note'], 'landing': '源系统直接取数', 'sourceField': '—', 'dataStatus': 'mapped'})
    ALIGN[a['id']] = (a['enum'], a['name'])
ALIGN.update({a['id']: (a['enum'], a['name']) for a in ADD})
lib['dimensions'].sort(key=lambda d: (d['id'][:3], int(d['id'][4:])))
for d in lib['dimensions']:
    d.setdefault('stdName', d['name'])                    # 标准维度库原名（九维视图行名沿用）
    code, name = ALIGN.get(d['id'], (None, None))
    if code:
        if code != 'ORG-01': d['options'] = [{'value': v, 'label': v} for v in enum[code]['values']]
        d['enumSource'] = code
        if name: d['name'] = name
    if d['id'] in RENAME: d['name'] = RENAME[d['id']]
    if d['id'] == 'D05-25': d['valueType'] = 'multiEnum'; d['operators'] = ['in', 'notIn']
    d['origin'] = f"指标库枚举值 {code}" if code else '标准维度库'
    if d['id'] in RETIRED: d['retired'] = RETIRED[d['id']]
    else: d.pop('retired', None)

result = {
    'source': {'dimensions': '标准维度库', 'indicators': '新华人寿·方案管理指标库（02 指标本体、03 指标维度、06 枚举值）'},
    'categories': list(cat_dims.keys()),
    'indicatorDimensions': ind_dims,
    'indicators': inds,
    'dimensions': lib['dimensions'],
    'orgs': enum.get('ORG-01', {}).get('values', []),
}
json.dump(result, open(out, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('indicators', len(inds), 'indicatorDimensions', len(ind_dims), [(d['name'], len(d['values'])) for d in ind_dims])
print('filters', len([d for d in lib['dimensions'] if not d.get('retired')]), 'retired', len([d for d in lib['dimensions'] if d.get('retired')]))
print('orgs', len(result['orgs']))
print('perf', [i['id'] for i in inds if i['perf']])
