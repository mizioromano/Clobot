"""Rimodella il volto in Blender: lineamenti (target MakeHuman CC0 e punti presi da un'immagine frontale), pelle, capelli lunghi neri.
Uso: python tools/volto_blender.py mpfb.glb <cartella 'data' di mpfb2> frontale.png corpo.npz uscita.glb     (serve: pip install bpy)
frontale.png: immagine 1408x1760 generata con IA; i punti in LM si riferiscono a quella."""
import bpy, sys, os, gzip, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from figura import busto
import numpy as np
from mathutils import Vector
from mathutils.kdtree import KDTree
from mathutils.bvhtree import BVHTree
SRC, DATA, FOTO, BODY, OUT = sys.argv[-5:]
rng = np.random.default_rng(7); random.seed(7)
gl = lambda a: np.column_stack([a[:, 0], a[:, 2], -a[:, 1]])      # Blender -> y in alto
bl = lambda a: np.column_stack([a[:, 0], -a[:, 2], a[:, 1]])
ss = lambda a, b, x: (lambda t: t*t*(3-2*t))(np.clip((x-a)/(b-a), 0, 1))

TARGETS = {  # intensità; {s} vale per lato sinistro e destro
 'head/head-oval': .45, 'chin/chin-width-decr': .35, 'chin/chin-triangle': .15, 'head/head-fat-decr': .15, 'cheek/{s}-cheek-bones-incr': .4, 'cheek/{s}-cheek-inner-decr': .15, 'chin/chin-bones-decr': .35,
 'eyes/{s}-eye-corner2-up': .3, 'eyes/{s}-eye-bag-decr': .5, 'nose/nose-hump-decr': .35, 'nose/nose-point-up': .3, 'nose/nose-width2-decr': .2,
 'mouth/mouth-lowerlip-volume-incr': .25, 'mouth/mouth-upperlip-volume-incr': .3, 'mouth/mouth-cupidsbow-incr': .2, 'forehead/forehead-scale-vert-decr': .2, 'neck/neck-double-decr': .5,
}
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
O = {o.name: o for o in bpy.data.objects if o.type == 'MESH'}
face, eyes, brows, lashes = O['Human'], O['Human.high-poly'], O['Human.mindfront_eyebrows_02'], O['Human.mindfront_eyelashes_02']

def co(o):
    a = np.empty(len(o.data.vertices)*3); o.data.vertices.foreach_get('co', a); return gl(a.reshape(-1, 3))
def move(o, d):
    d = bl(d).ravel(); me = o.data
    a = np.empty(len(d)); me.vertices.foreach_get('co', a); me.vertices.foreach_set('co', a+d)
    if me.shape_keys:
        for k in me.shape_keys.key_blocks:
            k.data.foreach_get('co', a); k.data.foreach_set('co', a+d)
    me.update()

# ---- lineamenti: ogni vertice del volto si ritrova nella base MakeHuman grazie alle UV ----
T, F = [], []
nv = 0
for l in open(DATA+'/3dobjs/base.obj'):
    p = l.split()
    if not p: continue
    if p[0] == 'v': nv += 1
    elif p[0] == 'vt': T.append((float(p[1]), float(p[2]), 0))
    elif p[0] == 'f': F += [tuple(map(int, q.split('/')[:2])) for q in p[1:]]
kd = KDTree(len(F))
for i, (v, t) in enumerate(F): kd.insert(T[t-1], i)
kd.balance()
ids = np.zeros(len(face.data.vertices), int)
for l in face.data.loops:
    u = face.data.uv_layers[0].data[l.index].uv; ids[l.vertex_index] = F[kd.find((u[0], u[1], 0))[1]][0]-1
D = np.zeros((nv, 3))
for n, w in TARGETS.items():
    for s in ('l', 'r') if '{s}' in n else ('',):
        for l in gzip.open(f'{DATA}/targets/{n.format(s=s)}.target.gz', 'rt'):
            p = l.split()
            if len(p) == 4 and p[0] != '#': D[int(p[0])] += w*.1*np.array(list(map(float, p[1:])))
P0 = co(face); d = D[ids]; d[P0[:, 1] < 1.5] = 0
hd = np.where(P0[:, 1] > 1.5)[0]; near = KDTree(len(hd))
for k, i in enumerate(hd): near.insert(P0[i], int(i))
near.balance()
def follow(o, k=6):
    out = []
    for p in co(o):
        r = near.find_n(p, k); w = np.array([1/(x[2]+1e-4)**2 for x in r]); out.append((d[[x[1] for x in r]]*w[:, None]).sum(0)/w.sum())
    return np.array(out)
move(lashes, follow(lashes, 3))
pe = co(eyes); de = np.zeros_like(pe)
for s in (-1, 1):                                   # i bulbi restano sferici: solo scala e spostamento
    m = pe[:, 0]*s > 0; c = (pe[m].min(0)+pe[m].max(0))/2
    lid = hd[np.linalg.norm(P0[hd]-c, axis=1) < .0185]; a, b = P0[lid], P0[lid]+d[lid]
    k = np.clip(((a-a.mean(0))*(b-b.mean(0))).sum()/((a-a.mean(0))**2).sum(), .97, 1.15)
    de[m] = (pe[m]-a.mean(0))*k+b.mean(0)-pe[m]
move(eyes, de)
inner = hd[(np.abs(P0[hd, 0]) < .03) & (np.abs(P0[hd, 1]-1.578) < .02) & (P0[hd, 2] > .09)]
for n in ('Human.teeth_base', 'Human.tongue01'):
    o = O[n]; dm = np.tile(d[inner].mean(0), (len(o.data.vertices), 1)); dm[:, 2] -= .006; move(o, dm)
d += busto(P0+d)-(P0+d); move(face, d); P = P0+d       # collo sottile come nel corpo

# ---- punti corrispondenti: modello (metri, visto di fronte) e immagine (pixel) ----
m = lambda X, Y: ((X-600)/6000, 1.73-Y/6000)
LM = [  # coppie destra/sinistra di lei: (modello destra, foto destra, foto sinistra)
 (m(305, 465), (566, 484), (860, 455)), (m(482, 468), (657, 486), (768, 473)), (m(400, 472), (611, 478), (813, 457)), (m(400, 440), (607, 461), (813, 441)), (m(400, 510), (611, 497), (815, 475)),
 (m(505, 405), (665, 432), (752, 420)), (m(365, 358), (597, 418), (845, 385)), (m(258, 418), (541, 430), (893, 411)),
 (m(512, 710), (660, 600), (785, 592)), (m(552, 722), (688, 615), (757, 607)), (m(450, 893), (638, 682), (833, 660)),
 (m(250, 965), (583, 742), (886, 742)), (m(400, 1105), (655, 806), (836, 800)), (m(150, 775), (537, 640), (932, 632)), ]
MID = [(m(600, 470), (705, 470)), (m(600, 655), (722, 595)), (m(600, 742), (725, 627)), (m(600, 848), (727, 674)), (m(600, 902), (730, 694)), (m(600, 997), (732, 729)), (m(600, 1167), (748, 832)), (m(600, 90), (735, 222))]
# il disegno dei punti viene dal modello prima dei target: li sposta con la superficie più vicina
fr0 = hd[P0[hd, 2] > .04]; fk = KDTree(len(fr0)); [fk.insert((P0[i, 0], P0[i, 1], 0), int(i)) for i in fr0]; fk.balance()
A, B, G = [], [], []
eR, eL = np.array((611., 478)), np.array((813., 457)); ax = (eL-eR)/np.linalg.norm(eL-eR); dn = np.array((-ax[1], ax[0])); mid = (eR+eL)/2
iris = abs(m(400, 472)[0]); sc = 2*iris/np.linalg.norm(eL-eR); fy = lambda p: m(400, 472)[1]-np.dot(np.array(p)-mid, dn)*sc; fx = lambda p: np.dot(np.array(p)-mid, ax)*sc
K = {8: .75, 9: .75, 10: .62, 11: .55, 12: .6, 13: .35}     # quanto seguire l'immagine: il sorriso e i contorni solo in parte
for i, (q, pr, pl) in enumerate(LM):
    k = K.get(i, .9); wx = (fx(pl)-fx(pr))/2; wy = (fy(pl)+fy(pr))/2
    for sgn, ph in ((-1, pr), (1, pl)):
        a0 = np.array((abs(q[0])*sgn, q[1])); A.append(a0); B.append(a0+k*(np.array((wx*sgn, wy))-a0)); G.append(ph)
for q, ph in MID: a0 = np.array((0., q[1])); A.append(a0); B.append(np.array((0., q[1]+.8*(fy(ph)-q[1])))) ; G.append(ph)
A, B, G = map(np.array, (A, B, G)); B[-1] = A[-1]
fix = np.array([(x0, y0) for x0 in (-.12, -.06, 0, .06, .12) for y0 in (1.50, 1.775)]+[(sx*.1, y0) for sx in (-1, 1) for y0 in (1.56, 1.62, 1.68, 1.73)])
class TPS:
    def __init__(s, X, Y, lam=0):
        s.X = X; n = len(X); s.c = X.mean(0); s.s = X.std(); Z = (X-s.c)/s.s; s.Z = Z; L = np.zeros((n+3, n+3)); L[:n, :n] = s.U(Z)+lam*np.eye(n); L[:n, n:] = np.c_[np.ones(n), Z]; L[n:, :n] = L[:n, n:].T
        s.w = np.linalg.solve(L, np.r_[Y, np.zeros((3, 2))])
    def U(s, Q): r2 = ((Q[:, None]-s.Z[None])**2).sum(-1); return np.where(r2 > 0, r2*np.log(np.maximum(r2, 1e-12)), 0)
    def __call__(s, Q): Z = (Q-s.c)/s.s; return np.concatenate([np.c_[s.U(z), np.ones(len(z)), z] @ s.w for z in np.array_split(Z, max(1, len(Z)//20000))])
warp = TPS(np.r_[A, fix], np.r_[B, fix], .002)
def ovale(q):                                        # mandibola che si stringe verso il mento
    s = np.interp(q[:, 1], [1.50, 1.525, 1.555, 1.59, 1.63, 1.66], [.80, .80, .85, .92, .98, 1]); return np.column_stack([q[:, 0]*(1-(1-s)*ss(.008, .045, np.abs(q[:, 0]))), q[:, 1]])
def fit(o):
    p = co(o); e = np.zeros_like(p); e[:, :2] = (ovale(warp(p[:, :2]))-p[:, :2])*(ss(-.01, .06, p[:, 2])*ss(1.50, 1.535, p[:, 1]))[:, None]; return e
for o in (face, lashes): move(o, fit(o))
pe = co(eyes); de = np.zeros_like(pe)                # i bulbi seguono senza deformarsi
for sg in (-1, 1): k = pe[:, 0]*sg > 0; c = (pe[k].min(0)+pe[k].max(0))/2; de[k, :2] = warp(c[None, :2])[0]-c[:2]
move(eyes, de)
for n in ('Human.teeth_base', 'Human.tongue01'):
    o = O[n]; p = co(o); e = np.zeros_like(p); c = np.array([[0, 1.5795]]); e[:, 1] = (warp(c)-c)[0, 1]+.0060; move(o, e)
P = co(face); toPhoto = TPS(ovale(warp(A)), G, .0005)

# ---- pelle: a ogni pixel della texture corrisponde un punto 3D, e a questo un punto dell'immagine ----
img = next(n.image for n in face.data.materials[0].node_tree.nodes if n.type == 'TEX_IMAGE' and 'skinned' in n.image.name)
S = img.size[0]; px = np.empty(S*S*4, np.float32); img.pixels.foreach_get(px); px = px.reshape(S, S, 4)
pos = np.zeros((S, S, 3)); nor = np.zeros((S, S, 3)); has = np.zeros((S, S), bool); uv = face.data.uv_layers[0].data
VN = np.empty(len(P)*3); face.data.vertices.foreach_get('normal', VN); VN = gl(VN.reshape(-1, 3))
face.data.calc_loop_triangles()
for t in face.data.loop_triangles:
    vi = list(t.vertices); v = P[vi]
    if v[:, 1].min() < 1.44 or np.abs(v[:, 0]).max() > .11: continue
    q = np.array([uv[l].uv for l in t.loops])*S; lo = np.floor(q.min(0)-2).astype(int).clip(0, S-1); hi = np.ceil(q.max(0)+2).astype(int).clip(0, S-1)
    X, Y = np.meshgrid(np.arange(lo[0], hi[0]+1), np.arange(lo[1], hi[1]+1)); M2 = np.column_stack([q[1]-q[0], q[2]-q[0]])
    if abs(np.linalg.det(M2)) < 1e-9: continue
    e = np.linalg.inv(M2) @ np.stack([X.ravel()+.5-q[0, 0], Y.ravel()+.5-q[0, 1]]); w = np.stack([1-e.sum(0), e[0], e[1]]).T
    inn = (w > -.001).all(1); k = (w > -.12).all(1); yy, xx = Y.ravel()[k], X.ravel()[k]; ok = inn[k] | ~has[yy, xx]
    yy, xx, ww = yy[ok], xx[ok], w[k][ok]; pos[yy, xx] = ww @ v; nor[yy, xx] = ww @ VN[vi]; has[yy, xx] = True
K = np.load(BODY, allow_pickle=False); bp, bn, fu = K['base_p'], K['base_n'], K['full_uv']*S      # stesso atlante per tutto il corpo
for vi, q in zip(K['full_t'], fu):
    v = bp[vi]
    if v[:, 1].max() > 1.5 and np.abs(v[:, 0]).max() < .11: continue
    lo = np.floor(q.min(0)-2).astype(int).clip(0, S-1); hi = np.ceil(q.max(0)+2).astype(int).clip(0, S-1); M2 = np.column_stack([q[1]-q[0], q[2]-q[0]])
    if abs(np.linalg.det(M2)) < 1e-9 or (hi-lo).max() > 400: continue
    X, Y = np.meshgrid(np.arange(lo[0], hi[0]+1), np.arange(lo[1], hi[1]+1)); e = np.linalg.inv(M2) @ np.stack([X.ravel()+.5-q[0, 0], Y.ravel()+.5-q[0, 1]]); w = np.stack([1-e.sum(0), e[0], e[1]]).T
    k = (w > -.15).all(1); yy, xx = Y.ravel()[k], X.ravel()[k]; ok = ~has[yy, xx] | (w[k] > -.001).all(1) & (pos[yy, xx, 1] < 1.46); yy, xx, ww = yy[ok], xx[ok], w[k][ok]; pos[yy, xx] = ww @ v; nor[yy, xx] = ww @ bn[vi]; has[yy, xx] = True
iy, ix = np.where(has); Q = pos[iy, ix]; N = nor[iy, ix]; N /= np.linalg.norm(N, axis=1)[:, None]+1e-9; C = px[iy, ix, :3].copy()
def blur(a, r):
    for axx in (0, 1):
        c = np.cumsum(np.pad(a, [(r+1, r) if i == axx else (0, 0) for i in range(a.ndim)], mode='edge'), axis=axx)
        a = (np.take(c, range(2*r+1, c.shape[axx]), axis=axx)-np.take(c, range(0, c.shape[axx]-2*r-1), axis=axx))/(2*r+1)
    return a
nb = {}
def soft(v, r):
    a = np.zeros((S, S)); a[iy, ix] = v
    if r not in nb: nb[r] = np.maximum(blur(has.astype(float), r), 1e-3)
    return (blur(a, r)/nb[r])[iy, ix]
mix = lambda c, k, w: c+(np.array(k)-c)*np.asarray(w)[:, None]
fo = bpy.data.images.load(FOTO); fw, fh = fo.size; ph = np.empty(fw*fh*4, np.float32); fo.pixels.foreach_get(ph); ph = ph.reshape(fh, fw, 4)[::-1, :, :3].astype(float)
def poly(pts):                                       # distanza con segno dal bordo, positiva dentro
    pts = np.array(pts, float); YY, XX = np.mgrid[0:fh, 0:fw]; dd = np.full((fh, fw), 1e9); ins = np.zeros((fh, fw), bool)
    for a0, b0 in zip(pts, np.roll(pts, -1, 0)):
        e = b0-a0; t = np.clip(((XX-a0[0])*e[0]+(YY-a0[1])*e[1])/(e@e), 0, 1); dd = np.minimum(dd, np.hypot(XX-a0[0]-t*e[0], YY-a0[1]-t*e[1]))
        c = (a0[1] > YY) != (b0[1] > YY); ins ^= c & (XX < (b0[0]-a0[0])*(YY-a0[1])/((b0[1]-a0[1]) or 1e-9)+a0[0])
    return np.where(ins, dd, -dd)
clean = poly([(560, 305), (600, 268), (660, 246), (735, 232), (795, 250), (840, 292), (875, 345), (898, 420), (922, 520), (922, 630), (882, 725), (838, 785), (750, 818), (655, 790), (592, 735), (555, 660), (543, 560), (543, 440), (548, 360)])
apR = [(566, 484), (580, 470), (600, 463), (625, 465), (645, 477), (657, 486), (640, 495), (615, 498), (585, 494)]; apL = [(768, 473), (782, 455), (800, 444), (825, 442), (845, 450), (860, 455), (848, 468), (825, 476), (795, 478)]
aper = np.maximum(poly(apR), poly(apL)); features = np.maximum.reduce([np.exp(-(np.maximum(0, -poly(p))/12)**2) for p in (apR, apL, [(538, 432), (560, 416), (625, 412), (670, 432), (660, 446), (600, 436)], [(748, 428), (770, 402), (840, 380), (896, 414), (840, 404), (770, 428)], [(636, 682), (727, 670), (836, 658), (800, 712), (732, 732), (665, 715)])])
sk = (clean > 0)*(1-features); lp = lambda a, r: blur(blur(a, r), r)
Lum = ph @ np.array([.35, .5, .15]); wl = lp(sk, 45)+1e-4; tone = np.median(ph[(sk > .95)], axis=0)*1.03
light = np.stack([lp(ph[..., c]*sk, 45)/wl for c in range(3)], -1); flat = ph*(1+.92*(tone/np.maximum(light, .05)-1))
ws = lp(sk, 11)+1e-4; near_l = np.stack([lp(flat[..., c]*sk, 11)/ws for c in range(3)], -1); flat = np.clip(flat*(1+.85*np.clip(ws*3, 0, 1)[..., None]*(tone/np.maximum(near_l, .05)-1)), 0, 1)   # attenua ombre e pieghe della foto
YY, XX = np.mgrid[0:fh, 0:fw]; fold = np.zeros((fh, fw))   # pieghe ai lati della bocca: restano appena accennate
for a0, b0, rr in (((654, 584), (630, 614), 12), ((630, 614), (603, 660), 20), ((603, 660), (612, 705), 20), ((808, 592), (854, 642), 18), ((854, 642), (854, 705), 20)):
    a0, b0 = np.array(a0, float), np.array(b0, float); e = b0-a0; t = np.clip(((XX-a0[0])*e[0]+(YY-a0[1])*e[1])/(e@e), 0, 1); fold = np.maximum(fold, np.exp(-((XX-a0[0]-t*e[0])**2+(YY-a0[1]-t*e[1])**2)/(2*rr*rr/1.6)))
fold *= .92*(1-ss(.5, .9, features)); flat = flat*(1-fold[..., None])+tone*(1+(Lum/np.maximum(lp(Lum, 3), .05)-1)*.35)[..., None]*fold[..., None]
def sample(im, xy):
    X, Y = xy[:, 0].clip(0, fw-2), xy[:, 1].clip(0, fh-2); i, j = X.astype(int), Y.astype(int); u, v = X-i, Y-j
    if im.ndim == 3: u, v = u[:, None], v[:, None]
    return im[j, i]*(1-u)*(1-v)+im[j, i+1]*u*(1-v)+im[j+1, i]*(1-u)*v+im[j+1, i+1]*u*v
g1 = toPhoto(Q[:, :2]); g2 = toPhoto(Q[:, :2]*[-1, 1])
front = (Q[:, 1] > 1.47)*ss(.12, .5, N[:, 2])*ss(.02, .045, Q[:, 2]); w1 = ss(2, 22, sample(clean, g1))*front; w2 = ss(2, 22, sample(clean, g2))*front*(1-w1)
lum = C @ np.array([.4, .45, .15]); k = lum/np.median(lum[(Q[:, 1] > 1.6) & (Q[:, 2] > .1)]); grain = (soft(k, 1)-soft(k, 6))
skin = tone*(1+grain[:, None]*.35)*(1-.10*ss(.06, -.02, Q[:, 2])[:, None])
lb = np.clip(soft(lum, 2)/np.maximum(soft(lum, 45), .05), .6, 1.25); sotto = ss(1.50, 1.44, Q[:, 1]); warm = np.array([1, .93, .90])
skin = skin*(1-sotto)[:, None]+tone*(1+(lb-1)[:, None]*.75)*np.where((lb < 1)[:, None], warm**((1-lb)[:, None]*3), 1)*(1-.05*sotto)[:, None]*sotto[:, None]
for pt in ([(538, 432), (560, 416), (625, 412), (670, 432), (660, 446), (600, 436)], [(748, 428), (770, 402), (840, 380), (896, 414), (840, 404), (770, 428)]):   # sopracciglia più scure e piene
    b_ = np.exp(-(np.maximum(0, -poly(pt))/7)**2)[..., None]; flat = flat*(1-b_)+b_*np.minimum(flat, tone*np.clip(flat/tone, .02, 1)**2.1)
c1, c2 = sample(flat, g1), sample(flat, g2)
skin = skin*(1-w1-w2)[:, None]+c1*w1[:, None]+c2*w2[:, None]
# palpebre nascoste: niente occhio stampato sulla pelle quando sbatte le ciglia
ap = np.maximum(sample(aper, g1), -99); skin = mix(skin, tone*np.array([.72, .64, .62]), soft(ss(-3.5, .5, ap), 1))
ly = warp(np.array([[0, m(600, 902)[1]]]))[0, 1]; inside = (Q[:, 2] > .05)*ss(.0, -.35, N[:, 2])*(np.hypot(Q[:, 0]/.04, (Q[:, 1]-ly)/.02) < 1); inside = inside*(Q[:, 1] < 1.594); skin = mix(skin, [.50, .20, .21], inside)
nari = ss(1.594, 1.597, Q[:, 1])*ss(1.618, 1.612, Q[:, 1])*(np.abs(Q[:, 0]) < .022)*(Q[:, 2] > .125)*ss(.05, -.3, N[:, 2]); skin = mix(skin, [.24, .11, .09], soft(nari, 1))     # interno delle narici in ombra
# cuoio capelluto scuro sotto i capelli
HL = lambda x: 1.722-1.9*np.abs(x-.004)**1.55-1.6*np.maximum(0, np.abs(x)-.058)
hl = HL(Q[:, 0]); behind = ss(.058, .044, Q[:, 2])*ss(1.60, 1.625, Q[:, 1])*ss(.105, .03, Q[:, 2]); ear = np.abs(Q[:, 0]) > .079
scalp = np.maximum(ss(-.004, .004, Q[:, 1]-hl), behind*(~ear)*ss(.035, .01, Q[:, 2])); scalp *= Q[:, 1] > 1.5; scalp *= 1-ss(.076, .080, np.abs(Q[:, 0]))*ss(1.692, 1.686, Q[:, 1])*(Q[:, 2] > -.02); skin = mix(skin, [.02, .016, .017], soft(scalp, 5))
# sotto l'abito la pelle non si vede mai: tinta unita, senza dettagli anatomici, e via le parti dell'atlante non usate
sotto_abito = (np.abs(Q[:, 0]) < .24)*ss(1.33, 1.30, Q[:, 1])*ss(.70, .76, Q[:, 1]); skin = mix(skin, tone*.95, sotto_abito)
r0, r1, c0, c1_ = [int(v*S) for v in (.15, .37, .24, .46)]; blk = px[r0:r1, c0:c1_]; blk[~has[r0:r1, c0:c1_], :3] = tone*.95
px[iy, ix, :3] = np.clip(skin, 0, 1); px[..., 3] = 1; img.pixels.foreach_set(px.ravel()); img.update(); img.pack()
bpy.data.objects.remove(O.pop('Human.mindfront_eyebrows_02'))

# ---- naso: dorso dritto e sottile, punta piccola, narici strette. Dopo la pelle, così il disegno resta attaccato alla superficie ----
NASO = {'point-width-decr': .5, 'width1-decr': .35, 'width2-decr': .7, 'width3-decr': .3, 'greek-incr': .45, 'hump-incr': .4}
dn_ = np.zeros((nv, 3))
for n, w in NASO.items():
    for l in gzip.open(f'{DATA}/targets/nose/nose-{n}.target.gz', 'rt'):
        p = l.split()
        if len(p) == 4 and p[0] != '#': dn_[int(p[0])] += w*.1*np.array(list(map(float, p[1:])))
move(face, dn_[ids]*(P0[:, 1] > 1.5)[:, None]); P = co(face)
x, y, z = P.T; e = np.zeros_like(P); av = ss(.128, .142, z); g = lambda v, c, r: np.exp(-((v-c)/r)**2)
e[:, 0] = -x*av*(.23*ss(.036, .020, np.abs(x))*g(y, 1.606, .016)+.14*g(y, 1.608, .008)*ss(.166, .173, z))      # ali e punta si stringono con dolcezza, senza pieghe
e[:, 2] = av*(.0026*g(y, 1.624, .0085)*g(x, 0, .0065)-.0010*g(y, 1.606, .006)*g(x, 0, .012)*ss(.160, .172, z))   # riempie il dorso sopra la punta
e[:, 1] = av*.0016*g(y, 1.600, .007)*g(x, 0, .010)*ss(.160, .170, z)
move(face, e); P = co(face)

# ---- capelli lunghi: guide che scendono dalla riga lungo il cranio e poi cadono, appoggiandosi alle spalle ----
bpy.data.objects.remove(O.pop('Human.ponytail01'))
face.data.calc_loop_triangles(); tree = BVHTree.FromPolygons([tuple(p) for p in P], [tuple(t.vertices) for t in face.data.loop_triangles])
btree = BVHTree.FromPolygons([tuple(map(float, a)) for a in np.vstack([K['skin_p'], K['dress_p'], K['skirt_p']])], [tuple(map(int, t)) for t in np.vstack([K['skin_t'], K['dress_t']+len(K['skin_p']), K['skirt_t']+len(K['skin_p'])+len(K['dress_p'])])])
def rest(p, gap):                                    # spinge fuori dal busto
    for _ in range(2):
        h = btree.find_nearest(Vector(p), .12)
        if h[0] is None: return p
        n = np.array(h[1]); s0 = np.dot(p-np.array(h[0]), n)
        if s0 < gap: p = p+n*(gap-s0)
    return p
CEN = np.array([0, 1.655, .012])
def skull(dirv):
    h = tree.ray_cast(Vector(CEN+dirv*.3), Vector(-dirv)); return np.linalg.norm(np.array(h[0])-CEN) if h[0] else .1
unit = lambda v: v/np.linalg.norm(v)
vol = lambda u, attacco=False: .015*(ss(.0, .40, u) if attacco else 1)*(1-.45*u)          # i capelli si alzano dalla riga e dall'attaccatura
def dietro(side, a, u, y1, p):                       # ciocche dietro: coprono la nuca, dall'orecchio al centro, e scendono sulla schiena
    b = a if side > 0 else max(0, (a-.46)/.54); w = ss(1.53, 1.43, y1)
    return np.array([side*(.086*(1-b)**.8+.004)*(1+.10*w), y1, -.018-.060*b**.7-(.060-.045*b)*w+.040*b*ss(1.38, 1.22, y1)])
def guide(side, a, lift, tip, n=26, root=None):
    """side -1 destra di lei (davanti alla spalla), +1 sinistra (dietro l'orecchio). a: 0 davanti .. 1 dietro"""
    part = np.array([.010, 1.735+.010*math.sin(a*3), .098-.165*a]); d0 = unit((part if root is None else root)-CEN)
    az = side*math.radians((52+a*128) if side < 0 else (100+a*80)); d1 = unit(np.array([math.sin(az), -.10, math.cos(az)])); pts = []
    for u in np.linspace(0, 1, 11):
        fw_ = (.62 if side < 0 else .50)*(1-a)**1.5; q = unit(d0*(1-u)+d1*u+np.array([side*.45*u*(1-u), .20*u*(1-u), fw_*u*(1-u)*1.6]))
        r = skull(q); pts.append(CEN+q*(min(r, .088 if abs(q[0]) > .8 else .15)+vol(u, root is not None)+lift*(.25+.75*math.sin(min(1, u*1.5)*math.pi/2))))
    p = pts[-1].copy(); L = p[1]-tip; m_ = n-11
    front = side < 0 and a < .46
    for i in range(1, m_+1):
        u = i/m_; y1 = pts[10][1]-L*u; tgt = np.array([-.062-.052*(a/.46)-.012*u, y1, .075+.055*u-.11*a]) if front else dietro(side, a, u, y1, p)
        k = .16 if front else .20; p = np.array([p[0]+(tgt[0]-p[0])*k, y1, p[2]+(tgt[2]-p[2])*k]); p = rest(p, .011+lift*.8); p[1] = min(p[1], pts[-1][1]-.002) if u < .98 else p[1]; pts.append(p.copy())
    pts = np.array(pts)
    for _ in range(3): pts[1:-1] = (pts[:-2]+2*pts[1:-1]+pts[2:])/4
    for i in range(12):                              # la lisciatura accorcia: riporta i punti fuori dal cranio
        d = pts[i]-CEN; r = np.linalg.norm(d); q = d/r
        if d[1] > -.03: pts[i] = CEN+q*max(r, min(skull(q), .088 if abs(q[0]) > .8 else .15)+vol(min(1, i/10), root is not None)+max(.0022, lift*(.35+.65*min(1, i/4))))
    for i in range(14):                              # sagoma tonda in alto: niente spigoli ai lati della testa
        d = pts[i]-CEN; q = d/np.linalg.norm(d)
        if d[1] > 0: r = 1/math.sqrt((q[0]/.106)**2+(q[1]/.139)**2+(q[2]/.165)**2); pts[i] = CEN+q*max(min(np.linalg.norm(d), r+lift*.5), min(skull(q), .15)+.002)
    return pts
V, UV, FC, NR = [], [], [], []
def ribbon(path, w, u0, u1, twist=0):
    n = len(path); tan = np.gradient(path, axis=0); b0 = len(V)
    for i, p in enumerate(path):
        out = p-CEN; out[1] *= .35 if p[1] < CEN[1] else 1; out = unit(out); s = unit(np.cross(unit(tan[i]), out)); s = unit(s+out*twist)
        k = w*min(1, .35+i*.33)*(.75+.25*math.sin(math.pi*min(1, i/(n-1)*1.4)))*(1-.45*max(0, i/(n-1)-.8)/.2)
        for e, uu in ((-1, u0), (1, u1)): V.append(p+s*e*k/2); UV.append((uu, 1-i/(n-1))); NR.append(unit(out+s*e*.35))
        if i: j = b0+2*i; FC.append((j-2, j-1, j+1, j))
for side in (-1, 1):
    for layer, (cnt, lift, w) in enumerate(((54, .004, .026), (60, .008, .018), (54, .012, .011), (18, .016, .003))):
        for i in range(cnt):
            a = min(1, max(0, (i+rng.uniform(-.4, .4))/(cnt-1)))**(1.5 if side < 0 else 1); tip = 1.13+rng.uniform(-.02, .02)+(0 if layer < 3 else rng.uniform(-.01, .05))
            g = guide(side, a, lift*rng.uniform(.9, 1.1), tip); c = rng.integers(0, 8)
            ribbon(g, w*rng.uniform(.85, 1.15), c/8+.004, (c+1)/8-.004, rng.uniform(-.12, .12))
for side in (-1, 1):                                 # prima fila: nasce dall'attaccatura e va indietro
    for layer, (cnt, lift, w, up) in enumerate(((44, .003, .014, 0), (60, .006, .008, .002), (50, .009, .004, .004), (34, .004, .015, .009), (30, .005, .016, .017), (26, .006, .017, .025))):
        for i in range(cnt):
            t = min(1, max(0, (i+rng.uniform(-.4, .4))/(cnt-1))); hx = side*(.080*t)+.006*(1-t); hy = float(HL(hx))+rng.uniform(-.003, .004)+up
            h = tree.ray_cast(Vector((hx, hy, .3)), Vector((0, 0, -1)))
            if h[0] is None: continue
            c = rng.integers(0, 8); ribbon(guide(side, .02+.20*t+rng.uniform(0, .05), lift, 1.14+rng.uniform(-.03, .03), root=np.array(h[0])), w*rng.uniform(.85, 1.15), c/8+.004, (c+1)/8-.004, rng.uniform(-.1, .1))
me = bpy.data.meshes.new('hair'); me.from_pydata([tuple(p) for p in bl(np.array(V))], [], FC); ul = me.uv_layers.new()
for l in me.loops: ul.data[l.index].uv = UV[l.vertex_index]
me.polygons.foreach_set('use_smooth', [True]*len(me.polygons)); me.normals_split_custom_set_from_vertices([tuple(p) for p in bl(np.array(NR))])
hair = bpy.data.objects.new('Human.hair', me); bpy.context.collection.objects.link(hair)
W, H = 1024, 512; tex = np.zeros((H, W, 4), np.float32); vv = np.linspace(0, 1, H)[:, None]
for c in range(8):
    n = W//8; shade = np.zeros(n); cut = np.zeros(n)
    for f, am in ((9, .10), (30, .14), (n, .16)): shade += am*np.interp(np.linspace(0, 1, n), np.linspace(0, 1, f), rng.uniform(-1, 1, f))
    cut = .004+.030*np.interp(np.linspace(0, 1, n), np.linspace(0, 1, 26), rng.uniform(0, 1, 26))**1.5
    ed = np.minimum(np.arange(n), n-1-np.arange(n))/n; edge = ss(0, .10, ed)*.9+np.interp(np.arange(n), np.linspace(0, n, 40), rng.uniform(0, .5, 40))
    rad = 1-.045*np.interp(np.linspace(0, 1, n), np.linspace(0, 1, 30), rng.uniform(0, 1, 30))**1.4; al = ss(0, .02, vv-cut)*((vv < rad) & (edge+.35*(vv > .85) > .42)); v = (.74+shade)*(.80+.20*ss(0, .5, vv))*(1-.25*ss(.9, 1, vv)); s = slice(c*n, (c+1)*n)
    v = v**2*.075; tex[:, s, 0] = v*1.0; tex[:, s, 1] = v*.86; tex[:, s, 2] = v*.84; tex[:, s, 3] = al
hi = bpy.data.images.new('capelli', W, H, alpha=True); hi.pixels.foreach_set(np.clip(tex, 0, 1).ravel()); hi.pack()
mt = bpy.data.materials.new('hair'); mt.use_nodes = True; nt = mt.node_tree; tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = hi; bs = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
nt.links.new(tn.outputs['Color'], bs.inputs['Base Color']); nt.links.new(tn.outputs['Alpha'], bs.inputs['Alpha']); me.materials.append(mt)

for n in ('Human.female_casualsuit01', 'Icosphere'):
    if n in O: bpy.data.objects.remove(O[n])
# ---- ombre morbide ----
from ombre import salva
def dati(o):
    m = o.data; m.calc_loop_triangles(); n = np.empty(len(m.vertices)*3); m.vertices.foreach_get('normal', n); return co(o), gl(n.reshape(-1, 3)), np.array([t.vertices for t in m.loop_triangles])
hp_, hn_, ht_ = dati(hair); hn_ = np.array(NR); fp_, fn_, ft_ = dati(face); ok_ = (fp_[:, 1] > 1.455) & ((fp_[:, 1] > 1.54) | (np.abs(fp_[:, 0]) < .1)); ft_ = ft_[ok_[ft_].all(1)]; # il corpo originale sotto il collo non conta
salva(OUT.replace('.glb', '_ombre.bin'), {k: (K[k+'_p'].astype(float), K[k+'_n'].astype(float), K[k+'_t'].astype(int)) for k in ('skin', 'dress', 'skirt', 'shoes')}, (fp_, fn_, ft_), (hp_, hn_, ht_))
bpy.ops.object.select_all(action='DESELECT')
for o in bpy.data.objects:
    if o.type == 'MESH':
        w = o.matrix_world.copy(); o.parent = None; o.matrix_world = w; [o.modifiers.remove(m) for m in list(o.modifiers)]; o.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_animations=False, export_skins=False, export_morph_normal=False, export_yup=True)
print('OK', len(FC)*2, 'triangoli di capelli')
