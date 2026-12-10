"""
从咨询端两份标准文件生成前端标准库样例数据（只读源文件）：
  - 方案管理系统_结构化维度V3.1.xlsx：D04 保单筛选维度池、D05 激励对象筛选维度池
  - 方案管理指标字典_指标本体·维度·全量口径（V2）.xlsx：指标本体、指标维度、全量口径（V2 为 V3.1 中 D03 的更新版）
输出：prototype/src/mock/standard-library.json
用法：python3 -I tools/build_library.py <V3.1路径> <V2路径> <输出json>
"""
import json, re, sys
import openpyxl

v31, v2, out = sys.argv[1], sys.argv[2], sys.argv[3]

def status_of(text):
    t = str(text or '')
    if '平台缺口' in t: return 'gap'
    if '平台直取' in t or '平台派生' in t: return 'mapped'
    return 'pending'

def ops_of(text):
    t = str(text or '')
    m = []
    for sym, op in [('∉', 'notIn'), ('∈', 'in'), ('≠', 'ne'), ('≥', 'gte'), ('≤', 'lte'), ('>', 'gt'), ('<', 'lt'), ('区间', 'between'), ('等于', 'eq'), ('=', 'eq'), ('包含', 'contains')]:
        if sym in t and op not in m: m.append(op)
    return m or ['eq']

def vtype_of(t, opts):
    t = str(t or '')
    if '是/否' in t: return 'bool'
    if '日期' in t or '年月' in t: return 'dateRange'
    if '多选' in t: return 'multiEnum'
    if '单选' in t or '枚举' in t: return 'enum'
    if '数' in t or '百分比' in t: return 'number'
    return 'text'

def options_of(s, vtype):
    if vtype not in ('enum', 'multiEnum'): return None
    s = str(s or '')
    if '如' in s or '代码' in s or '按' in s: return None   # 字典型，取值来自码表
    parts = [p.strip() for p in re.split(r'[／/；;、]', s) if p.strip()]
    return [{'value': p, 'label': p} for p in parts] if 1 < len(parts) <= 12 else None

wb = openpyxl.load_workbook(v31, read_only=True, data_only=True)
dims = []
for r in wb['06 D04 保单筛选 维度池'].iter_rows(values_only=True):
    if r[0] and str(r[0]).startswith('D04-'):
        vt = vtype_of(r[2], r[3])
        dims.append({'id': r[0], 'name': r[1], 'pool': 'D04', 'group': '保单', 'valueType': vt, 'options': options_of(r[3], vt),
                     'operators': ['isTrue', 'isFalse'] if vt == 'bool' else ops_of(r[4]), 'required': str(r[5]) == '是',
                     'note': r[7], 'landing': r[8], 'sourceField': r[9], 'dataStatus': status_of(r[8])})
section = '人员'
for r in wb['07 D05 激励对象筛选 维度池'].iter_rows(values_only=True):
    if r[0] and str(r[0]).startswith('二、'): section = '组织'
    if r[0] and str(r[0]).startswith('D05-'):
        vt = vtype_of(r[3], r[4])
        dims.append({'id': r[0], 'name': r[1], 'pool': 'D05', 'group': section, 'objectCodes': r[2], 'valueType': vt, 'options': options_of(r[4], vt),
                     'operators': ['isTrue', 'isFalse'] if vt == 'bool' else ops_of(r[8]), 'note': r[11], 'landing': r[12], 'sourceField': r[13],
                     'indicatorRef': r[15], 'dataStatus': status_of(r[12])})

wb2 = openpyxl.load_workbook(v2, read_only=True, data_only=True)
inds = []
for r in list(wb2['01 指标本体'].iter_rows(values_only=True))[1:]:
    if r[0] and str(r[0]).startswith('IDX'):
        inds.append({'id': r[0], 'name': r[1], 'category': r[2], 'unit': str(r[3]).replace('％', '%'), 'aggregate': r[4], 'definition': r[5], 'alias': r[6], 'frequency': r[7]})

slices = {}
for r in list(wb2['02 指标维度'].iter_rows(values_only=True))[1:]:
    if not r[0] or not str(r[0]).startswith('IDX'): continue
    d = slices.setdefault(r[0], {})
    e = d.setdefault(r[2], {'dimension': r[2], 'role': r[3], 'values': []})
    if r[4] and r[4] not in e['values']: e['values'].append(r[4])
for i in inds:
    i['slices'] = list(slices.get(i['id'], {}).values())

rows = list(wb2['03 全量口径清单'].iter_rows(values_only=True))
head = rows[0]
slice_cols = list(head[3:15])   # 险种类 … 计价口径（不含计量单位）
calibers = []
for r in rows[1:]:
    if not r[0] or not str(r[0]).startswith('C'): continue
    sl = {slice_cols[k]: r[3 + k] for k in range(len(slice_cols) - 1) if r[3 + k] and r[3 + k] != '不限'}
    calibers.append({'code': r[0], 'indicatorId': r[1], 'slices': sl, 'unit': r[14], 'fullName': r[15], 'evidence': r[16], 'count': r[19] if len(r) > 19 else None})

json.dump({'source': {'v31': v31.split('/')[-1], 'v2': v2.split('/')[-1]}, 'sliceDimensions': slice_cols[:-1],
           'indicators': inds, 'dimensions': dims, 'calibers': calibers}, open(out, 'w'), ensure_ascii=False, indent=1)
print(len(inds), 'indicators;', len(dims), 'dims;', len(calibers), 'calibers;', 'slice dims:', slice_cols[:-1])
