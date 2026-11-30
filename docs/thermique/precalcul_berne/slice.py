import sys, runpy, collections
import numpy as np
from shapely.geometry import LineString, MultiLineString, box as sbox
from shapely.ops import polygonize, unary_union
sys.argv=['x',(sys.argv[1] if len(sys.argv) > 1 and sys.argv[1].endswith('.dae') else 'dae/bern.dae'),'none']
g=runpy.run_path('analyze_dae.py')
top=g['top']; all_tris=g['all_tris']; MM=g['MM']
sk=top[0]
box=[c for c in sk.children if c.name=='SketchUp_Instance_4'][0].children[0]
TT=[];MM_=[]
for m,t in all_tris(box): TT.append(t*MM); MM_+=[m]*len(t)
TT=np.concatenate(TT); MAT=np.array(MM_)
def slice_(axis,val,win):
    d=TT[:,:,axis]-val
    segs=[];mats=[]
    for tri,dd,m in zip(TT,d,MAT):
        s=np.sign(dd)
        if s.max()<=0 or s.min()>=0: continue
        pts=[]
        for i in range(3):
            j=(i+1)%3
            if (dd[i]<0)!=(dd[j]<0):
                t=dd[i]/(dd[i]-dd[j]); pts.append(tri[i]+t*(tri[j]-tri[i]))
        if len(pts)==2:
            other=[k for k in range(3) if k!=axis]
            a=pts[0][other]; b=pts[1][other]
            if win[0]<=min(a[0],b[0]) and max(a[0],b[0])<=win[1] and win[2]<=min(a[1],b[1]) and max(a[1],b[1])<=win[3]:
                segs.append(((round(a[0],2),round(a[1],2)),(round(b[0],2),round(b[1],2)))); mats.append(m)
    polys=list(polygonize(unary_union(MultiLineString(segs)))) if segs else []
    return polys, collections.Counter(mats)
def report(name,axis,val,win):
    polys,mats=slice_(axis,val,win)
    print('==',name,'mats',dict(mats))
    U=unary_union(polys)
    geoms=getattr(U,'geoms',[U])
    for p in geoms:
        if p.is_empty: continue
        b=[round(v,1) for v in p.bounds]
        per=p.exterior.length+sum(i.length for i in p.interiors)
        print('  poly bounds',b,'area mm2',round(p.area),'holes',len(p.interiors),'~t',round(2*p.area/per,2))
report('long floor rim (x=2900)',0,2900.3,(-1,120,-1,175))
report('long roof rim (x=2900)',0,2900.3,(-1,120,3070,3260))
report('short floor rim (y=1250)',1,1250.3,(-1,120,-1,175))
report('column (z=1600)',2,1600.3,(-1,130,-1,130))
report('roof transverse (y=1250)',1,1250.3,(780,880,3100,3215))
report('floor joist (y=1250)',1,1250.3,(630,710,10,120))
report('roof panels (y=1250)',1,1250.3,(850,1850,3100,3260))
report('floor build-up (y=1250)',1,1250.3,(1000,1600,-1,175))
