"""Analyse a SketchUp COLLADA export: hierarchy, names, world boxes, materials, areas."""
import sys, re, json, collections
import xml.etree.ElementTree as ET
import numpy as np

NS = '{http://www.collada.org/2005/11/COLLADASchema}'
path = sys.argv[1]
tree = ET.parse(path)
root = tree.getroot()
unit = float(root.find(f'{NS}asset/{NS}unit').get('meter'))  # metres per unit
MM = unit * 1000.0

# geometries: triangles in local coords with material symbol
geoms = {}
for g in root.iter(f'{NS}geometry'):
    gid = g.get('id')
    mesh = g.find(f'{NS}mesh')
    if mesh is None:
        continue
    sources = {}
    for s in mesh.findall(f'{NS}source'):
        fa = s.find(f'{NS}float_array')
        if fa is None:
            continue
        arr = np.array([float(x) for x in fa.text.split()]) if fa.text else np.zeros(0)
        stride = int(s.find(f'{NS}technique_common/{NS}accessor').get('stride'))
        sources[s.get('id')] = arr.reshape(-1, stride)
    verts = mesh.find(f'{NS}vertices')
    vsrc = verts.find(f'{NS}input[@semantic="POSITION"]').get('source')[1:]
    vid = verts.get('id')
    pos = sources[vsrc]
    tris = []
    for t in mesh.findall(f'{NS}triangles'):
        inputs = t.findall(f'{NS}input')
        stride = max(int(i.get('offset')) for i in inputs) + 1
        voff = [int(i.get('offset')) for i in inputs if i.get('semantic') == 'VERTEX'][0]
        p = t.find(f'{NS}p')
        if p is None or not p.text:
            continue
        idx = np.array([int(x) for x in p.text.split()]).reshape(-1, stride)[:, voff]
        tris.append((t.get('material'), pos[idx].reshape(-1, 3, 3)))
    lines = len(mesh.findall(f'{NS}lines'))
    geoms[gid] = tris

library_nodes = {}
for ln in root.iter(f'{NS}library_nodes'):
    for n in ln.findall(f'{NS}node'):
        library_nodes[n.get('id')] = n

mat_names = {m.get('id'): m.get('name') for m in root.iter(f'{NS}material')}


def matrix(n):
    m = n.find(f'{NS}matrix')
    if m is None:
        return np.eye(4)
    return np.array([float(x) for x in m.text.split()]).reshape(4, 4)

records = []  # (path, name, depth, world tris per material)

class Rec:
    def __init__(self, name, path, depth, defname):
        self.name = name; self.path = path; self.depth = depth; self.defname = defname
        self.children = []
        self.tris = []  # (matname, world tri array)

def walk(n, M, path, depth, defname=None):
    name = n.get('name') or n.get('id')
    rec = Rec(name, path + [name], depth, defname)
    M2 = M @ matrix(n)
    for ig in n.findall(f'{NS}instance_geometry'):
        gid = ig.get('url')[1:]
        bind = {}
        for im in ig.iter(f'{NS}instance_material'):
            bind[im.get('symbol')] = mat_names.get(im.get('target')[1:], im.get('target'))
        for sym, t in geoms.get(gid, []):
            pts = t.reshape(-1, 3)
            w = (M2[:3, :3] @ pts.T).T + M2[:3, 3]
            rec.tris.append((bind.get(sym, sym), w.reshape(-1, 3, 3)))
    for c in n.findall(f'{NS}node'):
        rec.children.append(walk(c, M2, rec.path, depth + 1, defname))
    for inst in n.findall(f'{NS}instance_node'):
        lid = inst.get('url')[1:]
        ln = library_nodes[lid]
        r = walk(ln, M2, rec.path, depth + 1, ln.get('name'))
        rec.children.append(r)
    return rec

vs = root.find(f'{NS}library_visual_scenes/{NS}visual_scene')
top = [walk(n, np.eye(4), [], 0) for n in vs.findall(f'{NS}node')]

def all_tris(rec):
    out = list(rec.tris)
    for c in rec.children:
        out += all_tris(c)
    return out

def bbox(rec):
    ts = all_tris(rec)
    if not ts:
        return None
    a = np.concatenate([t.reshape(-1, 3) for _, t in ts]) * MM
    return a.min(0), a.max(0)

def area(t):
    return 0.5 * np.linalg.norm(np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]), axis=1)

if __name__ == '__main__':
    mode = sys.argv[2] if len(sys.argv) > 2 else 'tree'
    maxdepth = int(sys.argv[3]) if len(sys.argv) > 3 else 3
    def show(rec, d=0):
        b = bbox(rec)
        ntri = sum(len(t) for _, t in all_tris(rec))
        if b is not None:
            size = b[1] - b[0]
            s = f"{size[0]:.0f} x {size[1]:.0f} x {size[2]:.0f} mm @ ({b[0][0]:.0f},{b[0][1]:.0f},{b[0][2]:.0f})"
        else:
            s = '-'
        print('  ' * d + f"{rec.name}  [def={rec.defname}] tris={ntri} {s}  children={len(rec.children)}")
        if d < maxdepth:
            # group identical-name children
            seen = collections.Counter(re.sub(r'\d+', '#', c.name) for c in rec.children)
            shown = collections.Counter()
            for c in rec.children:
                k = re.sub(r'\d+', '#', c.name)
                shown[k] += 1
                if shown[k] <= 3:
                    show(c, d + 1)
                elif shown[k] == 4:
                    print('  ' * (d + 1) + f"... ({seen[k]} total like {k})")
    if mode == 'tree':
        for t in top:
            show(t)
    elif mode == 'materials':
        acc = collections.defaultdict(float)
        for t in top:
            for m, tr in all_tris(t):
                acc[m] += area(tr * MM).sum() / 1e6
        for m, a in sorted(acc.items(), key=lambda x: -x[1]):
            print(f"{a:10.1f} m²  {m}")
