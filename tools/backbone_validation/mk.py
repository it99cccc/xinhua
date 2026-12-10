import json,sys,collections
from openpyxl import Workbook
from openpyxl.styles import Font,Alignment,PatternFill,Border,Side
out=sys.argv[1]
rows=[l.rstrip('\n').split('|') for l in open('/tmp/work/v/coded.txt') if l.strip()]
s=json.load(open('/tmp/work/v/sample.json'))
V={'A':'可完整填入','B':'可填入，需补指标库内容','C':'可填入，需补一项表达能力','M':'可登记，含系统外环节','N':'原文信息不足'}
F=Font(name='Arial',size=10);H=Font(name='Arial',size=10,bold=True,color='FFFFFF')
fill=PatternFill('solid',fgColor='1F4E78');thin=Side(style='thin',color='BFBFBF');bd=Border(left=thin,right=thin,top=thin,bottom=thin)
def sheet(ws,head,data,widths):
    ws.append(head)
    for r in data: ws.append(r)
    for i,w in enumerate(widths): ws.column_dimensions[chr(65+i)].width=w
    for row in ws.iter_rows():
        for c in row:
            c.font=F;c.border=bd;c.alignment=Alignment(wrap_text=True,vertical='top')
    for c in ws[1]: c.font=H;c.fill=fill;c.alignment=Alignment(horizontal='center',vertical='center',wrap_text=True)
    ws.freeze_panes='A2'
wb=Workbook();ws=wb.active;ws.title='01 验证结论'
cnt=collections.Counter(r[5] for r in rows);tot=len(rows);j=tot-cnt['N']
data=[['抽样方法','从六份方案台账的 51,255 条可判断规则文本中，按“子渠道×方案类型”33 个分层随机抽取 217 条（随机种子 20261124）。'],
['验证方法','逐条按主干句式拆解：对〔对象〕，在〔期间〕内，〔谁的〕〔什么业绩〕达到〔多少〕，奖励〔多少〕；多项奖励〔如何合并〕，〔何时、以何种方式发放〕。能拆入六个位置即为可填入。'],
['验证范围说明','纸面拆解，未在设计稿中逐条实录；篇幅较长的规则按原文前约 250 字判断。'],
['抽样条数',tot],['原文信息不足（细则在附件或未写标准）',cnt['N']],['可判断条数',j]]
for k in 'ABCM': data.append([V[k],f"{cnt[k]} 条，占可判断条数 {cnt[k]/j:.1%}"])
data+=[['句式无法容纳的规则','0 条'],['统计范围不是“本人”的规则',f"{sum(1 for r in rows if r[2] and r[2]!='本人')} 条"],['同一对象的一条规则用到两个统计范围',f"{sum(1 for r in rows if ('／' in r[2] or '、' in r[2]) and '／' not in r[1])} 条"],['一段规则同时奖励两类及以上对象',f"{sum(1 for r in rows if '／' in r[1])} 条"]]
sheet(ws,['项目','内容'],data,[38,110])
ws2=wb.create_sheet('02 逐条验证')
d=[[int(r[0]),o['ch'],o['ty'],o['t'][:600],r[1],r[2],r[3],r[4],V[r[5]],r[6]] for r,o in zip(rows,s)]
sheet(ws2,['序号','子渠道','方案类型','规则原文（节选）','对象','统计范围','指标与条件','奖励标准与限制','结论','说明'],d,[6,9,11,70,18,20,36,26,20,34])
ws2.auto_filter.ref=ws2.dimensions
ws3=wb.create_sheet('03 需补内容')
g=[
['归集关系','补“所在团队”“所在机构”两种向上关系','对象是个人或下级机构，条件看其所在小组、所属上级机构的业绩','22、72、159','指标库归集关系由 8 种增至 10 种'],
['指标','面试人数','推荐准增员参加面试','75、175、188','补入人员类指标'],
['指标','工具征订量','征订展业工具份数','167、170、196','补入活动类指标'],
['指标','计划书递送份数、保单检视份数、线上训练打卡次数、专家面谈次数、服务保单件数','新人养成与服务动作','92、95、135','补入对应统计对象'],
['维度','录入时段、职业类别、同一投保单位保费','抽奖按时段给名额；团单按职业类别、按投保单位合并','47、116、142、150','补入保单维度'],
['运算','期内单日最大值','出勤人力单日峰值','59','通用运算增至 14 种'],
['指标','达标人力的判定支持多条件','新人需同时满足保费、佣金、转正','77','调整达标人力的定义'],
['被统计对象','准增员','面试、参训、到场的准增员人数','75、79、175','在人员对象下区分在册与准增员'],
['对象类型','合作中介机构','按经代公司实收保费奖励渠道经营费','141','方案对象类型补一项'],
['限制','上限可作用在每张保单、每场活动上','单笔限额、单场封顶','37、114、191','取消计奖单位后，在上限中保留这两个作用层级'],
['合并','按被统计单位择高','同一网点满足多个奖项时取最高','5','在奖励项关系中补“按被统计单位择高”'],
['汇总','只合计范围内达标者的业绩','个人亲访满 10 人者才计入营业组','198','统计范围的被统计对象条件允许引用业绩指标'],
['调整','系数按排名取值','团队排名前三扣罚减半、后三奖励七折','183','核实现有系数表可否以排名为依据，不可则补'],
['发放','无主管时由代管人领取','营业部无负责人','203','在发放规则中登记替代领取人'],
['系统外环节','抽奖开奖、实报实销、人工评定结果','开奖结果、票据金额、检查得分由人工提供','47、48、116、186、212','规则照常登记，结果以人工录入方式进入兑现'],
]
sheet(ws3,['位置','需补内容','出现情形','样本序号','处理方式'],g,[12,40,40,18,44])
wb.save(out)
