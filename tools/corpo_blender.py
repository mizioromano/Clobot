"""Costruisce il corpo in Blender: corpo umano MakeHuman (CC0), tubino rosso, décolleté nere.
Uso: python tools/corpo_blender.py mpfb.glb <cartella 'data' di mpfb2> corpo.npz     (serve: pip install bpy)
La cartella data deve contenere 3dobjs, targets e rigs. Le misure dell'abito seguono tre immagini generate con IA.
Il risultato va a volto_blender.py (pelle, capelli) e a build-assets.mjs (scheletro)."""
import bpy, sys, os, gzip, json, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from figura import slancia, ossa
import numpy as np
from mathutils.kdtree import KDTree
SRC, DATA, OUT = sys.argv[-3:]
gl = lambda a: np.column_stack([a[:, 0], a[:, 2], -a[:, 1]])      # Blender -> y in alto, z avanti
bl = lambda a: np.column_stack([a[:, 0], -a[:, 2], a[:, 1]])
ss = lambda a, b, x: (lambda t: t*t*(3-2*t))(np.clip((np.asarray(x, float)-a)/(b-a), 0, 1))
unit = lambda a: a/np.maximum(np.linalg.norm(a, axis=-1, keepdims=True), 1e-12)

# ---- base MakeHuman ----
V, T, F = [], [], []
for l in open(DATA+'/3dobjs/base.obj'):
    p = l.split()
    if not p: continue
    if p[0] == 'v': V.append(list(map(float, p[1:4])))
    elif p[0] == 'vt': T.append((float(p[1]), float(p[2])))
    elif p[0] == 'f': F.append([tuple(map(int, q.split('/')[:2])) for q in p[1:]])
NB = 13380; V = np.array(V)*.1; T = np.array(T); F = [f for f in F if max(v for v, _ in f) <= NB]
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=SRC)
hu = bpy.data.objects['Human']; arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
JO = {b.name: gl(np.array([arm.matrix_world @ b.head_local]))[0].tolist() for b in arm.data.bones}
P0 = gl(np.array([hu.matrix_world @ v.co for v in hu.data.vertices]))
flat = [q for f in F for q in f]; kd = KDTree(len(flat))
for i, (v, t) in enumerate(flat): kd.insert((*T[t-1], 0), i)
kd.balance(); ids = np.zeros(len(P0), int); uvd = hu.data.uv_layers[0].data
for l in hu.data.loops: ids[l.vertex_index] = flat[kd.find((*uvd[l.index].uv, 0))[1]][0]-1

# ---- forma: i target che ricostruiscono il corpo del modello di partenza, dove i vestiti non lo nascondono ----
def target(n):
    d = np.zeros_like(V)
    for l in gzip.open(f'{DATA}/targets/{n}.target.gz', 'rt'):
        q = l.split()
        if len(q) == 4 and q[0] != '#': d[int(q[0])] += .1*np.array(list(map(float, q[1:])))
    return d
f0 = 'female-young-averagemuscle-averageweight'
S = [target(n) for n in ('macrodetails/asian-female-young', 'macrodetails/proportions/female-young-averagemuscle-minweight-idealproportions', f'macrodetails/height/{f0}-minheight', f'macrodetails/height/{f0}-maxheight')]
k = P0[:, 1] < 1.5; I = ids[k]; ones = np.eye(3)
A = np.column_stack([t[I].ravel() for t in S]+[V[I].ravel()]+[np.tile(e, len(I)) for e in ones])
x = np.linalg.lstsq(A, P0[k].ravel(), rcond=None)[0]; B = sum(a*t for a, t in zip(x, S))+V*x[len(S)]+x[-3:]
for n, w in {'breast/female-young-averagemuscle-averageweight-averagecup-maxfirmness': .6, 'breast/breast-trans-up': .1, 'hip/hip-scale-horiz-incr': .12, 'torso/measure-waist-circ-decr': .15}.items():
    try: B += w*x[len(S)]*target(n)
    except FileNotFoundError: print('manca', n)
B = B[:NB]; known = np.zeros(NB, bool); res = np.zeros((NB, 3)); res[ids] = P0-B[ids]; known[ids] = True
ki = np.where(known)[0]; kt = KDTree(len(ki))
for j, i in enumerate(ki): kt.insert(B[i], j)
kt.balance()
for i in np.where(~known)[0]:
    r = kt.find_n(B[i], 24); w = np.array([1/(q[2]+.004)**2 for q in r]); res[i] = (res[ki[[q[1] for q in r]]]*w[:, None]).sum(0)/w.sum()*math.exp(-r[0][2]/.12)
B += res; print('corpo', B.min(0).round(3), B.max(0).round(3))

# ---- pesi ----
W = json.load(open(DATA+'/rigs/standard/weights.mixamo.json'))['weights']; BN = [n.replace('mixamorig:', '') for n in W]; WT = np.zeros((NB, len(BN)))
for j, n in enumerate(W):
    for i, w in W[n]:
        if i < NB: WT[i, j] += w
bi = {n: j for j, n in enumerate(BN)}
top = ss(1.40, 1.46, B[:, 1])*ss(.145, .087, np.abs(B[:, 0]))       # attorno al collo bastano testa, collo e petto: lì si unisce al volto
for n in ('LeftShoulder', 'RightShoulder', 'LeftArm', 'RightArm'): WT[:, bi['Spine2']] += WT[:, bi[n]]*top; WT[:, bi[n]] *= 1-top
WT /= np.maximum(WT.sum(1, keepdims=True), 1e-9)
def normals(p, tri):
    n = np.zeros_like(p); a = np.cross(p[tri[:, 1]]-p[tri[:, 0]], p[tri[:, 2]]-p[tri[:, 0]])
    for c in range(3): np.add.at(n, tri[:, c], a)
    return unit(n)
quads = np.array([[v-1 for v, _ in f] for f in F]); QT = np.array([[t-1 for _, t in f] for f in F])
tri0 = np.vstack([quads[:, [0, 1, 2]], quads[:, [0, 2, 3]]]); triT = np.vstack([QT[:, [0, 1, 2]], QT[:, [0, 2, 3]]])
N = normals(B, tri0)

def clip(P_, X_, tri, f):
    """tiene la parte f>0, tagliando i triangoli lungo il bordo. X_: altri attributi da interpolare"""
    P_, X_, f = list(P_), list(X_), list(f); out = []; cache = {}
    def cut(a, b):
        key = (min(a, b), max(a, b))
        if key not in cache:
            t = f[a]/(f[a]-f[b]); cache[key] = len(P_); P_.append(P_[a]+(P_[b]-P_[a])*t); X_.append(X_[a]+(X_[b]-X_[a])*t); f.append(0)
        return cache[key]
    for t in tri:
        s = [f[i] > 0 for i in t]; c = sum(s)
        if c == 3: out.append(tuple(t))
        elif c:
            i = s.index(True) if c == 1 else s.index(False); a, b, d = t[i], t[(i+1) % 3], t[(i+2) % 3]
            if c == 1: out.append((a, cut(a, b), cut(a, d)))
            else: p, q = cut(a, b), cut(a, d); out += [(p, b, d), (p, d, q)]
    out = np.array(out); u, inv = np.unique(out, return_inverse=True)
    return np.array(P_)[u], np.array(X_)[u], inv.reshape(-1, 3)

def dress_field(p):
    """>0 dove c'è l'abito: scollo a cuore, spalline larghe, giromanica"""
    ax, y, z = np.abs(p[:, 0]), p[:, 1], p[:, 2]
    neck = 1.359+.040*np.clip(ax/.105, 0, 1)**1.05-.008*np.exp(-(ax/.012)**2); strap = .110-.012*ss(1.38, 1.46, y)   # bordo interno della spallina
    f_front = np.maximum(neck-y, (ax-strap)*.9); f_back = np.maximum(1.375+.02*(ax/.1)**2-y, (ax-strap)*.9)
    mz = JO['Spine2'][2]; b = ss(-.01, .03, z-(-.02)); f_neck = f_front*b+f_back*(1-b)
    xa = .174-.030*np.exp(-((y-1.335)/.055)**2)+.10*ss(1.265, 1.20, y)                                               # giromanica
    return np.minimum(f_neck, xa-ax)

# ---- corpino: la pelle del busto lisciata, staccata di qualche millimetro e suddivisa in Blender ----
YW, YH = 1.075, .690                                    # vita e orlo
Jx = JO['LeftArm']; arm_w = WT[:, [bi[s+n] for s in ('Left', 'Right') for n in ('Arm', 'ForeArm', 'Hand')]].sum(1)
tors = (B[:, 1] > .98) & (B[:, 1] < 1.5) & (np.abs(B[:, 0]) < .27) & (arm_w < .97); qk = tors[quads].all(1)
u, inv = np.unique(quads[qk], return_inverse=True); q2 = inv.reshape(-1, 4); p = B[u].copy(); n = N[u]
nb = [set() for _ in u]
for q in q2:
    for a in range(4): nb[q[a]] |= {q[(a+1) % 4], q[(a+3) % 4]}
avg = lambda: np.array([p[list(s)].mean(0) for s in nb]); inner = np.array([len(s) for s in nb]) > 3
def fill(c, r):                                         # la stoffa non segue i dettagli della pelle: li ricuce liscia
    k = np.linalg.norm(p-c, axis=1) < r
    for _ in range(160): p[k] = avg()[k]
for sg in (-1, 1): kk = np.where((p[:, 0]*sg > .04) & (p[:, 1] > 1.2) & (p[:, 1] < 1.36))[0]; fill(p[kk[p[kk, 2].argmax()]].copy(), .024)
fill(np.array([0, 1.10, p[np.abs(p[:, 1]-1.1) < .02][:, 2].max()]), .03)
qt = np.vstack([q2[:, [0, 1, 2]], q2[:, [0, 2, 3]]])
for it in range(80):                                    # stoffa tesa: si allontana dal corpo nei vuoti, meno vicino ai bordi
    if it % 10 == 0: n = normals(p, qt); mk = ss(.002, .035, dress_field(p))*inner
    p += n*(np.maximum(((avg()-p)*n).sum(1), 0)*.6*mk)[:, None]
for it in range(6): p += (avg()-p)*(.5*mk)[:, None]
p += normals(p, qt)*.0055
me = bpy.data.meshes.new('corpino'); me.from_pydata([tuple(a) for a in bl(p)], [], q2.tolist()); ob = bpy.data.objects.new('corpino', me); bpy.context.collection.objects.link(ob)
for j, nme in enumerate(BN):
    g = ob.vertex_groups.new(name=nme)
    for i in np.where(WT[u, j] > .001)[0]: g.add([int(i)], float(WT[u[i], j]), 'REPLACE')
md = ob.modifiers.new('s', 'SUBSURF'); md.levels = md.render_levels = 2; ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()); m2 = ev.to_mesh(); m2.calc_loop_triangles()
cp = gl(np.array([v.co for v in m2.vertices])); cw = np.zeros((len(cp), len(BN)))
for v in m2.vertices:
    for g in v.groups: cw[v.index, g.group] = g.weight
ct = np.array([t.vertices for t in m2.loop_triangles])
cp, cw, ct = clip(cp, cw, ct, dress_field(cp));  cp, cw, ct = clip(cp, cw, ct, cp[:, 1]-YW+.022)

# ---- gonna ----
CZ = lambda y: np.interp(y, [.5, .9, 1.0, 1.08], [.0, .012, .012, .012])
NT, NR = 120, 22; th = np.linspace(0, 2*np.pi, NT, endpoint=False); dirs = np.column_stack([np.sin(th), np.cos(th)])
sel = B[(np.abs(B[:, 0]) < .3) & (arm_w < .3) & (B[:, 1] < 1.12) & (B[:, 1] > .4)]
def hull(pts, y):                                       # raggio del contorno convesso visto dall'asse
    d = pts[:, [0, 2]]-[0, CZ(y)]; h = (d @ dirs.T).max(0); c = np.cos(th[:, None]-th[None, :]); r = np.where(c > .2, h[None, :]/np.maximum(c, .2), 9).min(1); return r
def sm(a, n=6):
    for _ in range(n): a = (np.roll(a, 1)+2*a+np.roll(a, -1))/4
    return a
ring = cp[np.abs(cp[:, 1]-YW) < .012]; rw = hull(ring, YW)
def vero(y):                                            # raggio effettivo del corpino, con le sue concavità
    q = cp[np.abs(cp[:, 1]-y) < .006]; d = q[:, [0, 2]]-[0, CZ(y)]; a = np.arctan2(d[:, 0], d[:, 1]) % (2*np.pi); o = np.argsort(a); return sm(np.interp(th, a[o], np.hypot(*d.T)[o], period=2*np.pi), 3)
SP, SW = [], []
phase = .6*np.sin(2*th+.7)+.35*np.sin(3*th+2.1)
LEV = np.linspace(YW, YH, NR); BH = np.array([hull(sel[np.abs(sel[:, 1]-y) < .016], y) for y in LEV])+.010
for _ in range(3): BH[1:-1] = (BH[:-2]+2*BH[1:-1]+BH[2:])/4
BH = np.array([sm(b, 5) for b in BH]); tt = np.linspace(0, 1, NR); BH[0] = rw; BH[-1] = np.maximum(BH[-1], BH[-2]-.004)+.002; VR = [vero(max(y, YW-.014)) for y in LEV]
for j in range(NT):                                     # tessuto teso fra vita, fianchi e orlo: involucro convesso del profilo
    st_ = [0]
    for i in range(1, NR):
        while len(st_) > 1 and (BH[st_[-1], j]-BH[st_[-2], j])*(tt[i]-tt[st_[-2]]) <= (BH[i, j]-BH[st_[-2], j])*(tt[st_[-1]]-tt[st_[-2]]): st_.pop()
        st_.append(i)
    BH[:, j] = np.interp(tt, tt[st_], BH[st_, j])
for _ in range(6): BH[1:-1] = (BH[:-2]+2*BH[1:-1]+BH[2:])/4
for i in range(NR):
    t = i/(NR-1); y = YW-(YW-YH)*t
    r = sm(BH[i], 3)
    k_ = ss(.34, .0, t); r = r*(1-k_)+(VR[i]+.0026)*k_
    r = r+.0022*t**2*np.cos(6*th+phase)
    yy = y+.0*th; X = np.column_stack([dirs[:, 0]*r, yy, CZ(y)+dirs[:, 1]*r]); SP.append(X)
    w = np.zeros((NT, len(BN))); g = .92*ss(.08, .62, t); lf = ss(-.17, .17, X[:, 0]); w[:, bi['Hips']] = 1-g; w[:, bi['LeftUpLeg']] = g*lf; w[:, bi['RightUpLeg']] = g*(1-lf); SW.append(w)
SP, SW = np.vstack(SP), np.vstack(SW)
wk = KDTree(len(cp)); [wk.insert(a, i) for i, a in enumerate(cp)]; wk.balance()          # in vita segue il corpino
for i in range(NT*4): b = 1-(i//NT)/4; j = wk.find(SP[i])[1]; SW[i] = SW[i]*(1-b)+cw[j]*b
g = np.arange(NT*NR).reshape(NR, NT); a, b, c, d = g[:-1], np.roll(g[:-1], -1, 1), np.roll(g[1:], -1, 1), g[1:]
ST = np.vstack([np.stack([a, d, c], -1).reshape(-1, 3), np.stack([a, c, b], -1).reshape(-1, 3)])

# ---- culotte sotto la gonna, dello stesso rosso: sotto non resta pelle ----
sh = (np.abs(B[:, 0]) < .3) & (arm_w < .3) & (B[:, 1] > .76) & (B[:, 1] < 1.05); qs = sh[quads].all(1); u, inv = np.unique(quads[qs], return_inverse=True); q3 = inv.reshape(-1, 4)
hp, hw, ht = clip(B[u]+N[u]*.0035, WT[u], np.vstack([q3[:, [0, 1, 2]], q3[:, [0, 2, 3]]]), B[u][:, 1]-.80)

# ---- piede sul tacco ----
A0, TJ = np.array(JO['LeftFoot']), np.array(JO['LeftToeBase']); PHI = math.radians(33)
def rx(p, a): c, s = np.cos(a), np.sin(a); return np.column_stack([p[:, 0], p[:, 1]*c-p[:, 2]*s, p[:, 1]*s+p[:, 2]*c])
def heel(p, wf, wt):                                    # wf: quanto segue il piede, wt: quanto le dita restano piatte
    a = rx(p-A0*[0, 1, 1], PHI)+A0*[0, 1, 1]; j = rx((TJ-A0*[0, 1, 1])[None], PHI)+A0*[0, 1, 1]; toe = p-TJ*[0, 1, 1]+j*[0, 1, 1]
    b = a*(1-wt)[:, None]+toe*wt[:, None]; return p*(1-wf)[:, None]+b*wf[:, None]
tw = lambda z: ss(TJ[2]-.022, TJ[2]+.022, z)
foot = (B[:, 1] < .3) & (np.abs(B[:, 0]) > .05) & (np.abs(B[:, 0]) < .35)
flatB = B.copy(); wf = ss(.115, .055, B[:, 1]); wf = np.where(foot, np.maximum(wf, ss(.03, .07, B[:, 2]-A0[2])*ss(.2, .12, B[:, 1])), 0)
B = np.where(foot[:, None], heel(B, wf, tw(B[:, 2])), B)

# ---- décolleté: sezioni attorno al piede, punta affusolata, scollatura e tacco a spillo ----
L = flatB[foot & (flatB[:, 0] > 0) & (flatB[:, 1] < .10)]; z0, z1 = L[:, 2].min(), L[:, 2].max(); tip = z1+.030; print('piede', z0.round(3), z1.round(3), 'dita', TJ.round(3))
cx = lambda z: np.interp(z, [z0, TJ[2], tip], [A0[0], (L[np.abs(L[:, 2]-TJ[2]) < .012][:, 0].max()+L[np.abs(L[:, 2]-TJ[2]) < .012][:, 0].min())/2, TJ[0]-.004])
NS, NA = 60, 48; an = np.linspace(0, 2*np.pi, NA, endpoint=False); CY = .026; zs = z0-.003+(tip-z0+.003)*(1-(1-np.linspace(0, 1, NS))**1.25); R = np.zeros((NS, NA))
for i, z in enumerate(zs):
    zc = np.clip(z, z0+.012, z1-.035); s = L[(np.abs(L[:, 2]-zc) < .010) & (L[:, 1] < .075)]; d = s[:, :2]-[cx(zc), CY]; D2 = np.column_stack([np.sin(an), np.cos(an)]); h = (d @ D2.T).max(0); c = np.cos(an[:, None]-an[None, :]); r = np.where(c > .25, h[None]/np.maximum(c, .25), 9).min(1); r = sm(r, 3)
    back = math.sqrt(max(0, 1-((z0+.028-z)/.031)**2)) if z < z0+.028 else 1
    zb = TJ[2]+.008; q = np.clip((z-zb)/(tip-zb), 0, 1); wx, wy = back*(1-q**2.1)**.8, 1-.62*q**1.5
    X, Y = np.sin(an)*(r+.0028)*wx, np.cos(an)*(r+.0028)*wy*(.55+.45*back); low = Y.min(); Y = np.where(Y < 0, Y*max(1, (CY+.002)/max(-low, 1e-3)*back), Y)
    if i == 0: LP = []
    LP.append(np.column_stack([cx(z)+X, np.maximum(CY*(1-.35*q)+Y, -.002), np.full(NA, z)]))
LP = np.array(LP); 
for _ in range(7): LP[1:-1] = (LP[:-2]+2*LP[1:-1]+LP[2:])/4
LP = LP.reshape(-1, 3)
def shoe_field(p):
    z, y = p[:, 2], p[:, 1]; line = np.interp(z, [z0-.01, z0+.02, z0+.075, TJ[2]-.02, TJ[2]+.02], [.050, .050, .044, .038, .038])
    thr = TJ[2]+.012+.55*np.abs(p[:, 0]-cx(TJ[2])); return np.maximum(line-y, (z-thr)*1.0)
g = np.arange(NS*NA).reshape(NS, NA); a, b, c, d = g[:-1], np.roll(g[:-1], -1, 1), np.roll(g[1:], -1, 1), g[1:]
LT = np.vstack([np.stack([a, d, c], -1).reshape(-1, 3), np.stack([a, c, b], -1).reshape(-1, 3)]); LP, _, LT = clip(LP, np.zeros((len(LP), 1)), LT, shoe_field(LP))
LP = heel(LP, np.ones(len(LP)), tw(LP[:, 2])); GY = LP[:, 1].min()-.003                    # suola a terra
hz = heel(np.array([[A0[0], .0, z0+.024]]), np.ones(1), np.zeros(1))[0]; HA = 20; ha = np.linspace(0, 2*np.pi, HA, endpoint=False); H = []
for t in np.linspace(0, 1, 12):
    r = .0235*(1-t)**2.2+.0052; y = (hz[1]+.010)*(1-t)+GY*t; H.append(np.column_stack([hz[0]+np.sin(ha)*r, np.full(HA, y), hz[2]-.004+.004*t+np.cos(ha)*r*1.05]))
H.append(np.tile([hz[0], GY, hz[2]], (HA, 1))); H = np.vstack(H); g = np.arange(13*HA).reshape(13, HA); a, b, c, d = g[:-1], np.roll(g[:-1], -1, 1), np.roll(g[1:], -1, 1), g[1:]
HT = np.vstack([np.stack([a, d, c], -1).reshape(-1, 3), np.stack([a, c, b], -1).reshape(-1, 3)])
def orient(p, t):                                       # normali verso l'esterno
    n = normals(p, t); m = p-p.mean(0); return t if (n*m).sum() > 0 else t[:, ::-1]
LT, HT = orient(LP, LT), orient(H, HT); sp = np.vstack([LP, H]); st = np.vstack([LT, HT+len(LP)])
shoeP = np.vstack([sp, sp*[-1, 1, 1]]); shoeT = np.vstack([st, st[:, ::-1]+len(sp)]); shoeW = np.zeros((len(shoeP), len(BN))); shoeW[:len(sp), bi['LeftFoot']] = 1; shoeW[len(sp):, bi['RightFoot']] = 1
for s in ('Left', 'Right'): WT[:, bi[s+'Foot']] += WT[:, bi[s+'ToeBase']]; WT[:, bi[s+'ToeBase']] = 0

# ---- pelle: via ciò che è coperto da abito, culotte e scarpe ----
m = flatB*[1, 1, 1]; m[:, 0] = np.abs(m[:, 0]); cov = (dress_field(B) > .014) & (B[:, 1] > .95) & (np.abs(B[:, 0]) < .3) & (B[:, 1] < 1.41) & (arm_w < .9)
cov |= (np.abs(B[:, 0]) < .3) & (arm_w < .3) & (B[:, 1] > .825) & (B[:, 1] < 1.13) | (foot & (shoe_field(m) > .003) & (m[:, 1] < .08))
keep = ~cov[tri0].all(1); face = (B[tri0][:, :, 1] > 1.462).all(1) & ((B[tri0][:, :, 1] > 1.54) | (np.abs(B[tri0][:, :, 0]) < .085)).all(1)
half = len(quads); mp = np.array([list(q.vertices) for q in hu.data.polygons if len(q.vertices) == 3]); have = set(map(tuple, np.sort(ids[mp], 1))); isin = np.array([tuple(sorted(t)) in have for t in tri0]); alt = np.array([tuple(sorted((q[0], q[1], q[3]))) in have and tuple(sorted((q[1], q[2], q[3]))) in have for q in quads])
fq = face[:half] & face[half:] & (isin[:half] & isin[half:] | alt); print('quadrati del volto', fq.sum()); volto = np.zeros(NB, 'f4'); volto[quads[fq].ravel()] = 1; keep &= ~np.concatenate([fq, fq])           # la testa sta in head.glb
def pieghe(p):                                          # stoffa tesa: piegoline che partono da vita e fianchi, più fitte ai lati
    x, y, z = p.T; a = np.arctan2(x, z-.012); s = np.abs(np.sin(a)); u = y+.045*np.cos(a*2+.6)+.02*np.sin(3*a+1)
    vita = np.exp(-((y-1.085)/.055)**2)*(.35+.65*s); anca = np.exp(-((y-.93)/.05)**2)*s**2*.7; seno = np.exp(-((y-1.235)/.03)**2)*np.clip(s-.35, 0, 1)*.8
    onda = np.sin(u*2*np.pi/.031+1.3*np.sin(2*a))+.55*np.sin(u*2*np.pi/.0197+2*a)
    return (vita+anca+seno)*onda*(.55+.45*np.sin(5*a+9*y))*.0013
cp = cp+normals(cp, ct)*pieghe(cp)[:, None]; r_ = SP-np.column_stack([np.zeros(len(SP)), SP[:, 1], np.full(len(SP), .012)]); SP = SP+unit(r_*[1, 0, 1])*pieghe(SP)[:, None]
orlo = np.clip(dress_field(cp), 0, .05)                  # distanza dal bordo, per le cuciture
# ---- figura slanciata: tutto insieme, corpo, abito, scarpe e ossa ----
B, cp, SP, hp, shoeP = [slancia(p, w, BN, JO) for p, w in ((B, WT), (cp, cw), (SP, SW*0), (hp, hw), (shoeP, shoeW))]; JO = ossa(JO, BN); GY = shoeP[:, 1].min()
N = normals(B, tri0); pair, inv = np.unique(np.column_stack([tri0[keep].ravel(), triT[keep].ravel()]), axis=0, return_inverse=True)
sk = dict(p=B[pair[:, 0]], n=N[pair[:, 0]], uv=T[pair[:, 1]], w=WT[pair[:, 0]], t=inv.reshape(-1, 3))
out = {}
def part(name, p, t, w, n=None, uv=None):
    n = normals(p, t) if n is None else n; o = np.argsort(-w, 1)[:, :4]; ww = np.take_along_axis(w, o, 1); ww /= ww.sum(1, keepdims=True)
    out.update({name+'_p': p.astype('f4'), name+'_n': n.astype('f4'), name+'_t': t.astype('u4'), name+'_j': o.astype('u2'), name+'_w': ww.astype('f4')})
    if uv is not None: out[name+'_uv'] = uv.astype('f4')
    print(name, len(p), len(t))
out['dress_e'] = orlo.astype('f4'); part('skin', sk['p'], sk['t'], sk['w'], sk['n'], sk['uv']); part('dress', cp, orient(cp, ct), cw); part('skirt', SP, orient(SP, ST), SW); part('shorts', hp, orient(hp, ht), hw); part('shoes', shoeP, shoeT, shoeW)
# corpo intero, per collo del volto, texture e appoggio dei capelli
np.savez_compressed(OUT, bones=np.array(BN), joints=json.dumps(JO), ground=GY, base_p=B.astype('f4'), base_n=N.astype('f4'), base_w=WT[:, [bi['Head'], bi['Neck'], bi['Spine2']]].astype('f4'), full_t=tri0.astype('u4'), full_uv=T[triT].astype('f4'), **out)
# stessi dati in un file semplice da leggere con Node
arr = {k: v for k, v in out.items()}; arr['base_p'] = B.astype('f4'); arr['base_volto'] = volto; arr['base_w'] = WT[:, [bi['Head'], bi['Neck'], bi['Spine2']]].astype('f4'); head, blob = {}, b''
for k, v in arr.items(): v = np.ascontiguousarray(v); blob += b'\0'*(-len(blob) % 4); head[k] = [v.dtype.str[1:], list(v.shape), len(blob)]; blob += v.tobytes()
j = json.dumps(dict(arrays=head, bones=BN, joints=JO, ground=float(GY))).encode(); open(OUT.replace('.npz', '.bin'), 'wb').write(len(j).to_bytes(4, 'little')+j+blob)
for nme, p in (('petto', (0, 1.38)), ('pancia', (0, 1.13)), ('fianco x', None)):
    if p: q = np.vstack([cp, SP]); k = (np.abs(q[:, 0]) < .02) & (np.abs(q[:, 1]-p[1]) < .02); print(nme, q[k][:, 2].min().round(3), q[k][:, 2].max().round(3)) if k.any() else None
print('suolo', GY.round(4), 'caviglia', (A0[1]-GY).round(4))
