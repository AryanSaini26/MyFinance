from decimal import Decimal as D, ROUND_HALF_UP, getcontext
from random import Random
from pathlib import Path
import json,subprocess
getcontext().prec=50
rng=Random(271828)
cases=[]
for i in range(500):
 months=rng.randint(1,30)*12
 costs=[(rng.randrange(months),rng.randint(0,2000000)) for _ in range(12)]
 fmt=lambda n: str(D(n)/100)
 p=dict(currency="CAD",start="2027-01",years=months//12,target=str(rng.randint(50000,5000000)),invested=str(rng.randint(0,50000)),expenses="3400",takeHome="8100",returnBps=rng.randint(-1000,1500),inflationBps=rng.randint(0,1000),includeGoals=True,cost="0",costMonth=1)
 g=[dict(id=str(j),name="fixture",target=fmt(n),saved="0",due_month=f"{2027+m//12}-{1+m%12:02d}") for j,(m,n) in enumerate(costs)]
 cases.append([p,g])
res=json.loads(subprocess.run(['node','-e','const {solveWealth}=require("./tools.cjs"); console.log(JSON.stringify(JSON.parse(require("fs").readFileSync(0,"utf8")).map(args=>solveWealth(...args))))'],cwd=Path(__file__).resolve().parent,text=True,input=json.dumps(cases),capture_output=True,check=True).stdout)
def cents(x):return int(D(x)*100)
def nearest(x):return int(x.quantize(D(1),rounding=ROUND_HALF_UP))
for (p,goals),r in zip(cases,res):
 rate=(1+D(p['returnBps'])/10000)**(D(1)/12)
 rate=D(int(rate*10**12))/10**12
 target=nearest(cents(p['target'])*(1+D(p['inflationBps'])/10000)**p['years'])
 assert target==cents(r['target'])
 events=[]
 for g in goals:
  y,m=map(int,g['due_month'].split('-'));events.append(((y-2027)*12+m,cents(g['target'])))
 def projection(budget):
  # Largest cumulative investment permitted by each upcoming deadline, forward scan
  bought=0
  amount=cents(p['invested'])
  for i in range(1,p['years']*12+1):
   limit=budget*i-sum(n for m,n in events if m<=i)
   for month,_ in events:
    if month>i:
     limit=min(limit,budget*month-sum(n for m,n in events if m<=month))
   if limit<bought:return -1
   amount=nearest(amount*rate)+limit-bought
   bought=limit
  return amount
 q=cents(r['required'])
 assert projection(q)==cents(r['final'])>=target
 assert projection(q-1)<target
print('Independent Python decimal oracle passed all',len(cases),'scenarios.')
