// Native C++17 studio luxury renderer for Al Zorike Perfumes (SAQL).
// Input: little-endian indexed mesh + camera + target + FOV + part IDs.
// Output: straight-alpha sRGB RGBA8. Zero external libraries.
#define SAQL_RENDERER
#include "saql.hpp"
#include <vector>
#include <string>
#include <algorithm>
#include <cstdint>
#include <cmath>
#ifdef _WIN32
#include <io.h>
#include <fcntl.h>
#endif

using namespace saql;
using namespace std;

template<typename T> T get() { T x; if (fread(&x, sizeof x, 1, stdin) != 1) exit(3); return x; }
float f() { return get<float>(); }
V readV() { return {f(), f(), f()}; }
double dot(V a, V b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
V rotate(V v, V a, double t) { return v * cos(t) + a.cross(v) * sin(t) + a * (dot(v, a) * (1 - cos(t))); }
double sat(double x) { return clamp(x, 0., 1.); }
double mix(double a, double b, double t) { return a + (b - a) * t; }

enum MatKind {
    MAT_OPAQUE = 0,
    MAT_GLASS  = 1,
    MAT_LIQUID = 2,
    MAT_GOLD   = 3,
    MAT_ALUM   = 4,
    MAT_MARBLE = 5,
    MAT_OUD    = 6,
    MAT_LABEL  = 7,
    MAT_ENAMEL = 8,
    MAT_TUBE   = 9
};

static bool starts(const string& s, const char* pre) { return s.rfind(pre, 0) == 0; }
static bool has(const string& s, const char* sub) { return s.find(sub) != string::npos; }

static MatKind classify(const string& id) {
    if (starts(id, "glass_")) return MAT_GLASS;
    if (starts(id, "dip_tube_")) return MAT_TUBE;
    if (starts(id, "liquid_")) return MAT_LIQUID;
    if (starts(id, "plinth_lower") || starts(id, "plinth_upper")) return MAT_MARBLE;
    if (starts(id, "oud_") || starts(id, "disc_oud")) return MAT_OUD;
    if (starts(id, "label_")) return MAT_LABEL;
    if (starts(id, "emblem_backing")) return MAT_ENAMEL;
    if (starts(id, "canister_body") || starts(id, "canister_neck") || starts(id, "atom_crimp") || starts(id, "pump_")) return MAT_ALUM;
    if (has(id, "gold") || has(id, "brass") || has(id, "trim") || has(id, "crown") || has(id, "ring") || has(id, "emblem_")) return MAT_GOLD;
    return MAT_OPAQUE;
}

static double hash2(double x, double y) {
    double s = sin(x * 127.1 + y * 311.7) * 43758.5453123;
    return s - floor(s);
}
static double noise2(double x, double y) {
    double ix = floor(x), iy = floor(y);
    double fx = x - ix, fy = y - iy;
    double ux = fx * fx * (3. - 2. * fx), uy = fy * fy * (3. - 2. * fy);
    double a = hash2(ix, iy), b = hash2(ix + 1, iy);
    double c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1);
    return mix(mix(a, b, ux), mix(c, d, ux), uy);
}
static double fbm(double x, double y) {
    double v = 0., a = 0.5;
    for (int i = 0; i < 4; ++i) {
        v += a * noise2(x, y);
        x *= 2.07; y *= 2.13; a *= 0.5;
    }
    return v;
}

struct Vert { V p, n, o; double ao, shade; };
struct Surface {
    string id;
    MatKind kind;
    vector<Vert> v;
    vector<unsigned> idx;
    V color;
    double rough, metal;
};
struct Point { double x, y, z; };
struct Pixel { float r, g, b, a; }; // premultiplied linear RGBA

constexpr int S = 1280, AA = 2;
const V keyDir  = V{-0.62, 0.92, 0.72}.unit();
const V rimDir  = V{ 0.78, 0.42, -0.46}.unit();
const V fillDir = V{ 0.72, 0.25, 0.65}.unit();
const V softL   = V{-0.82, 0.28, 0.48}.unit();
const V softR   = V{ 0.84, 0.22, 0.42}.unit();
const V softTop = V{ 0.02, 0.96, 0.28}.unit();
const V axisX = V{0, 1, 0}.cross(keyDir).unit();
const V axisUp = keyDir.cross(axisX);

vector<float> shadeMap(S * S, -1e9f);
double lightScale = 1.0;

Point shadow(V p) {
    return {S * .5 + lightScale * dot(p, axisX), S * .5 + lightScale * dot(p, axisUp), dot(p, keyDir)};
}

double visibility(V p, double cosine) {
    auto q = shadow(p);
    double bias = (1.6 + 3.2 * (1. - fabs(cosine))) / lightScale;
    int lit = 0;
    for (int j = -2; j <= 2; ++j) for (int i = -2; i <= 2; ++i) {
        int x = int(q.x) + i, y = int(q.y) + j;
        if (x < 0 || x >= S || y < 0 || y >= S || shadeMap[y * S + x] < q.z + bias) lit++;
    }
    return lit / 25.;
}

// Studio environment reflection (dual vertical softboxes + warm crown bounce + royal horizon)
static V studioEnv(V r, double rough) {
    double sharp = 1. - rough;
    double bandL = pow(sat(dot(r, softL)), mix(4., 68., sharp * sharp));
    double bandR = pow(sat(dot(r, softR)), mix(3., 48., sharp * sharp));
    // Vertical elongated studio strip softboxes
    double sxL = sat(1. - fabs(r.x + 0.56) * mix(1.4, 5.2, sharp));
    double syL = sat(1. - fabs(r.y - 0.14) * 1.15) * (r.z > -0.25 ? 1. : 0.25);
    double vBoxL = pow(sxL, 2.6) * syL;
    double sxR = sat(1. - fabs(r.x - 0.62) * mix(1.5, 5.8, sharp));
    double syR = sat(1. - fabs(r.y - 0.08) * 1.25) * (r.z > -0.25 ? 1. : 0.30);
    double vBoxR = pow(sxR, 3.0) * syR;
    double topGlow = pow(sat(dot(r, softTop)), mix(2., 18., sharp));
    double horizon = exp(-fabs(r.y + 0.06) * mix(2.2, 6.2, sharp));
    // Rich dark royal studio with champagne warm strips & soft cool rim
    V base = {0.065 + 0.05 * sat(r.y), 0.072 + 0.055 * sat(r.y), 0.11 + 0.075 * sat(r.y)};
    // Subtle warm bounce from floor below
    if (r.y < 0.) {
        double g = sat(-r.y);
        base = base + V{0.085, 0.062, 0.032} * (g * 0.45);
    }
    V env = base
        + V{1.05, 0.96, 0.80} * (vBoxL * 1.95 + bandL * 1.15)
        + V{0.82, 0.90, 1.08} * (vBoxR * 1.15 + bandR * 0.65)
        + V{1.02, 0.94, 0.82} * (topGlow * 1.35)
        + V{0.34, 0.29, 0.20} * (horizon * 0.48);
    return env;
}

// Filmic ACES-like tone map preserving saturated golds & rose hues
static float filmic(double x) {
    x = max(0., x);
    double a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
    return float(sat((x * (a * x + b)) / (x * (c * x + d) + e)));
}

static Pixel shadeOpaque(V p, V n, V o, V eye, const Surface& m, double ao, double tint) {
    V v = (eye - p).unit();
    if (dot(n, v) < 0) n = n * (-1);
    double rough = m.rough;
    double metal = m.metal;
    V albedo = m.color;

    // Object-space procedural material details (never slide on orbit)
    if (m.kind == MAT_MARBLE) {
        double warp = fbm(o.x * 2.1 + o.z * 1.4, o.z * 2.1 - o.y * 0.6);
        double vein1 = pow(sat(1. - fabs(sin((o.x * 1.6 + o.z * 2.3 + warp * 3.8)))), 14.0);
        double vein2 = pow(sat(1. - fabs(sin((o.x * 3.2 - o.z * 1.5 + warp * 5.2)))), 22.0);
        double sheen = fbm(o.x * 6.0, o.z * 6.0);
        albedo = albedo * (0.86 + 0.24 * sheen) + V{0.52, 0.42, 0.24} * (vein1 * 0.30 + vein2 * 0.14);
        rough = clamp(rough + (0.08 - 0.10 * sheen) - 0.06 * vein1, 0.12, 0.68);
    } else if (m.kind == MAT_ALUM) {
        double brush = sin(o.y * 220.0 + fbm(o.x * 24., o.y * 4.) * 3.0) * 0.5 + 0.5;
        double streak = noise2(o.x * 18.0 + o.z * 18.0, o.y * 3.0);
        albedo = albedo * (0.91 + 0.12 * brush + 0.05 * streak);
        rough = clamp(rough + (brush - 0.5) * 0.09, 0.14, 0.55);
    } else if (m.kind == MAT_GOLD) {
        double brush = fbm(o.x * 26. + o.z * 26., o.y * 42.);
        double fine = sin((o.x + o.z) * 140. + brush * 4.) * 0.5 + 0.5;
        albedo = albedo * (0.93 + 0.11 * brush + 0.04 * fine);
        rough = clamp(rough + (brush - 0.5) * 0.08, 0.10, 0.48);
    } else if (m.kind == MAT_OUD) {
        double grain = fbm(o.x * 32. + o.y * 14., o.z * 32. - o.y * 18.);
        double pore = noise2(o.x * 75., o.z * 75.);
        albedo = albedo * (0.62 + 0.68 * grain + 0.16 * pore);
        rough = clamp(rough + (0.5 - grain) * 0.25, 0.38, 0.92);
    } else if (m.kind == MAT_LABEL) {
        double paper = fbm(o.x * 55., o.y * 55.);
        double guilloche = sin(o.x * 80.) * sin(o.y * 120.) * 0.5 + 0.5;
        albedo = albedo * (0.92 + 0.10 * paper + 0.04 * guilloche);
        if (starts(m.id, "label_canister")) {
            double edgeY = fabs(o.y + 0.32);
            if (edgeY < 0.016 || fabs(edgeY - 0.036) < 0.008) {
                albedo = V{0.76, 0.58, 0.24};
                metal = 0.88; rough = 0.22;
            }
        }
    } else if (m.kind == MAT_ENAMEL) {
        double radial = sqrt(o.x * o.x + (o.y - 1.72) * (o.y - 1.72));
        double sheen = 0.85 + 0.28 * (1. - sat(radial * 1.6));
        double speck = noise2(o.x * 60., o.y * 60.) * 0.06;
        albedo = albedo * (sheen + speck);
        rough = clamp(0.16 + 0.05 * speck, 0.12, 0.32);
    }

    V r = n * (2. * dot(v, n)) - v;
    double nv = sat(dot(n, v));
    double k = dot(n, keyDir);
    double vis = visibility(p, k);
    double rim = sat(dot(r, rimDir));
    double fl = sat(dot(n, fillDir));

    // Diffuse studio wrap + warm key + cool fill
    double soft = 0.28 + 0.12 * n.y + 0.10 * n.z + 0.06 * n.x;
    double diffKey = sat(k * 0.82 + 0.18) * (0.32 + 0.68 * vis);
    double diffFill = fl * 0.30;
    double diff = (soft + 0.96 * diffKey + diffFill) * (0.58 + 0.42 * ao) * tint;

    // Specular & studio environment reflection
    V env = studioEnv(r, rough);
    double specPow = 6. + 140. * pow(1. - rough, 2.2);
    double keySpec = pow(sat(dot(r, keyDir)), specPow) * vis * (1. - 0.72 * rough);
    double rimSpec = pow(rim, 4. + 52. * pow(1. - rough, 2.0)) * (1. - 0.65 * rough);

    auto f0c = [&](double c) { return 0.04 * (1. - metal) + c * metal; };
    double frBase = pow(1. - nv, 5.);
    V F = {
        f0c(albedo.x) + (1. - f0c(albedo.x)) * frBase,
        f0c(albedo.y) + (1. - f0c(albedo.y)) * frBase,
        f0c(albedo.z) + (1. - f0c(albedo.z)) * frBase
    };

    V out;
    if (m.kind == MAT_LIQUID) {
        // Luminous backlit perfume elixir glow!
        double heightGrad = sat((o.y + 0.42) / 0.72);
        double backLit = pow(1. - nv, 1.55);
        double core = 0.58 + 0.45 * heightGrad + 0.35 * (1. - heightGrad) * backLit;
        V glow = albedo * (core * (0.62 + 0.65 * diffKey + 0.25 * fl));
        double spec = keySpec * 2.2 + rimSpec * 0.95;
        out = glow + V{1.05, 0.96, 0.80} * (spec * 0.55) + env * (F.x * 0.55);
    } else {
        double specEnergy = 0.68 * (0.42 + 0.58 * ao);
        out = {
            albedo.x * (1. - metal) * diff * 1.03 + F.x * (env.x * specEnergy + 2.4 * keySpec + 1.05 * rimSpec),
            albedo.y * (1. - metal) * diff * 1.00 + F.y * (env.y * specEnergy + 2.2 * keySpec + 1.00 * rimSpec),
            albedo.z * (1. - metal) * diff * 0.97 + F.z * (env.z * specEnergy + 2.0 * keySpec + 1.06 * rimSpec)
        };
    }

    // Subtle soft gold rim separation so dark silhouettes glow against deep navy backdrop
    double edgeRim = pow(1. - nv, 3.6) * sat(n.y * 0.5 + 0.55) * (0.22 + 0.38 * metal);
    out = out + V{0.85, 0.72, 0.46} * (edgeRim * 0.28);

    // Subtle vertical ambient grounding near base of pedestal
    double contact = sat((p.y + 0.95) * 2.5);
    out = out * (0.86 + 0.14 * contact);

    return {filmic(out.x), filmic(out.y), filmic(out.z), 1.0f};
}

static Pixel shadeGlass(V p, V n, V eye, const Surface& m, bool isFront, bool isTube) {
    V v = (eye - p).unit();
    if (dot(n, v) < 0) n = n * (-1);
    V r = n * (2. * dot(v, n)) - v;
    double nv = sat(dot(n, v));
    double fres = 0.055 + 0.945 * pow(1. - nv, isTube ? 2.4 : 3.2);
    double rough = isTube ? 0.26 : m.rough;
    V env = studioEnv(r, rough);

    double keySpec = pow(sat(dot(r, keyDir)), isTube ? 28. : 165.) * 3.8;
    double rimSpec = pow(sat(dot(r, rimDir)), isTube ? 18. : 64.) * 1.85;
    double thickRim = pow(1. - nv, isTube ? 1.8 : 2.1);

    // Subtle crisp glass rim absorption tint (base color tinted delicately)
    V tint = m.color * 0.85 + V{0.15, 0.15, 0.15};
    double alpha;
    V col;
    if (isTube) {
        alpha = clamp(0.18 + 0.38 * fres, 0.16, 0.55);
        col = tint * 0.65 + env * 0.55 + V{1.0, 0.96, 0.88} * (keySpec * 0.25);
    } else if (!isFront) {
        alpha = clamp(0.08 + 0.22 * thickRim, 0.06, 0.34);
        col = tint * (0.36 + 0.45 * thickRim) + env * 0.22;
    } else {
        // Crystal clear center, strong specular bands & luminous glass edge shoulders!
        double lum = env.x * 0.30 + env.y * 0.55 + env.z * 0.15;
        alpha = clamp(0.11 + 0.58 * fres + 0.18 * sat(lum - 0.18) + 0.26 * sat(keySpec * 0.35 + rimSpec * 0.25), 0.11, 0.90);
        col = tint * (0.28 + 0.72 * thickRim) * 0.62
            + env * (0.48 + 0.92 * fres)
            + V{1.05, 0.98, 0.86} * (keySpec * 0.58)
            + V{0.82, 0.90, 1.05} * (rimSpec * 0.42);
    }
    return {filmic(col.x), filmic(col.y), filmic(col.z), float(alpha)};
}

template<class Draw>
void triangle(Point a, Point b, Point c, int W, int H, Draw draw) {
    double bx = b.x - a.x, by = b.y - a.y, cx = c.x - a.x, cy = c.y - a.y;
    double det = bx * cy - by * cx;
    if (abs(det) < 1e-10) return;
    int x0 = max(0, (int)floor(min({a.x, b.x, c.x}))), x1 = min(W - 1, (int)ceil(max({a.x, b.x, c.x})));
    int y0 = max(0, (int)floor(min({a.y, b.y, c.y}))), y1 = min(H - 1, (int)ceil(max({a.y, b.y, c.y})));
    for (int y = y0; y <= y1; ++y) for (int x = x0; x <= x1; ++x) {
        double dx = x + .5 - a.x, dy = y + .5 - a.y;
        double v = (dx * cy - dy * cx) / det, w = (bx * dy - by * dx) / det, u = 1 - v - w;
        if (u >= -1e-8 && v >= -1e-8 && w >= -1e-8) draw(y * W + x, u, v, w);
    }
}

static void blendOver(Pixel& dst, const Pixel& src) {
    // src & dst are straight-alpha inside shade*, convert via premultiplied accumulation
    float sa = src.a;
    dst.r = dst.r * (1.f - sa) + src.r * sa;
    dst.g = dst.g * (1.f - sa) + src.g * sa;
    dst.b = dst.b * (1.f - sa) + src.b * sa;
    dst.a = sa + dst.a * (1.f - sa);
}

int main() {
#ifdef _WIN32
    _setmode(_fileno(stdin), _O_BINARY);
    _setmode(_fileno(stdout), _O_BINARY);
#endif
    int W = get<unsigned>() * AA, H = get<unsigned>() * AA, N = get<unsigned>();
    if (W <= 0 || H <= 0 || W > 8192 || H > 8192 || N < 1 || N > 100000) return 3;
    double yaw = f(), pitch = f(), dist = f();
    V target = readV();
    double fov = f();
    double extent = 0.05;
    V eye{0, 0, dist};
    auto orbit = [&](V x) { return rotate(rotate(x - target, {0, 1, 0}, yaw), {1, 0, 0}, pitch); };
    auto orbitN = [&](V x) { return rotate(rotate(x, {0, 1, 0}, yaw), {1, 0, 0}, pitch); };

    vector<Surface> scene(N);
    for (auto& m : scene) {
        unsigned idLen = get<unsigned>();
        if (idLen > 256) return 3;
        m.id.resize(idLen);
        if (idLen && fread(m.id.data(), 1, idLen, stdin) != idLen) return 3;
        m.kind = classify(m.id);

        unsigned n = get<unsigned>(), q = get<unsigned>(), c = get<unsigned>();
        if (n < 3 || n > 5000000 || q % 3 || q > 30000000) return 3;
        m.rough = f(); m.metal = f();
        auto linear = [](unsigned x) { return pow((x & 255) / 255., 2.2); };
        m.color = {linear(c >> 16), linear(c >> 8), linear(c)};
        V pivot = readV(), travel = readV(), axis = readV();
        double angle = f(), t = f();
        m.v.resize(n); m.idx.resize(q);
        for (auto& w : m.v) {
            V localP = readV();
            V localN = readV();
            w.o = localP;
            w.p = orbit(rotate(localP - pivot, axis, angle * t) + pivot + travel * t);
            w.n = orbitN(rotate(localN, axis, angle * t));
            extent = max(extent, sqrt(dot(w.p, w.p)));
            if (w.p.z >= dist - 0.1) { fprintf(stderr, "Increase camera distance\n"); return 4; }
        }
        for (auto& w : m.v) { w.ao = f(); w.shade = f(); }
        for (auto& i : m.idx) { i = get<unsigned>(); if (i >= n) return 3; }
    }

    lightScale = 0.47 * S / extent;
    // Shadow map from opaque parts only so crystal glass stays bright and liquid glows warmly!
    for (auto& m : scene) {
        if (m.kind == MAT_GLASS || m.kind == MAT_TUBE) continue;
        for (size_t j = 0; j < m.idx.size(); j += 3) {
            auto a = shadow(m.v[m.idx[j]].p), b = shadow(m.v[m.idx[j + 1]].p), c = shadow(m.v[m.idx[j + 2]].p);
            triangle(a, b, c, S, S, [&](int i, double u, double v, double w) {
                shadeMap[i] = max(shadeMap[i], float(u * a.z + v * b.z + w * c.z));
            });
        }
    }

    vector<Pixel> pixels(W * H, {0.f, 0.f, 0.f, 0.f});
    vector<float> depth(W * H, 0.f);
    auto project = [&](V p) {
        double z = 1. / (dist - p.z);
        return Point{W * .5 + fov * H * p.x * z, H * .5 - fov * H * p.y * z, z};
    };

    // Pass 1: opaque geometry
    for (auto& m : scene) {
        if (m.kind == MAT_GLASS || m.kind == MAT_TUBE) continue;
        for (size_t j = 0; j < m.idx.size(); j += 3) {
            const auto& A = m.v[m.idx[j]], & B = m.v[m.idx[j + 1]], & C = m.v[m.idx[j + 2]];
            auto a = project(A.p), b = project(B.p), c = project(C.p);
            triangle(a, b, c, W, H, [&](int i, double u, double v, double w) {
                u *= a.z; v *= b.z; w *= c.z;
                double z = u + v + w;
                if (z <= depth[i]) return;
                depth[i] = float(z); u /= z; v /= z; w /= z;
                V p = A.p * u + B.p * v + C.p * w;
                V n = A.n * u + B.n * v + C.n * w;
                V o = A.o * u + B.o * v + C.o * w;
                if (dot(n, n) < 1e-16) n = A.n;
                pixels[i] = shadeOpaque(p, n.unit(), o, eye, m,
                                        A.ao * u + B.ao * v + C.ao * w,
                                        A.shade * u + B.shade * v + C.shade * w);
            });
        }
    }

    // Pass 2: translucent glass back walls + dip tubes (depth-read against opaque only)
    for (auto& m : scene) {
        if (m.kind != MAT_GLASS && m.kind != MAT_TUBE) continue;
        vector<float> gDepth(W * H, 0.f);
        for (size_t j = 0; j < m.idx.size(); j += 3) {
            const auto& A = m.v[m.idx[j]], & B = m.v[m.idx[j + 1]], & C = m.v[m.idx[j + 2]];
            auto a = project(A.p), b = project(B.p), c = project(C.p);
            triangle(a, b, c, W, H, [&](int i, double u, double v, double w) {
                u *= a.z; v *= b.z; w *= c.z;
                double z = u + v + w;
                if (z <= depth[i] || z <= gDepth[i]) return;
                u /= z; v /= z; w /= z;
                V p = A.p * u + B.p * v + C.p * w;
                V n = A.n * u + B.n * v + C.n * w;
                if (dot(n, n) < 1e-16) n = A.n;
                n = n.unit();
                V viewDir = (eye - p).unit();
                if (m.kind == MAT_GLASS && dot(n, viewDir) >= 0) return; // back wall only
                gDepth[i] = float(z);
                blendOver(pixels[i], shadeGlass(p, n, eye, m, false, m.kind == MAT_TUBE));
            });
        }
    }

    // Pass 3: translucent glass front walls (specular softbox reflections & Fresnel shoulders)
    for (auto& m : scene) {
        if (m.kind != MAT_GLASS) continue;
        vector<float> gDepth(W * H, 0.f);
        for (size_t j = 0; j < m.idx.size(); j += 3) {
            const auto& A = m.v[m.idx[j]], & B = m.v[m.idx[j + 1]], & C = m.v[m.idx[j + 2]];
            auto a = project(A.p), b = project(B.p), c = project(C.p);
            triangle(a, b, c, W, H, [&](int i, double u, double v, double w) {
                u *= a.z; v *= b.z; w *= c.z;
                double z = u + v + w;
                if (z <= depth[i] || z <= gDepth[i]) return;
                u /= z; v /= z; w /= z;
                V p = A.p * u + B.p * v + C.p * w;
                V n = A.n * u + B.n * v + C.n * w;
                if (dot(n, n) < 1e-16) n = A.n;
                n = n.unit();
                V viewDir = (eye - p).unit();
                if (dot(n, viewDir) < 0) return; // front wall only
                gDepth[i] = float(z);
                blendOver(pixels[i], shadeGlass(p, n, eye, m, true, false));
            });
        }
    }

    int count = 0;
    vector<unsigned char> row(W / AA * 4);
    for (int y = 0; y < H; y += AA) {
        for (int x = 0; x < W; x += AA) {
            double r = 0, g = 0, b = 0, a = 0;
            for (int j = 0; j < AA; ++j) for (int i = 0; i < AA; ++i) {
                auto p = pixels[(y + j) * W + x + i];
                r += p.r; g += p.g; b += p.b; a += p.a;
            }
            auto enc = [&](double c) {
                return a > 1e-6 ? int(0.5 + 255. * pow(sat(c / a), 1. / 2.2)) : 0;
            };
            int o = 4 * x / AA;
            row[o]     = (unsigned char)enc(r);
            row[o + 1] = (unsigned char)enc(g);
            row[o + 2] = (unsigned char)enc(b);
            row[o + 3] = (unsigned char)int(0.5 + 255. * sat(a / (AA * AA)));
            if (a > 0) ++count;
        }
        if (fwrite(row.data(), 1, row.size(), stdout) != row.size()) return 6;
    }
    return count ? 0 : 5;
}
