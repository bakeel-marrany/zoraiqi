// Procedural C++17 3D flagship boutique scene for Al Zorike Perfumes (SAQL).
// Every mesh uses clean outward unit normals (dP/du cross dP/dv) with non-zero pole radii.
// Opaque parts are emitted first; translucent dip tubes and glass shells are emitted last.
#include "engine/saql.hpp"

using saql::Scene;
using saql::V;
using saql::tau;

namespace {

inline double sgn(double x) { return x < 0.0 ? -1.0 : 1.0; }
inline double spow(double x, double e) { return sgn(x) * pow(fabs(x) + 1e-12, e); }
inline double lerp(double a, double b, double t) { return a + (b - a) * t; }
inline double smooth(double t) { t = t < 0 ? 0 : (t > 1 ? 1 : t); return t * t * (3 - 2 * t); }

// Superellipse cross-section point at angle theta in [0, tau], exponent n (2=circle, >2=rounded box)
inline void superXY(double theta, double rx, double rz, double n, double& x, double& z) {
    double c = cos(theta), s = sin(theta);
    double e = 2.0 / n;
    x = rx * spow(s, e);
    z = rz * spow(c, e);
}

// Smooth Catmull-Rom profile interpolation (zero stair-step bevel rings on curved shoulders!)
struct Prof { double y, rx, rz, n; };
inline double cr(double p0, double p1, double p2, double p3, double t) {
    double t2 = t * t, t3 = t2 * t;
    return 0.5 * ((2.0 * p1) + (-p0 + p2) * t +
                  (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2 +
                  (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3);
}
inline Prof sampleProf(const Prof* pts, int cnt, double v) {
    double t = v * (cnt - 1);
    int i = int(floor(t));
    if (i >= cnt - 1) return pts[cnt - 1];
    double f = t - i;
    int i0 = i > 0 ? i - 1 : 0;
    int i1 = i;
    int i2 = i + 1 < cnt ? i + 1 : cnt - 1;
    int i3 = i + 2 < cnt ? i + 2 : cnt - 1;
    double rx = cr(pts[i0].rx, pts[i1].rx, pts[i2].rx, pts[i3].rx, f);
    double rz = cr(pts[i0].rz, pts[i1].rz, pts[i2].rz, pts[i3].rz, f);
    double nn = cr(pts[i0].n,  pts[i1].n,  pts[i2].n,  pts[i3].n,  f);
    return {
        lerp(pts[i1].y, pts[i2].y, f),
        rx < 0.004 ? 0.004 : rx,
        rz < 0.004 ? 0.004 : rz,
        nn < 1.6 ? 1.6 : nn
    };
}

// General rounded lathe / superellipse solid along Y (outward normal = dP/du x dP/dv)
template<int K>
void addSuperLathe(Scene& s, const char* id, int nu, int nv,
                   unsigned color, double rough, double metal,
                   V center, V pivot, V travel, V axis, double angle,
                   const Prof (&pts)[K], double fluteAmp = 0.0, int flutes = 0) {
    s.patch(id, nu, nv, color, rough, metal, pivot, travel, axis, angle,
            [=](double u, double v) -> V {
                double th = u * tau;
                Prof p = sampleProf(pts, K, v);
                double fl = (flutes > 0) ? (1.0 + fluteAmp * cos(th * flutes)) : 1.0;
                double x, z;
                superXY(th, p.rx * fl, p.rz * fl, p.n, x, z);
                return {center.x + x, center.y + p.y, center.z + z};
            });
}

// Swept circular tube along a parametric curve C(v)
template<class Curve>
void addTube(Scene& s, const char* id, int nu, int nv,
             unsigned color, double rough, double metal,
             V pivot, V travel, V axis, double angle,
             Curve C, double rStart, double rEnd, bool pulseLeaves = false, int leafCount = 10) {
    s.patch(id, nu, nv, color, rough, metal, pivot, travel, axis, angle,
            [=](double u, double v) -> V {
                double eps = 1e-3;
                V p = C(v);
                V p0 = C(v - eps < 0 ? 0 : v - eps);
                V p1 = C(v + eps > 1 ? 1 : v + eps);
                V T = (p1 - p0).unit();
                V up = fabs(T.y) < 0.9 ? V{0, 1, 0} : V{1, 0, 0};
                V B = T.cross(up).unit();
                V N = B.cross(T).unit();
                double r = lerp(rStart, rEnd, v);
                if (pulseLeaves) {
                    double env = sin(v * 3.14159265);
                    r *= (0.72 + 0.62 * env * fabs(sin(v * leafCount * 3.14159265)));
                }
                double th = u * tau;
                // Winding flipped so cross product points outward
                return p + (N * sin(th) + B * cos(th)) * r;
            });
}

// Thin curved front plaque patch conforming subtly to front face (+Z)
void addFrontPlaque(Scene& s, const char* id, int nu, int nv,
                    unsigned color, double rough, double metal,
                    V center, double w, double h, double zFront, double curve, double depth,
                    V pivot, V travel, V axis, double angle) {
    // Wrap closed pill/slab facing +Z with crisp beveled perimeter
    s.patch(id, nu, nv, color, rough, metal, pivot, travel, axis, angle,
            [=](double u, double v) -> V {
                // u: around rectangle perimeter; v: front-to-back extrusion with slight dome
                double th = u * tau;
                double px, py;
                superXY(th, w * 0.5, h * 0.5, 5.5, px, py);
                double radScale = (v < 0.25) ? lerp(0.015, 0.96, v / 0.25)
                                : (v < 0.55) ? lerp(0.96, 1.0, (v - 0.25) / 0.30)
                                : (v < 0.85) ? 1.0
                                : lerp(1.0, 0.015, (v - 0.85) / 0.15);
                double z = (v < 0.25) ? depth * 0.5
                         : (v < 0.55) ? lerp(depth * 0.5, depth * 0.18, (v - 0.25) / 0.30)
                         : (v < 0.85) ? lerp(depth * 0.18, -depth * 0.5, (v - 0.55) / 0.30)
                         : -depth * 0.5;
                double x = px * radScale;
                double y = py * radScale;
                double bend = -curve * x * x;
                // Reverse u orientation so outward normal points +Z on front
                return {center.x - x, center.y + y, center.z + zFront + z + bend};
            });
}

// Angled organic agarwood (oud) chip slab
void addOudChip(Scene& s, const char* id, unsigned color,
                V pos, double sx, double sy, double sz, double yaw, double tilt) {
    V axisTilt = {0.35, 0.15, 0.92};
    s.patch(id, 12, 8, color, 0.68, 0.04, pos, {0, 0, 0}, axisTilt, 0.0,
            [=](double u, double v) -> V {
                double th = u * tau;
                double ph = lerp(0.03, 3.11, v);
                double sp = sin(ph), cp = cos(ph);
                double gnarl = 1.0 + 0.22 * sin(th * 3.0 + ph * 2.0) + 0.12 * cos(th * 5.0 - ph * 3.0);
                double lx = sx * sp * sin(th) * gnarl;
                double ly = -sy * cp * (0.85 + 0.20 * sin(th * 2.0));
                double lz = sz * sp * cos(th) * gnarl;
                // Rotate by tilt then yaw
                double y1 = ly * cos(tilt) - lz * sin(tilt);
                double z1 = ly * sin(tilt) + lz * cos(tilt);
                double x2 = lx * cos(yaw) + z1 * sin(yaw);
                double z2 = -lx * sin(yaw) + z1 * cos(yaw);
                return {pos.x + x2, pos.y + y1, pos.z + z2};
            });
}

} // namespace

void product(Scene& s) {
    // =========================================================================
    // 1. STEPPED LUXURY MARBLE PLINTH & INLAID CHAMPAGNE-GOLD TRIM
    // =========================================================================
    const Prof plinthLow[] = {
        {-0.99, 0.04, 0.02, 3.2},
        {-0.985, 2.66, 1.24, 3.4},
        {-0.96, 2.74, 1.30, 3.4},
        {-0.85, 2.74, 1.30, 3.4},
        {-0.822, 2.68, 1.26, 3.4},
        {-0.82, 0.04, 0.02, 3.2}
    };
    addSuperLathe(s, "plinth_lower", 40, 12, 0x101824, 0.26, 0.08,
                  {0, 0, 0}, {0, 0, 0}, {0, 0, 0}, {0, 1, 0}, 0.0, plinthLow);

    const Prof plinthTrimLow[] = {
        {-0.858, 2.745, 1.305, 3.4},
        {-0.850, 2.762, 1.318, 3.4},
        {-0.826, 2.762, 1.318, 3.4},
        {-0.818, 2.715, 1.282, 3.4}
    };
    addSuperLathe(s, "plinth_trim_low", 40, 4, 0xC8A153, 0.22, 0.90,
                  {0, 0, 0}, {0, 0, 0}, {0, 0, 0}, {0, 1, 0}, 0.0, plinthTrimLow);

    const Prof plinthUp[] = {
        {-0.825, 0.04, 0.03, 3.0},
        {-0.82, 0.84, 0.64, 3.2},
        {-0.79, 0.88, 0.68, 3.2},
        {-0.70, 0.88, 0.68, 3.2},
        {-0.682, 0.84, 0.64, 3.2},
        {-0.68, 0.04, 0.03, 3.0}
    };
    addSuperLathe(s, "plinth_upper", 32, 10, 0x141F30, 0.22, 0.08,
                  {0, 0, 0.14}, {0, 0, 0.14}, {0, 0, 0}, {0, 1, 0}, 0.0, plinthUp);

    const Prof plinthTrimHigh[] = {
        {-0.712, 0.882, 0.682, 3.2},
        {-0.702, 0.896, 0.694, 3.2},
        {-0.686, 0.896, 0.694, 3.2},
        {-0.679, 0.855, 0.655, 3.2}
    };
    addSuperLathe(s, "plinth_trim_high", 32, 4, 0xD4AF5F, 0.20, 0.92,
                  {0, 0, 0.14}, {0, 0, 0.14}, {0, 0, 0}, {0, 1, 0}, 0.0, plinthTrimHigh);

    // =========================================================================
    // 2. ROYAL BRAND EMBLEM (Al Zorike circular navy-gold crest + mabkhara)
    //    Positioned cleanly above the flacon crown as a regal boutique crest.
    // =========================================================================
    const V embC = {0.0, 1.72, -0.96};
    s.patch("emblem_backing", 36, 10, 0x0E2448, 0.18, 0.14, embC, {0, 0, 0}, {0, 1, 0}, 0.0,
            [=](double u, double v) -> V {
                double th = u * tau;
                double r, z;
                if (v < 0.38) { r = lerp(0.008, 0.46, v / 0.38); z = 0.038; }
                else if (v < 0.62) { r = 0.465 + 0.012 * sin(((v - 0.38) / 0.24) * 3.14159265); z = lerp(0.038, -0.038, (v - 0.38) / 0.24); }
                else { r = lerp(0.46, 0.008, (v - 0.62) / 0.38); z = -0.038; }
                return {embC.x + r * sin(-th), embC.y + r * cos(-th), embC.z + z};
            });

    // Outer burnished gold torus bezel
    s.patch("emblem_rim_outer", 40, 10, 0xD9B35C, 0.20, 0.94, embC, {0, 0, 0}, {0, 1, 0}, 0.0,
            [=](double u, double v) -> V {
                double th = u * tau;
                double ph = v * tau;
                double R = 0.482, rr = 0.040;
                return {embC.x + (R + rr * cos(ph)) * sin(th),
                        embC.y + (R + rr * cos(ph)) * cos(th),
                        embC.z + rr * sin(ph)};
            });

    // Inner champagne-gold pinstripe ring
    s.patch("emblem_rim_inner", 36, 8, 0xECD088, 0.18, 0.95, embC, {0, 0, 0}, {0, 1, 0}, 0.0,
            [=](double u, double v) -> V {
                double th = u * tau;
                double ph = v * tau;
                double R = 0.386, rr = 0.013;
                return {embC.x + (R + rr * cos(ph)) * sin(th),
                        embC.y + (R + rr * cos(ph)) * cos(th),
                        embC.z + 0.040 + rr * sin(ph)};
            });

    // Twin sculpted gold laurel wreath branches flanking the royal seal
    addTube(s, "emblem_laurel_left", 6, 26, 0xDCB864, 0.22, 0.92,
            embC, {0, 0, 0}, {0, 1, 0}, 0.0,
            [=](double v) -> V {
                double a = lerp(0.08, 2.52, v);
                double R = 0.432;
                return {embC.x - sin(a) * R, embC.y - cos(a) * R, embC.z + 0.048};
            }, 0.020, 0.009, true, 12);

    addTube(s, "emblem_laurel_right", 6, 26, 0xDCB864, 0.22, 0.92,
            embC, {0, 0, 0}, {0, 1, 0}, 0.0,
            [=](double v) -> V {
                double a = lerp(0.08, 2.52, v);
                double R = 0.432;
                return {embC.x + sin(a) * R, embC.y - cos(a) * R, embC.z + 0.048};
            }, 0.020, 0.009, true, 12);

    // Traditional Yemeni Mabkhara (incense burner) sculpted in 3D gold relief inside the crest
    const Prof mabkhara[] = {
        {-0.22, 0.008, 0.008, 2.0},
        {-0.21, 0.125, 0.042, 2.4},
        {-0.16, 0.108, 0.036, 2.4},
        {-0.09, 0.056, 0.028, 2.2},
        {-0.03, 0.072, 0.032, 2.2},
        { 0.02, 0.148, 0.048, 2.6},
        { 0.095, 0.172, 0.054, 2.8},
        { 0.12, 0.138, 0.045, 2.6},
        { 0.128, 0.008, 0.008, 2.0}
    };
    addSuperLathe(s, "emblem_mabkhara_cup", 24, 16, 0xE2BF6B, 0.19, 0.94,
                  {embC.x, embC.y - 0.02, embC.z + 0.052}, embC, {0, 0, 0}, {0, 1, 0}, 0.0, mabkhara, 0.05, 8);

    // Smooth non-crossing twin rising golden incense wisps emerging directly from chalice
    addTube(s, "emblem_mabkhara_smoke1", 6, 16, 0xF1DAA0, 0.22, 0.90,
            embC, {0, 0, 0}, {0, 1, 0}, 0.0,
            [=](double v) -> V {
                return {embC.x - 0.040 - 0.022 * sin(v * 3.14159265) + 0.014 * sin(v * 6.2831853),
                        embC.y + 0.10 + 0.19 * v,
                        embC.z + 0.056};
            }, 0.014, 0.006);
    addTube(s, "emblem_mabkhara_smoke2", 6, 16, 0xF1DAA0, 0.22, 0.90,
            embC, {0, 0, 0}, {0, 1, 0}, 0.0,
            [=](double v) -> V {
                return {embC.x + 0.040 + 0.022 * sin(v * 3.14159265) - 0.014 * sin(v * 6.2831853),
                        embC.y + 0.10 + 0.18 * v,
                        embC.z + 0.054};
            }, 0.013, 0.006);

    // =========================================================================
    // 3. CENTER HERO LUXURY NICHE FLACON (Opaque interior + cap + label + pump)
    // =========================================================================
    const V flC = {0.0, 0.0, 0.14};

    // Luminous glowing perfume elixir core inside the crystal bottle (matKind=2 liquid!)
    const Prof liquidProf[] = {
        {-0.455, 0.008, 0.006, 3.2},
        {-0.450, 0.445, 0.258, 3.6},
        {-0.380, 0.478, 0.278, 3.8},
        { 0.160, 0.476, 0.276, 3.8},
        { 0.245, 0.435, 0.252, 3.4},
        { 0.255, 0.010, 0.008, 2.2}
    };
    addSuperLathe(s, "liquid_flacon", 32, 12, 0xC88A2E, 0.08, 0.05,
                  flC, flC, {0, 0, 0}, {0, 1, 0}, 0.0, liquidProf);

    addFrontPlaque(s, "label_flacon_frame", 28, 8, 0xD4AF5F, 0.20, 0.92,
                   {flC.x, -0.05, flC.z}, 0.62, 0.56, 0.340, 0.10, 0.016,
                   flC, {0, 0, 0}, {0, 1, 0}, 0.0);
    addFrontPlaque(s, "label_flacon_face", 28, 8, 0x101E36, 0.48, 0.12,
                   {flC.x, -0.05, flC.z}, 0.55, 0.49, 0.354, 0.10, 0.012,
                   flC, {0, 0, 0}, {0, 1, 0}, 0.0);

    const Prof collarProf[] = {
        {0.445, 0.012, 0.012, 2.0},
        {0.455, 0.215, 0.215, 2.0},
        {0.495, 0.222, 0.222, 2.0},
        {0.535, 0.198, 0.198, 2.0},
        {0.612, 0.198, 0.198, 2.0},
        {0.618, 0.012, 0.012, 2.0}
    };
    addSuperLathe(s, "brass_flacon_collar", 32, 10, 0xD8B460, 0.20, 0.94,
                  flC, {flC.x, 0.52, flC.z}, {0, 0.10, 0}, {0, 1, 0}, 0.0, collarProf, 0.024, 24);

    const Prof stemProf[] = {
        {0.56, 0.010, 0.010, 2.0},
        {0.57, 0.072, 0.072, 2.0},
        {0.78, 0.072, 0.072, 2.0},
        {0.79, 0.010, 0.010, 2.0}
    };
    addSuperLathe(s, "pump_flacon_stem", 18, 6, 0xDCE1E6, 0.18, 0.96,
                  flC, {flC.x, 0.68, flC.z}, {0, 0.20, 0}, {0, 1, 0}, 0.0, stemProf);

    const Prof nozzleProf[] = {
        {0.76, 0.010, 0.010, 2.0},
        {0.77, 0.125, 0.125, 2.0},
        {0.91, 0.125, 0.125, 2.0},
        {0.935, 0.108, 0.108, 2.0},
        {0.94, 0.010, 0.010, 2.0}
    };
    addSuperLathe(s, "pump_flacon_nozzle", 24, 8, 0xE6C97A, 0.22, 0.92,
                  flC, {flC.x, 0.85, flC.z}, {0, 0.26, 0}, {0, 1, 0}, 0.0, nozzleProf);

    const Prof capRingProf[] = {
        {0.575, 0.015, 0.015, 2.0},
        {0.585, 0.258, 0.258, 2.6},
        {0.645, 0.262, 0.262, 2.6},
        {0.655, 0.015, 0.015, 2.0}
    };
    addSuperLathe(s, "cap_flacon_ring", 32, 6, 0xDFBA66, 0.18, 0.95,
                  flC, {flC.x, 0.90, flC.z}, {0, 0.66, 0}, {0.28, 0.92, 0.18}, 0.35, capRingProf, 0.02, 24);

    const Prof capBodyProf[] = {
        {0.64, 0.015, 0.015, 2.6},
        {0.65, 0.254, 0.254, 2.8},
        {0.96, 0.278, 0.278, 3.0},
        {1.17, 0.268, 0.268, 3.0},
        {1.225, 0.225, 0.225, 2.8},
        {1.23, 0.015, 0.015, 2.4}
    };
    addSuperLathe(s, "cap_flacon_body", 32, 12, 0xC69D48, 0.20, 0.92,
                  flC, {flC.x, 0.90, flC.z}, {0, 0.66, 0}, {0.28, 0.92, 0.18}, 0.35, capBodyProf);

    const Prof capCrownProf[] = {
        {1.222, 0.012, 0.012, 2.0},
        {1.226, 0.178, 0.178, 2.0},
        {1.248, 0.162, 0.162, 2.0},
        {1.252, 0.012, 0.012, 2.0}
    };
    addSuperLathe(s, "cap_flacon_crown", 28, 6, 0xF0D58D, 0.14, 0.96,
                  flC, {flC.x, 0.90, flC.z}, {0, 0.66, 0}, {0.28, 0.92, 0.18}, 0.35, capCrownProf);

    // =========================================================================
    // 4. RIGHT COMPANION — ORNATE OUD & INCENSE JAR (بخور عرائسي / أنفاس العود)
    // =========================================================================
    const V jarC = {1.68, 0.0, -0.08};

    const Prof jarFootProf[] = {
        {-0.822, 0.015, 0.015, 2.0},
        {-0.818, 0.425, 0.425, 2.0},
        {-0.775, 0.415, 0.415, 2.0},
        {-0.715, 0.320, 0.320, 2.0},
        {-0.648, 0.365, 0.365, 2.0},
        {-0.642, 0.015, 0.015, 2.0}
    };
    addSuperLathe(s, "gold_jar_foot", 32, 10, 0xC69A44, 0.22, 0.92,
                  jarC, jarC, {0, 0, 0}, {0, 1, 0}, 0.0, jarFootProf, 0.025, 16);

    const Prof oudBedProf[] = {
        {-0.58, 0.015, 0.015, 2.0},
        {-0.56, 0.36, 0.36, 2.0},
        {-0.30, 0.42, 0.42, 2.0},
        {-0.10, 0.37, 0.37, 2.0},
        {-0.02, 0.22, 0.22, 2.0},
        { 0.02, 0.02, 0.02, 2.0}
    };
    addSuperLathe(s, "oud_jar_bed", 24, 10, 0x3A2112, 0.78, 0.03,
                  jarC, jarC, {0, 0, 0}, {0, 1, 0}, 0.0, oudBedProf, 0.06, 7);

    addOudChip(s, "oud_jar_chip1", 0x4C2B17, {jarC.x - 0.12, 0.02, jarC.z + 0.06}, 0.15, 0.055, 0.088, 0.4, 0.38);
    addOudChip(s, "oud_jar_chip2", 0x2F190D, {jarC.x + 0.11, 0.04, jarC.z - 0.04}, 0.16, 0.062, 0.095, -0.7, -0.32);
    addOudChip(s, "oud_jar_chip3", 0x5A341C, {jarC.x + 0.01, 0.06, jarC.z + 0.09}, 0.13, 0.052, 0.082, 1.3, 0.45);

    addFrontPlaque(s, "label_jar_band", 24, 6, 0xD4AF5F, 0.24, 0.88,
                   {jarC.x, -0.34, jarC.z}, 0.48, 0.28, 0.468, 0.22, 0.016,
                   jarC, {0, 0, 0}, {0, 1, 0}, 0.0);

    const Prof jarRimProf[] = {
        {-0.018, 0.335, 0.335, 2.0},
        {-0.004, 0.365, 0.365, 2.0},
        { 0.042, 0.394, 0.394, 2.0},
        { 0.088, 0.380, 0.380, 2.0},
        { 0.094, 0.342, 0.342, 2.0},
        { 0.045, 0.322, 0.322, 2.0},
        {-0.040, 0.320, 0.320, 2.0}
    };
    addSuperLathe(s, "gold_jar_rim", 32, 10, 0xD4AE58, 0.20, 0.93,
                  jarC, jarC, {0, 0, 0}, {0, 1, 0}, 0.0, jarRimProf);

    const Prof jarDomeProf[] = {
        {0.075, 0.018, 0.018, 2.0},
        {0.085, 0.382, 0.382, 2.0},
        {0.155, 0.405, 0.405, 2.0},
        {0.275, 0.340, 0.340, 2.0},
        {0.395, 0.195, 0.195, 2.0},
        {0.485, 0.075, 0.075, 2.0},
        {0.505, 0.012, 0.012, 2.0}
    };
    addSuperLathe(s, "gold_jar_dome", 36, 14, 0xDCBA65, 0.18, 0.94,
                  jarC, {jarC.x, 0.25, jarC.z}, {0, 0.48, 0}, {0, 1, 0}, 0.52, jarDomeProf, 0.042, 16);

    const Prof jarFinialProf[] = {
        {0.488, 0.010, 0.010, 2.0},
        {0.515, 0.072, 0.072, 2.0},
        {0.555, 0.036, 0.036, 2.0},
        {0.625, 0.082, 0.082, 2.0},
        {0.688, 0.028, 0.028, 2.0},
        {0.735, 0.008, 0.008, 2.0}
    };
    addSuperLathe(s, "gold_jar_finial", 20, 12, 0xF0D488, 0.15, 0.96,
                  jarC, {jarC.x, 0.25, jarC.z}, {0, 0.48, 0}, {0, 1, 0}, 0.52, jarFinialProf);

    const V discC = {1.58, 0.0, 0.68};
    const Prof coasterProf[] = {
        {-0.822, 0.012, 0.012, 2.0},
        {-0.818, 0.305, 0.305, 2.0},
        {-0.788, 0.318, 0.318, 2.0},
        {-0.778, 0.295, 0.295, 2.0},
        {-0.776, 0.012, 0.012, 2.0}
    };
    addSuperLathe(s, "gold_disc_coaster", 28, 6, 0xCFA752, 0.22, 0.92,
                  discC, discC, {0, 0, 0}, {0, 1, 0}, 0.0, coasterProf);

    const Prof discProf[] = {
        {-0.780, 0.012, 0.012, 2.0},
        {-0.776, 0.250, 0.250, 2.0},
        {-0.692, 0.250, 0.250, 2.0},
        {-0.678, 0.228, 0.228, 2.0},
        {-0.675, 0.012, 0.012, 2.0}
    };
    addSuperLathe(s, "disc_oud_malaki", 28, 8, 0x2E1A11, 0.72, 0.05,
                  discC, {discC.x, -0.72, discC.z}, {0, 0.14, 0}, {0, 1, 0}, 0.0, discProf, 0.025, 12);

    // =========================================================================
    // 5. LEFT COMPANION — BRUSHED ALUMINUM RAW PERFUME CANISTER (1000 جرام)
    //    Faithfully modeled after the real metallic bottle visible on Facebook!
    // =========================================================================
    const V canC = {-1.72, 0.0, -0.10};
    const Prof canBodyProf[] = {
        {-0.822, 0.015, 0.015, 2.0},
        {-0.818, 0.375, 0.375, 2.0},
        {-0.785, 0.405, 0.405, 2.0},
        {-0.745, 0.398, 0.398, 2.0},
        { 0.020, 0.398, 0.398, 2.0},
        { 0.095, 0.388, 0.388, 2.0},
        { 0.160, 0.362, 0.362, 2.0},
        { 0.220, 0.312, 0.312, 2.0},
        { 0.275, 0.242, 0.242, 2.0},
        { 0.318, 0.190, 0.190, 2.0},
        { 0.352, 0.168, 0.168, 2.0},
        { 0.405, 0.162, 0.162, 2.0},
        { 0.412, 0.012, 0.012, 2.0}
    };
    addSuperLathe(s, "canister_body", 36, 24, 0xCFD5DC, 0.24, 0.94,
                  canC, canC, {0, 0, 0}, {0, 1, 0}, 0.0, canBodyProf);

    const Prof canLabelProf[] = {
        {-0.63, 0.402, 0.402, 2.0},
        {-0.625, 0.406, 0.406, 2.0},
        {-0.015, 0.406, 0.406, 2.0},
        {-0.010, 0.402, 0.402, 2.0}
    };
    addSuperLathe(s, "label_canister_wrap", 36, 4, 0x9B6B76, 0.46, 0.16,
                  canC, canC, {0, 0, 0}, {0, 1, 0}, 0.0, canLabelProf);

    const Prof canTrimBot[] = {
        {-0.642, 0.402, 0.402, 2.0},
        {-0.630, 0.411, 0.411, 2.0},
        {-0.618, 0.405, 0.405, 2.0}
    };
    addSuperLathe(s, "canister_trim_bot", 36, 3, 0xD4AF5F, 0.20, 0.93,
                  canC, canC, {0, 0, 0}, {0, 1, 0}, 0.0, canTrimBot);

    const Prof canTrimTop[] = {
        {-0.022, 0.405, 0.405, 2.0},
        {-0.010, 0.411, 0.411, 2.0},
        { 0.002, 0.402, 0.402, 2.0}
    };
    addSuperLathe(s, "canister_trim_top", 36, 3, 0xD4AF5F, 0.20, 0.93,
                  canC, canC, {0, 0, 0}, {0, 1, 0}, 0.0, canTrimTop);

    const Prof canSealProf[] = {
        {0.328, 0.172, 0.172, 2.0},
        {0.340, 0.194, 0.194, 2.0},
        {0.378, 0.192, 0.192, 2.0},
        {0.386, 0.165, 0.165, 2.0}
    };
    addSuperLathe(s, "canister_neck_seal", 28, 4, 0xDDE2E8, 0.20, 0.95,
                  canC, canC, {0, 0, 0}, {0, 1, 0}, 0.0, canSealProf);

    const Prof canCapProf[] = {
        {0.372, 0.012, 0.012, 2.0},
        {0.380, 0.198, 0.198, 2.0},
        {0.585, 0.192, 0.192, 2.0},
        {0.618, 0.168, 0.168, 2.0},
        {0.624, 0.012, 0.012, 2.0}
    };
    addSuperLathe(s, "canister_cap", 36, 8, 0xEFEAE0, 0.34, 0.12,
                  canC, {canC.x, 0.50, canC.z}, {0, 0.38, 0}, {0, 1, 0}, 1.85, canCapProf, 0.032, 24);

    const V atC = {-1.14, 0.0, 0.72};

    const Prof atCrimpProf[] = {
        {-0.225, 0.010, 0.010, 2.0},
        {-0.218, 0.118, 0.118, 2.0},
        {-0.165, 0.124, 0.124, 2.0},
        {-0.092, 0.115, 0.115, 2.0},
        {-0.085, 0.010, 0.010, 2.0}
    };
    addSuperLathe(s, "atom_crimp_collar", 28, 6, 0xD7DCE2, 0.18, 0.96,
                  atC, {atC.x, -0.15, atC.z}, {0, 0.08, 0}, {0, 1, 0}, 0.0, atCrimpProf, 0.02, 18);

    const Prof atNozzleProf[] = {
        {-0.092, 0.008, 0.008, 2.0},
        {-0.085, 0.072, 0.072, 2.0},
        { 0.038, 0.072, 0.072, 2.0},
        { 0.048, 0.062, 0.062, 2.0},
        { 0.052, 0.008, 0.008, 2.0}
    };
    addSuperLathe(s, "atom_nozzle", 20, 6, 0xE5E9EE, 0.24, 0.90,
                  atC, {atC.x, -0.02, atC.z}, {0, 0.14, 0}, {0, 1, 0}, 0.0, atNozzleProf);

    const Prof atCapProf[] = {
        {-0.165, 0.010, 0.010, 2.0},
        {-0.158, 0.132, 0.132, 2.0},
        { 0.155, 0.132, 0.132, 2.0},
        { 0.178, 0.118, 0.118, 2.0},
        { 0.182, 0.010, 0.010, 2.0}
    };
    addSuperLathe(s, "atom_cap", 24, 6, 0xC9D0D8, 0.22, 0.92,
                  atC, {atC.x, 0.02, atC.z}, {0, 0.44, 0}, {0, 1, 0}, 0.0, atCapProf);

    addTube(s, "dip_tube_flacon", 6, 10, 0xEAEFF4, 0.22, 0.02,
            flC, {0, 0, 0}, {0, 1, 0}, 0.0,
            [=](double v) -> V {
                return {flC.x + 0.12 * v * v, lerp(0.45, -0.45, v), flC.z + 0.04 * v * v};
            }, 0.017, 0.015);

    addTube(s, "dip_tube_atom", 6, 8, 0xEAEFF4, 0.22, 0.02,
            atC, {0, 0, 0}, {0, 1, 0}, 0.0,
            [=](double v) -> V {
                return {atC.x + 0.05 * v * v, lerp(-0.20, -0.74, v), atC.z + 0.02 * v * v};
            }, 0.013, 0.012);

    const Prof glassFootProf[] = {
        {-0.682, 0.018, 0.012, 3.4},
        {-0.678, 0.515, 0.312, 3.8},
        {-0.640, 0.548, 0.336, 3.9},
        {-0.455, 0.546, 0.334, 3.9},
        {-0.450, 0.018, 0.012, 3.4}
    };
    addSuperLathe(s, "glass_flacon_foot", 36, 8, 0xE6ECF2, 0.06, 0.04,
                  flC, flC, {0, 0, 0}, {0, 1, 0}, 0.0, glassFootProf);

    const Prof glassBodyProf[] = {
        {-0.455, 0.018, 0.012, 3.8},
        {-0.450, 0.546, 0.334, 3.9},
        { 0.175, 0.548, 0.336, 3.9},
        { 0.320, 0.505, 0.308, 3.5},
        { 0.405, 0.335, 0.242, 2.7},
        { 0.448, 0.195, 0.195, 2.0},
        { 0.515, 0.190, 0.190, 2.0},
        { 0.520, 0.016, 0.016, 2.0}
    };
    addSuperLathe(s, "glass_flacon_body", 36, 16, 0xF4F0E8, 0.05, 0.04,
                  flC, flC, {0, 0, 0}, {0, 1, 0}, 0.0, glassBodyProf);

    const Prof glassJarProf[] = {
        {-0.648, 0.018, 0.018, 2.0},
        {-0.642, 0.365, 0.365, 2.0},
        {-0.520, 0.478, 0.478, 2.0},
        {-0.330, 0.502, 0.502, 2.0},
        {-0.145, 0.456, 0.456, 2.0},
        {-0.010, 0.352, 0.352, 2.0},
        { 0.002, 0.018, 0.018, 2.0}
    };
    addSuperLathe(s, "glass_jar_body", 32, 12, 0xC89958, 0.08, 0.04,
                  jarC, jarC, {0, 0, 0}, {0, 1, 0}, 0.0, glassJarProf);

    const Prof glassAtomProf[] = {
        {-0.822, 0.012, 0.012, 2.0},
        {-0.818, 0.242, 0.242, 3.0},
        {-0.765, 0.256, 0.256, 3.2},
        {-0.375, 0.254, 0.254, 3.2},
        {-0.275, 0.212, 0.212, 2.6},
        {-0.215, 0.115, 0.115, 2.0},
        {-0.210, 0.010, 0.010, 2.0}
    };
    addSuperLathe(s, "glass_atom_body", 28, 14, 0xC8D8EA, 0.05, 0.04,
                  atC, atC, {0, 0, 0}, {0, 1, 0}, 0.0, glassAtomProf);
}
