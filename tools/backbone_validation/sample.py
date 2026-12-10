import pickle,random,collections,json,re
seen=pickle.load(open('/tmp/work/uniq.pkl','rb'))
random.seed(20261124)
by=collections.defaultdict(list)
for (ch,ty,tg,t) in seen:
    t=re.sub(r'\s+',' ',t).strip()
    if len(t)<25: continue          # 太短的（如“达成”“见附件”）无法判断
    if re.search(r'详见附件|见附件|见签报|详见方案',t) and len(t)<60: continue
    by[(ch or '多渠道',ty or '未分类')].append(t)
tot=sum(len(v) for v in by.values()); print('可判断文本',tot,'层数',len(by))
# 按层比例分配 200 条，每层至少 2 条（层内≥30 条时）
alloc={}
for k,v in by.items():
    n=round(200*len(v)/tot)
    if len(v)>=30: n=max(n,2)
    alloc[k]=n
out=[]
for k in sorted(alloc,key=lambda k:-len(by[k])):
    for t in random.sample(by[k],min(alloc[k],len(by[k]))): out.append({'ch':k[0],'ty':k[1],'t':t})
for i,o in enumerate(out,1): o['no']=i
json.dump(out,open('/tmp/work/v/sample.json','w'),ensure_ascii=False,indent=0)
print(len(out)); print({f'{k[0]}/{k[1]}':(len(by[k]),alloc[k]) for k in sorted(alloc,key=lambda k:-len(by[k])) if alloc[k]})
