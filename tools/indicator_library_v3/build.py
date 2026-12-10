# -*- coding: utf-8 -*-
"""生成《新华人寿·方案管理指标库（重构稿）》。用法：python3 build.py 原指标库.xlsx 输出.xlsx"""
import sys, re, os, warnings
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter
import data as M
warnings.filterwarnings('ignore')
src, out = sys.argv[1], sys.argv[2]

# ---- 原 07 枚举 ----
wb0 = openpyxl.load_workbook(src, read_only=True, data_only=True)
ws07 = [w for w in wb0.worksheets if w.title.startswith('07')][0]
old = {}
for i, r in enumerate(ws07.iter_rows(values_only=True)):
    if i < 3 or not r[0]: continue
    if r[3] and str(r[3]).startswith('维度值') and r[2] not in ('/',) and not str(r[2]).startswith('全部'):
        old.setdefault(r[0], []).append(str(r[2]).strip())
enums = {}   # key -> [(value, status, source)]
for k, v in M.ENUMS.items():
    st = '沿用或整理自原枚举' if k in M.ENUM_CONFIRMED else '待确认'
    enums[k] = [(x, st, '本稿整理' if k in M.ENUM_CONFIRMED else '方案文本归纳') for x in v.split(',')]
for k, code in M.ENUM_FROM_SOURCE.items():
    enums[k] = [(x, '沿用原枚举', '原 07 枚举值 ' + code) for x in old[code] if x != '其他']

# ---- 校验 ----
errs = []
OBJ = {o[0]: o[1] for o in M.OBJECTS}
IND = {i[0]: i for i in M.INDICATORS}
DIM = {d[0]: d for d in M.DIMS}
DIMN = {}
for d in M.DIMS: DIMN.setdefault(d[1], []).append(d)
OPS = {o[0]: o for o in M.OPS}; PRE = {p[0]: p for p in M.PRESETS}; REL = {r[0]: r for r in M.RELATIONS}
REL_OBJ = {'POL': ['AGT', 'CUS', 'OUT'], 'REN': ['POL', 'AGT'], 'AGT': ['ORG'], 'ORG': ['AGT'], 'OUT': ['AGT'], 'CUS': ['AGT'],
           'SVC': ['CUS', 'AGT'], 'ACT': ['AGT', 'CUS'], 'VIS': ['AGT', 'CUS'], 'ATT': ['AGT'], 'TRN': ['AGT'], 'INC': ['AGT']}
ONLY = {'D-POL-25': ['POL-04'], 'D-REN-03': ['REN-05'], 'D-REN-04': ['REN-06'], 'D-AGT-15': ['AGT-04'],
        'D-ACT-04': ['ACT-02', 'ACT-03'], 'D-TRN-02': ['TRN-01'], 'D-ACT-03': ['ACT-01']}
for name, rows, n in [('对象', M.OBJECTS, 5), ('指标', M.INDICATORS, 14), ('维度', M.DIMS, 11), ('运算', M.OPS, 7), ('关系', M.RELATIONS, 4),
                      ('常用', M.PRESETS, 9), ('原指标', M.OLD_IDX, 5), ('原维度', M.OLD_DIM, 5), ('案例', M.CASES, 6), ('待确认', M.OPEN, 3)]:
    for r in rows:
        if len(r) != n: errs.append(f'{name} 字段数 {len(r)}≠{n}: {r[0]} {r[1]}')
    ids = [r[0] for r in rows]
    if name not in ('案例',) and len(set(ids)) != len(ids): errs.append(name + ' 编码重复')
for i in M.INDICATORS:
    if i[2] not in OBJ: errs.append('指标对象不存在 ' + i[0])
for d in M.DIMS:
    if d[2] not in OBJ: errs.append('维度对象不存在 ' + d[0])
    if d[4] == '枚举' and d[6] not in enums: errs.append('维度枚举缺失 ' + d[0] + d[6])
    if d[4] != '枚举' and d[6]: errs.append('非枚举维度带枚举键 ' + d[0])
ALLCODE = set(IND) | set(DIM) | set(OPS) | set(PRE) | set(REL)
codepat = re.compile(r'(?:D-[A-Z]{3}-\d\d|[A-Z]{3}-\d\d|OP-\d\d|C-\d{3})')
for rows in (M.OLD_IDX, M.OLD_DIM):
    for r in rows:
        for c in codepat.findall(r[3]):
            if c not in ALLCODE: errs.append(f'对照去向不存在 {r[0]} → {c}')
        if r[2] not in ('不纳入', '取消') and not codepat.findall(r[3]) and '时间安排' not in r[3] and '归集关系' not in r[3] and '常用指标' not in r[3]:
            errs.append('对照缺少去向 ' + r[0])

def avail_dims(icode):
    o = IND[icode][2]; res = []
    for d in M.DIMS:
        if d[2] == o or d[2] in REL_OBJ[o] or (o == 'REN' and d[2] in REL_OBJ['POL']):
            if d[0] in ONLY and icode not in ONLY[d[0]]: continue
            res.append(d)
    return res
def check_expr(tag, icode, expr):
    if not expr: return
    names = {d[1]: d for d in avail_dims(icode)}
    for part in expr.split('；'):
        m = re.match(r'^(.+?)(＝|≥|≤)(.+)$', part)
        if not m: errs.append(f'{tag} 维度写法无法解析: {part}'); continue
        n, op, v = m.groups()
        if n not in names: errs.append(f'{tag} 维度不可用: {n}'); continue
        d = names[n]
        if d[4] == '枚举':
            vals = {x[0] for x in enums[d[6]]}
            for x in v.split('、'):
                if x not in vals: errs.append(f'{tag} 枚举值不存在: {n}＝{x}')
        elif d[4].startswith('数值') and not re.match(r'^\d+', v): errs.append(f'{tag} 数值维度取值有误: {part}')
for p in M.PRESETS:
    if p[2] not in IND: errs.append('常用指标基础指标不存在 ' + p[0]); continue
    check_expr(p[0], p[2], p[3])
used = {p[2] for p in M.PRESETS}
for c in M.OLD_IDX:
    used |= set(codepat.findall(c[3]))
orphan = [i for i in IND if i not in used]
# 案例中引用的指标、维度名称须存在
INAMES = {i[1] for i in M.INDICATORS} | {p[1] for p in M.PRESETS}
for c in M.CASES:
    for seg in re.findall(r'［(.+?)］', c[2]):
        for part in seg.split('；'):
            m = re.match(r'^(.+?)(＝|≥|≤)', part)
            if m and m.group(1) not in DIMN and m.group(1) not in ('判定指标', '门槛', 'FYC'):
                errs.append('案例维度名不存在: ' + m.group(1) + ' @' + c[1][:12])
if errs:
    print('\n'.join(errs)); sys.exit(1)

# ---- 写工作簿 ----
wb = openpyxl.Workbook(); wb.remove(wb.active)
F = 'Arial'
thin = Side(style='thin', color='BFBFBF'); BD = Border(left=thin, right=thin, top=thin, bottom=thin)
HF = PatternFill('solid', fgColor='1F3864'); OF = PatternFill('solid', fgColor='FFF2CC'); GF = PatternFill('solid', fgColor='F2F2F2')
def sheet(title, intro, headers, rows, widths, opinion=True):
    ws = wb.create_sheet(title)
    ws['A1'] = title[3:]; ws['A1'].font = Font(name=F, size=14, bold=True)
    ws['A2'] = intro; ws['A2'].font = Font(name=F, size=10, color='595959')
    ws['A2'].alignment = Alignment(wrap_text=True, vertical='top')
    hs = headers + (['咨询端意见'] if opinion else [])
    ws.merge_cells(start_row=2, start_column=1, end_row=2, end_column=len(hs)); ws.row_dimensions[2].height = 46
    for j, h in enumerate(hs, 1):
        c = ws.cell(4, j, h); c.font = Font(name=F, size=10, bold=True, color='FFFFFF'); c.fill = HF
        c.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True); c.border = BD
    for i, r in enumerate(rows, 5):
        for j in range(1, len(hs) + 1):
            v = r[j - 1] if j <= len(r) else None
            c = ws.cell(i, j, v if v != '' else None); c.font = Font(name=F, size=10); c.border = BD
            c.alignment = Alignment(wrap_text=True, vertical='top')
            if opinion and j == len(hs): c.fill = OF
    ws.row_dimensions[4].height = 30
    for j, w in enumerate(widths + ([28] if opinion else []), 1): ws.column_dimensions[get_column_letter(j)].width = w
    ws.freeze_panes = 'C5'; ws.auto_filter.ref = f'A4:{get_column_letter(len(hs))}{4 + len(rows)}'
    ws.sheet_view.showGridLines = False
    return ws

ws = wb.create_sheet('00 说明与原则')
ws['A1'] = '新华人寿 · 方案管理指标库（重构稿）'; ws['A1'].font = Font(name=F, size=16, bold=True)
ws['A2'] = '版本：2026-11-24　　状态：提交咨询端确认'; ws['A2'].font = Font(name=F, size=10, color='595959')
r = 4
for k, v in M.PRINCIPLES:
    a = ws.cell(r, 1, k); a.font = Font(name=F, size=10, bold=True); a.alignment = Alignment(vertical='top', wrap_text=True); a.fill = GF; a.border = BD
    b = ws.cell(r, 2, v); b.font = Font(name=F, size=10); b.alignment = Alignment(vertical='top', wrap_text=True); b.border = BD
    ws.row_dimensions[r].height = max(30, 16 * (len(v) // 52 + 1)); r += 1
r += 1
ws.cell(r, 1, '各表内容').font = Font(name=F, size=11, bold=True); r += 1
stats = [('01 统计对象', f'{len(M.OBJECTS)} 个对象及对象之间的关系'), ('02 基础指标', f'{len(M.INDICATORS)} 个（原子 {sum(1 for i in M.INDICATORS if i[3]=="原子")}，派生 {sum(1 for i in M.INDICATORS if i[3]=="派生")}）'),
         ('03 维度', f'{len(M.DIMS)} 个，合并了原指标维度 14 项与筛选项 63 项'), ('04 枚举值', f'{sum(len(v) for v in enums.values())} 个取值，分属 {len(enums)} 组'),
         ('05 通用运算', f'{len(M.OPS)} 种'), ('06 归集关系', f'{len(M.RELATIONS)} 种'), ('07 常用指标', f'{len(M.PRESETS)} 个预置组合'),
         ('08 原指标对照', f'原 {len(M.OLD_IDX)} 个指标本体逐一说明去向'), ('09 原维度与筛选项对照', f'原 {len(M.OLD_DIM)} 项逐一说明去向'),
         ('10 方案验证', f'{len(M.CASES)} 个真实方案条款的表达方式'), ('11 待确认事项', f'{len(M.OPEN)} 项')]
for k, v in stats:
    a = ws.cell(r, 1, k); a.font = Font(name=F, size=10); a.border = BD
    b = ws.cell(r, 2, v); b.font = Font(name=F, size=10); b.border = BD; r += 1
ws.column_dimensions['A'].width = 30; ws.column_dimensions['B'].width = 110; ws.sheet_view.showGridLines = False

objrows = []
for o in M.OBJECTS:
    objrows.append([o[0], o[1], o[2], o[3], o[4], '、'.join(i[1] for i in M.INDICATORS if i[2] == o[0]), sum(1 for d in M.DIMS if d[2] == o[0])])
sheet('01 统计对象', '统计对象是被计数或被汇总的东西。每个基础指标、每个维度都归属一个对象；对象之间的关系决定了指标可以借用哪些其他对象的维度。数据来源为建议，请咨询端确认。',
      ['对象编码', '对象', '一条记录是什么', '数据来源（建议）', '与其他对象的关系', '基础指标', '维度数'], objrows, [10, 12, 34, 30, 40, 50, 8])

irows = []
for i in M.INDICATORS:
    av = avail_dims(i[0]); own = [d[1] for d in av if d[2] == i[2]]; rel = sorted({OBJ[d[2]] for d in av if d[2] != i[2]}, key=list(OBJ.values()).index)
    irows.append([i[0], i[1], OBJ[i[2]], i[3], i[4], i[5], i[6], i[7], i[8], i[9], '、'.join(own), '、'.join(rel), i[10], i[11], i[12], i[13]])
sheet('02 基础指标', '一个基础指标＝一个统计对象＋一个度量。名称中不带产品、年期、职级、门槛。派生指标给出公式；需要参数的在“参数”列说明。“台账出现”为六省台账关键词统计，仅表示常用程度。',
      ['编码', '指标名称', '统计对象', '类型', '单位', '汇总方式', '默认归属日期', '定义', '公式', '参数', '本对象可用维度', '可沿关系使用的维度所属对象', '维度使用说明', '业务别称', '对应原指标本体', '台账出现'],
      irows, [9, 16, 10, 7, 7, 10, 13, 40, 30, 28, 46, 18, 22, 28, 20, 24])

drows = []
for d in M.DIMS:
    n = len(enums[d[6]]) if d[6] else ''
    only = '、'.join(IND[x][1] for x in ONLY[d[0]]) if d[0] in ONLY else '本对象全部指标'
    drows.append([d[0], d[1], OBJ[d[2]], d[3], d[4], d[5], n, only, d[7], d[8], d[9], d[10]])
sheet('03 维度', '维度是对统计对象的限定。本表合并了原“指标维度”与“保单筛选项、人员筛选项”，每个维度只出现一次。日期类字段不作为维度，统一在方案的时间安排中登记；统计范围（机构、团队）见“归集关系”。',
      ['编码', '维度名称', '所属对象', '分组', '取值类型', '可多选', '枚举值个数', '适用指标', '对应原指标维度', '对应原筛选项', '说明', '台账出现'],
      drows, [10, 14, 10, 9, 11, 7, 9, 22, 26, 30, 46, 20])

erows = []
for d in M.DIMS:
    if d[6] and d[0] != 'D-AGT-15' and d[0] != 'D-OUT-01':
        for k, (v, st, so) in enumerate(enums[d[6]], 1):
            erows.append([d[0], d[1], k, v, st, so])
sheet('04 枚举值', '各枚举型维度的可选取值。“不限”不作为取值（不选即不限）。状态为“待确认”的取值由方案文本归纳，请按公司系统实际取值修订。晋升后职级与职级共用取值，网点的合作银行与保单的合作银行共用取值。',
      ['维度编码', '维度名称', '序号', '取值', '状态', '来源'], erows, [11, 14, 7, 44, 18, 22])

sheet('05 通用运算', '通用运算是对任何指标都适用的算法。方案或常用指标在引用指标时选择运算并填写参数，不需要为每种组合另设指标。',
      ['编码', '运算', '作用', '计算方式', '参数', '替代的原指标本体或筛选项', '台账出现'], M.OPS, [8, 13, 40, 36, 34, 34, 22])
sheet('06 归集关系', '归集关系回答“统计谁的业务”，在方案中选择，不属于指标。原指标维度中的“团队”、原筛选项中的机构和管辖范围归到这里。',
      ['编码', '归集关系', '含义', '对应原指标维度或筛选项'], M.RELATIONS, [8, 16, 50, 50])

prow = [[p[0], p[1], p[2], IND[p[2]][1], p[3], p[4], p[5], p[6], p[7], p[8]] for p in M.PRESETS]
sheet('07 常用指标', '常用指标是“基础指标＋维度取值＋参数或运算”的预置组合，保留业务上的习惯叫法，录入方案时可直接选用。门槛写“默认”的可在方案中调整。本表可随业务需要增补，增补不改变基础指标和维度。',
      ['编码', '常用指标名称', '基础指标编码', '基础指标', '维度取值', '参数与门槛', '运算', '常用渠道', '对应原指标本体', '台账出现'],
      prow, [8, 22, 11, 16, 40, 44, 28, 18, 18, 20])

sheet('08 原指标对照', '原指标库 02 指标本体（62 个）及设计稿补充的 2 个，逐一说明在本稿中的去向。',
      ['原编码', '原名称', '处理方式', '本稿去向', '说明'], M.OLD_IDX, [9, 20, 16, 30, 70])
sheet('09 原维度与筛选项对照', '原指标库 03 指标维度（14 项，P、O、Q、A、R 开头）、系统保单筛选项（D04）、人员筛选项（D05）及补充字段（NEW），逐一说明在本稿中的去向。',
      ['原编码', '原名称', '处理方式', '本稿去向', '说明'], M.OLD_DIM, [9, 28, 18, 30, 70])
sheet('10 方案验证', '从台账和方案文件中选取有代表性的条款，检验本稿能否表达。指标后的方括号内是维度取值；统计范围、时间、门槛留在方案中。',
      ['来源', '方案原文摘要', '指标与维度', '统计范围与归集', '时间与门槛（留在方案）', '结论'], M.CASES, [14, 46, 60, 26, 34, 30])
sheet('11 待确认事项', '需要咨询端答复或补充资料的事项。', ['序号', '事项', '需要确认或补充的内容'], M.OPEN, [6, 26, 100])
for ws in wb.worksheets:
    ws.sheet_properties.pageSetUpPr = None
wb.save(out)
print('OK', {w.title: w.max_row - 4 for w in wb.worksheets}, '未被引用的基础指标:', orphan)
