import sys, runpy, collections
import numpy as np
from shapely.geometry import box as sbox, Point, Polygon
from shapely.ops import unary_union
sys.argv=['x',(sys.argv[1] if len(sys.argv) > 1 and sys.argv[1].endswith('.dae') else 'dae/bern.dae'),'none']
g=runpy.run_path('analyze_dae.py')
top=g['top']; bbox=g['bbox']
sk=top[0]
rects=[]
for c in sk.children:
    if c.children and c.children[0].name=='Permabox_V1B':
        b=bbox(c); rects.append(sbox(b[0][0],b[0][1],b[1][0],b[1][1]))
U=unary_union([r.buffer(10,join_style=2) for r in rects]).buffer(-10,join_style=2).simplify(20)
co=list(U.exterior.coords)[:-1]
conv=reent=0
n=len(co)
signed=Polygon(co).exterior.is_ccw
for i in range(n):
    a=np.array(co[i-1]); b=np.array(co[i]); c=np.array(co[(i+1)%n])
    u=b-a; w=c-b; cr=u[0]*w[1]-u[1]*w[0]
    if (cr>0)==signed: conv+=1
    else: reent+=1
print('outline vertices',n,'convex',conv,'re-entrant',reent, [tuple(round(v) for v in p) for p in co])
bd=U.exterior
pts=collections.Counter()
for r in rects:
    for x,y in list(r.exterior.coords)[:4]:
        pts[(round(x/60)*60,round(y/60)*60)]+=1
outv=set((round(x/60)*60,round(y/60)*60) for x,y in co)
jun=collections.Counter()
for k,v in pts.items():
    if bd.distance(Point(k))<80 and not any(abs(k[0]-o[0])<=120 and abs(k[1]-o[1])<=120 for o in outv):
        jun[v]+=1
print('façade junction points by number of box corners there:',dict(jun))
