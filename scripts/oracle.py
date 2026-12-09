"""Independent source-data oracle; never imports application normalization/ranking code."""
import collections
import datetime as dt
import json
from pathlib import Path
import sys
directory=Path(sys.argv[1])
UTC=dt.timezone.utc
users={}
with (directory/'user.dat').open() as f:
    for line in f:
        u=json.loads(line);users[u['uid']]=0 if u['region']=='Beijing' else 1
articles={}
with (directory/'article.dat').open() as f:
    for line in f:
        a=json.loads(line);articles[a['aid']]=a['category']
stats={aid:{'counts':[0,0,0,0],'users':[set() for _ in range(4)]} for aid in articles}
rank=collections.defaultdict(collections.Counter)
read_counts=[0,0]
with (directory/'read.dat').open() as f:
    for line in f:
        r=json.loads(line);aid=r['aid'];uid=r['uid'];read_counts[users[uid]]+=1
        for i,flag in enumerate([1,int(r['commentOrNot']),int(r['agreeOrNot']),int(r['shareOrNot'])]):
            if flag:stats[aid]['counts'][i]+=1;stats[aid]['users'][i].add(uid)
        day=dt.datetime.fromtimestamp(int(r['timestamp'])/1000,UTC).replace(hour=0,minute=0,second=0,microsecond=0)
        for gran,start in [('daily',day),('weekly',day-dt.timedelta(days=day.weekday())),('monthly',day.replace(day=1))]:
            rank[(gran,int(start.timestamp()*1000))][aid]+=1
output={'userCounts':[sum(v==i for v in users.values()) for i in [0,1]],'articleCounts':[sum(v=='science' for v in articles.values()),len(articles)],'readCounts':read_counts,'statistics':{aid:{'counts':v['counts'],'users':[sorted(s,key=int) for s in v['users']]} for aid,v in stats.items()},'rankings':{f'{g}-{start}':[aid for aid,_ in sorted(counts.items(),key=lambda x:(-x[1],int(x[0])))[:5]] for (g,start),counts in rank.items()}}
Path('artifacts').mkdir(exist_ok=True)
Path('artifacts/oracle.json').write_text(json.dumps(output,separators=(',',':')))
print(json.dumps({k:v for k,v in output.items() if k not in ['statistics','rankings']}))
print('Computed',len(stats),'article aggregates and',len(rank),'ranking windows independently.')
