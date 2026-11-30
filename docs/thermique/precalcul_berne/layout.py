import sys, runpy, collections, re
import numpy as np
from shapely.geometry import box as sbox, Point
from shapely.ops import unary_union
sys.argv=['x',(sys.argv[1] if len(sys.argv) > 1 and sys.argv[1].endswith('.dae') else 'dae/bern.dae'),'none']
g=runpy.run_path('analyze_dae.py')
top=g['top']; bbox=g['bbox']; all_tris=g['all_tris']; MM=g['MM']; area=g['area']
sk=top[0]
mods=[]
for c in sk.children:
    if c.children and c.children[0].name=='Permabox_V1B':
        b=bbox(c); mods.append((c.name,b))
print('modules',len(mods))
rects=[sbox(b[0][0],b[0][1],b[1][0],b[1][1]) for _,b in mods]
U=unary_union([r.buffer(10,join_style=2) for r in rects]).buffer(-10,join_style=2)
print('footprint area m2',round(U.area/1e6,1),'perimeter m',round(U.length/1000,1),'geom',U.geom_type)
print('box plan area sum',round(sum(r.area for r in rects)/1e6,1))
H=3296
# corners of boxes lying on the outer boundary
bd=U.boundary
corners=collections.Counter()
for r in rects:
    for x,y in list(r.exterior.coords)[:4]:
        corners[(round(x/50)*50,round(y/50)*50)]+=1
onb=[(k,v) for k,v in corners.items() if bd.distance(Point(k))<60]
# exterior convex/re-entrant corners of the union
coords=list(U.exterior.coords)[:-1]
print('outline vertices',len(coords))
# box-corner points on the boundary that are not outline vertices = junctions on facade
outv=set((round(x/50)*50,round(y/50)*50) for x,y in coords)
jun=[k for k,v in onb if k not in outv]
print('box-corner groups on the façade (not outline corners):',len(jun))
print('outline corners:',len(outv))
# envelope panels
env=[c for c in sk.children if c.name.startswith('BERN')][0].children[0]
A=collections.Counter(); n=0
for p in env.children:
    b=bbox(p); s=b[1]-b[0]
    # facade direction by thin axis
    thin=int(np.argmin(s[:2]))
    face=s[1]*s[2] if thin==0 else s[0]*s[2]
    side=re.search(r'___([NSEW])___panneau',p.name).group(1)
    A[side]+=face/1e6; n+=1
print('envelope panels',n,'area by side m2',{k:round(v,1) for k,v in A.items()},'total',round(sum(A.values()),1))
print('gross facade area (perimeter x 2.917 m)', round(U.length/1000*2.917,1))
doors=[c for c in sk.children if c.name.startswith('BERN')][0].children[2]
names=collections.Counter(re.sub(r'___(dormant_G|dormant_D|traverse|vantail_\d|.*)$','',c.name) for c in doors.children)
print('door groups',len(names))
# door leaves near boundary
ext=0; exts=[]
for c in doors.children:
    if 'vantail' in c.name:
        b=bbox(c); cx=(b[0][0]+b[1][0])/2; cy=(b[0][1]+b[1][1])/2
        if bd.distance(Point(cx,cy))<300:
            ext+=1; exts.append((c.name,[round(v) for v in (b[1]-b[0])]))
print('door leaves on the envelope',ext)
for e in exts[:40]: print('  ',e)
