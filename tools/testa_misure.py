"""Ricava la testa di Clo da tre immagini: cerca la persona, dentro il modello statistico ICT-FaceKit (scansioni vere, licenza MIT),
che sovrapposta alle immagini cade sugli stessi punti del viso. Niente ritocchi a mano: naso, bocca e mandibola escono dalle misure.
Uso: python tools/testa_misure.py <ICT-FaceKit/FaceXModel> face_landmarker.task frontale.png trequarti.png profilo.png testa.npz [anteprima.png]
Serve: pip install mediapipe scipy numba pillow. Le immagini sono 1408x1760; i punti in PROFILO valgono per quella usata qui."""
import sys, os, glob
import numpy as np
from numba import njit
from PIL import Image
from scipy.optimize import least_squares
from scipy.spatial import cKDTree
from scipy.spatial.transform import Rotation
SRC, TASK, *IMM = sys.argv[1:6]; OUT = sys.argv[6]; PREV = sys.argv[7] if len(sys.argv) > 7 else None
ss = lambda a, b, x: (lambda t: t*t*(3-2*t))(np.clip((x-a)/(b-a), 0, 1))

# ---- modello ----
def leggi(n): return np.array([l.split()[1:4] for l in open(f'{SRC}/{n}.obj') if l.startswith('v ')], float)
g = leggi('generic_neutral_mesh'); T, F, FT = [], [], []
for l in open(f'{SRC}/generic_neutral_mesh.obj'):
    if l.startswith('vt '): T.append(l.split()[1:3])
    elif l.startswith('f '): q = [x.split('/') for x in l.split()[1:]]; q = (q+q[-1:])[:4]; F.append([int(x[0])-1 for x in q]); FT.append([int(x[1])-1 for x in q])
F, FT, T = np.array(F), np.array(FT), np.array(T, float)
I = np.array([leggi(f'identity{i:03d}')-g for i in range(100)])
NOMI = sorted(os.path.basename(f)[:-4] for f in glob.glob(SRC+'/*.obj') if 'identity' not in f and 'generic' not in f and 'Pupil' not in f)
E = np.array([leggi(n)-g for n in NOMI]); USA = [i for i, n in enumerate(NOMI) if n.startswith(('eyeBlink', 'eyeSquint', 'cheekSquint', 'cheekRaiser', 'jawOpen', 'mouthClose', 'mouthDimple', 'mouthFrown', 'mouthLower', 'mouthRoll', 'mouthShrug', 'mouthSmile', 'mouthStretch', 'mouthUpper'))]
tri = np.vstack([F[:, [0, 1, 2]], F[F[:, 2] != F[:, 3]][:, [0, 2, 3]]]); tri = tri[(tri < 13294).all(1) | ((tri >= 21451) & (tri < 24591)).all(1)]

# ---- disegno e punti del viso ----
@njit
def raster(P, t, W, H):
    z = np.full((H, W), 1e9); k_ = np.full((H, W), -1); b = np.zeros((H, W, 3))
    for k in range(len(t)):
        a, c, d = P[t[k, 0]], P[t[k, 1]], P[t[k, 2]]; ar = (c[0]-a[0])*(d[1]-a[1])-(c[1]-a[1])*(d[0]-a[0])
        if abs(ar) < 1e-12: continue
        for y in range(max(0, int(np.floor(min(a[1], c[1], d[1])))), min(H-1, int(np.ceil(max(a[1], c[1], d[1]))))+1):
            for x in range(max(0, int(np.floor(min(a[0], c[0], d[0])))), min(W-1, int(np.ceil(max(a[0], c[0], d[0]))))+1):
                u = ((c[0]-x)*(d[1]-y)-(c[1]-y)*(d[0]-x))/ar; v = ((d[0]-x)*(a[1]-y)-(d[1]-y)*(a[0]-x))/ar; w = 1-u-v
                if u < 0 or v < 0 or w < 0: continue
                q = u*a[2]+v*c[2]+w*d[2]
                if q < z[y, x]: z[y, x] = q; k_[y, x] = k; b[y, x, 0] = u; b[y, x, 1] = v; b[y, x, 2] = w
    return k_, b
def proietta(P, c, f, W, H):
    q = Rotation.from_rotvec(c[:3]).apply(P)+np.array([c[3], c[4], -c[5]]); return np.c_[W/2+f*q[:, 0]/-q[:, 2], H/2-f*q[:, 1]/-q[:, 2], -q[:, 2]]
def disegna(P, c, f, W, H, col, luce=(-.35, .45, .82)):
    k, b = raster(proietta(P, c, f, W, H), tri, W, H); n = np.cross(P[tri[:, 1]]-P[tri[:, 0]], P[tri[:, 2]]-P[tri[:, 0]]); N = np.zeros_like(P); [np.add.at(N, tri[:, i], n) for i in range(3)]
    N = Rotation.from_rotvec(c[:3]).apply(N/(np.linalg.norm(N, axis=1)[:, None]+1e-9)); m = k >= 0; f_ = lambda A: (A[tri[k[m]]]*b[m][..., None]).sum(1); nn = f_(N); nn /= np.linalg.norm(nn, axis=1)[:, None]+1e-9
    im = np.full((H, W, 3), 130.); im[m] = f_(col)*(.35+.65*np.clip(nn @ np.array(luce), 0, 1))[:, None]; return im.clip(0, 255).astype(np.uint8), k, b
import mediapipe as mp
from mediapipe.tasks.python import BaseOptions, vision
DET = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(base_options=BaseOptions(model_asset_path=TASK), min_face_detection_confidence=.2))
def punti(a): return np.array([[q.x*a.shape[1], q.y*a.shape[0]] for q in DET.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(a))).face_landmarks[0]])[:468]
col = np.tile([225., 180, 155], (len(g), 1)); col[21451:24591] = 235; col[22221:23021] = col[23791:24591] = [60, 35, 25]
im, k, b = disegna(g, np.array([0, 0, 0, 0, 0, 60.]), 1500, 900, 900, col, (.3, .45, .84)); q = punti(im).round().astype(int).clip(0, 899)   # lo stesso rilevatore sul modello dice quale vertice è quale punto
LT, LB = tri[k[q[:, 1], q[:, 0]]], b[q[:, 1], q[:, 0]]; su = lambda A, t, w: np.einsum('nij,ni->nj', A[t], w)
foto = [np.array(Image.open(f).convert('RGB')) for f in IMM]; H, W = foto[0].shape[:2]; Fc = 4600.
Q = [punti(foto[0]), punti(foto[1]), np.zeros((468, 2))]
bordo = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109]
naso = [1, 2, 98, 327, 4, 5, 195, 197, 6, 168, 45, 275, 220, 440, 48, 278, 64, 294, 115, 344, 131, 360, 49, 279, 102, 331, 129, 358, 219, 439, 218, 438, 79, 309, 166, 392, 60, 290, 75, 305, 59, 289, 19, 94, 125, 354, 44, 274, 51, 281, 3, 248, 196, 419, 122, 351, 193, 417, 241, 461, 237, 457, 97, 326, 99, 328, 240, 460]
w0 = np.ones(468); w0[bordo] = .35; w0[naso] = 1.8; PESI = [w0.copy(), w0.copy(), np.zeros(468)]; PESI[0][bordo[8:29]] = 1.3; PESI[1][bordo[8:22]] = .7   # la mandibola conta
PROFILO = ((1, 1125, 714, 3), (168, 1050, 594, 2), (2, 1074, 759, 3), (0, 1071, 829, 3), (13, 1063, 845, 3), (199, 1045, 985, 1.5), (33, 925, 583, 4), (61, 965, 847, 2.5), (129, 1013, 738, 3), (234, 640, 690, 2))   # di profilo il rilevatore sbaglia
for j, x, y, w in PROFILO: Q[2][j] = x, y; PESI[2][j] = w
# contorno del profilo, ricalcato sull'immagine: la pelle in luce ha quasi il colore dello sfondo e una soglia lo perde
CONT = np.array([(187, 110), (196, 150), (206, 200), (212, 236), (213, 258), (205, 290), (199, 325), (201, 355), (222, 395), (245, 432), (262, 455), (275, 475), (276, 492), (262, 516), (240, 528), (222, 537), (219, 552), (221, 572), (223, 592), (221, 606), (209, 626), (214, 642), (212, 658), (200, 675), (193, 692), (194, 712), (199, 735), (198, 755), (190, 775), (172, 790)], float)+[850, 230]
ys = np.arange(342, 1020, 6.); sil = np.c_[np.interp(ys, CONT[:, 1], CONT[:, 0]), ys]

# ---- adattamento ----
nI, nE = len(I), len(USA); G = su(g, LT, LB); IL = np.array([su(x, LT, LB) for x in I]); EL = np.array([su(E[k], LT, LB) for k in USA]); S = None
def apri(x):
    e = x[nI:nI+3*nE].reshape(3, nE); return x[:nI], np.stack([e[0]+e[1], e[0]-e[1], e[0]+e[2]]), x[nI+3*nE:].reshape(3, 6)
pj = lambda P, c: proietta(P, c, Fc, W, H)[:, :2]
def scarto(x):
    a, e, c = apri(x); r = []; B = G+np.tensordot(a, IL, 1)
    for k in range(3): d = (pj(B+np.tensordot(e[k], EL, 1), c[k])-Q[k])*PESI[k][:, None]/4; r.append((d/np.sqrt(1+np.abs(d)/4)).ravel())
    if S: r.append(((pj(S['g']+np.tensordot(a, S['I'], 1)+np.tensordot(e[2], S['E'], 1), c[2])-S['q'])*S['n']).sum(1)/4.5)
    return np.concatenate(r+[a*5, x[nI:nI+3*nE]*2.2, x[nI+nE:nI+3*nE]*30, (e.clip(None, 0)*60).ravel(), ((e-.8).clip(0)*60).ravel()])
def contorno(x, P=None):
    a, e, c = apri(x); P = g+np.tensordot(a, I, 1)+np.tensordot(e[2], E[USA], 1) if P is None else P; k, b = raster(proietta(P, c[2], Fc, W, H), tri, W, H); o = []
    for X, y in sil:
        m = np.where(k[int(y)] >= 0)[0]
        if len(m): o.append((k[int(y), m.max()], b[int(y), m.max()], X, y))
    t, w = tri[[v[0] for v in o]], np.array([v[1] for v in o]); q = np.array([v[2:] for v in o]); d = np.gradient(q, axis=0); n = np.c_[d[:, 1], -d[:, 0]]; n /= np.linalg.norm(n, axis=1)[:, None]; ok = np.abs(d[:, 0]) < 25
    f = lambda A: su(A, t, w)[ok]; return dict(g=f(g), I=np.array([f(v) for v in I]), E=np.array([f(E[k]) for k in USA]), q=q[ok], n=n[ok], p=f(P))
x = np.zeros(nI+3*nE+18)
for k in range(3):
    f = lambda v: ((pj(G, v)-Q[k])*PESI[k][:, None]).ravel()/20
    x[nI+3*nE+6*k:][:6] = min((least_squares(f, [0, y0, z0, 0, 0, 70], loss='soft_l1') for y0 in ((-1.4, 1.4) if k == 2 else (-.4, 0, .4)) for z0 in (-.15, .1)), key=lambda r: r.cost).x
for giro in range(6):
    x = least_squares(scarto, x, x_scale=np.r_[np.ones(nI+3*nE), np.tile([.1, .1, .1, 1, 1, 5], 3)], max_nfev=12).x; S = contorno(x); a, e, c = apri(x)
    print('giro', giro, 'errore mediano in pixel', [np.median(np.linalg.norm(pj(G+np.tensordot(a, IL, 1)+np.tensordot(e[k], EL, 1), c[k])-Q[k], axis=1)[PESI[k] > 0]).round(1) for k in range(3)])
P = g+np.tensordot(a, I, 1); pelle = np.arange(len(g)); M = cKDTree(g).query(g*[-1, 1, 1])[1]
S = contorno(x); r = ((S['q']-pj(S['p'], c[2]))*S['n']).sum(1)*np.sign(S['n'][:, 0])*c[2][5]/Fc; yy = S['p'][:, 1]; o = np.argsort(yy)   # mento e fronte: quel che resta del profilo, distribuito con dolcezza
r = np.interp(np.linspace(-9, 12, 85), yy[o], r[o]); r = np.convolve(np.pad(r, 6, mode='edge'), np.hanning(13)/np.hanning(13).sum(), 'valid'); r *= ss(-3.8, -5.5, np.linspace(-9, 12, 85))+ss(4.5, 6.5, np.linspace(-9, 12, 85)); r = r.clip(-.5, .5)
print('correzione del profilo (cm): mento', r[8:20].mean().round(2), 'fronte', r[60:76].mean().round(2))
dz = lambda P: np.interp(P[:, 1], np.linspace(-9, 12, 85), r)*np.exp(-(P[:, 0]/np.where(P[:, 1] > 0, 5.5, 2.8))**2)*ss(3, 7, P[:, 2])*ss(-9.5, -7.5, P[:, 1])
P[:, 2] += .85*dz(P); P = .35*P+.65*((P+P[M]*[-1, 1, 1])/2)      # i visi veri non sono simmetrici, ma quasi
e0 = np.zeros(len(NOMI)); e0[USA] = e[:2].mean(0); e0 = np.array([(e0[i]+e0[NOMI.index(n[:-1]+{'L': 'R', 'R': 'L'}[n[-1]])])/2 if n[-2] == '_' else e0[i] for i, n in enumerate(NOMI)])   # il sorriso delle immagini
px = np.array([pj(P+np.tensordot(e[k], E[USA], 1), c[k]) for k in range(3)])
np.savez_compressed(OUT, P=P, F=F, T=T, FT=FT, E=E.astype('f4'), nomi=np.array(NOMI), px=px, sorriso=e0, specchio=M)
if PREV:
    o = []
    for k in range(3): r_ = disegna(P+np.tensordot(e[k], E[USA], 1), c[k], Fc, W, H, col)[0]; v = np.s_[250:1050, 450:1250]; o.append(np.vstack([foto[k][v], r_[v], foto[k][v]//2+r_[v]//2]))
    Image.fromarray(np.hstack(o)).resize((1500, 1500)).save(PREV)
