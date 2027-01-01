// Live WebGL 2 studio runtime for Al Zorike Perfumes (SAQL).
// Matches engine/render.cpp materials, softbox lighting, translucent glass & liquid slosh.
window.saql = function(canvas, scene = window.SAQL_SCENE) {
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: true, premultipliedAlpha: true });
  if (!gl || !scene?.parts?.length) throw Error("SAQL needs WebGL 2 and a built scene");

  const program = gl.createProgram();
  function shader(type, body) {
    const s = gl.createShader(type);
    gl.shaderSource(s, "#version 300 es\nprecision highp float;\nprecision highp int;\n" + body);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
    gl.attachShader(program, s);
    gl.deleteShader(s);
  }

  shader(gl.VERTEX_SHADER, [
    "layout(location=0) in vec3 position;",
    "layout(location=1) in vec3 normal;",
    "uniform vec3 pivot, travel, axis, target;",
    "uniform float angle, t, yaw, pitch, distanceZ, aspect, fov, sloshX, sloshZ;",
    "uniform int matKind;",
    "out vec3 N; out vec3 V; out vec3 O; out vec3 P;",
    "vec3 rot(vec3 v, vec3 a, float r){return v*cos(r)+cross(a,v)*sin(r)+a*dot(a,v)*(1.-cos(r));}",
    "vec3 orbit(vec3 v){return rot(rot(v-target, vec3(0,1,0), yaw), vec3(1,0,0), pitch);}",
    "vec3 orbitN(vec3 v){return rot(rot(v, vec3(0,1,0), yaw), vec3(1,0,0), pitch);}",
    "void main(){",
    "  vec3 lp = position;",
    "  vec3 ln = normal;",
    // Physical liquid meniscus slosh inside perfume bottle
    "  if(matKind==2 && lp.y > 0.02){",
    "    float topW = clamp((lp.y - 0.02) / 0.24, 0., 1.);",
    "    float tilt = (lp.x * sloshX + lp.z * sloshZ) * 0.26 * topW;",
    "    lp.y += clamp(tilt, -0.075, 0.075);",
    "    ln = normalize(ln + vec3(-sloshX * 0.35 * topW, 0., -sloshZ * 0.35 * topW));",
    "  }",
    "  vec3 localMoved = rot(lp - pivot, axis, angle * t) + pivot + travel * t;",
    "  vec3 p = orbit(localMoved);",
    "  N = orbitN(rot(ln, axis, angle * t));",
    "  O = position;",
    "  P = p;",
    "  V = vec3(0., 0., distanceZ) - p;",
    "  float scale = fov * 2.0;",
    "  gl_Position = vec4(scale * p.x / aspect, scale * p.y, 1.002 * V.z - 0.2002, V.z);",
    "}"
  ].join("\n"));

  shader(gl.FRAGMENT_SHADER, [
    "in vec3 N; in vec3 V; in vec3 O; in vec3 P;",
    "out vec4 frag;",
    "uniform vec3 base, lightShift;",
    "uniform float rough, metal;",
    "uniform int matKind, isCanLabel;",
    "float sat(float x){return clamp(x, 0., 1.);}",
    "float hash2(vec2 p){return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);}",
    "float noise2(vec2 p){",
    "  vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.-2.*f);",
    "  return mix(mix(hash2(i), hash2(i+vec2(1,0)), u.x), mix(hash2(i+vec2(0,1)), hash2(i+vec2(1,1)), u.x), u.y);",
    "}",
    "float fbm(vec2 p){",
    "  float v=0., a=0.5; for(int i=0;i<3;i++){v+=a*noise2(p); p*=vec2(2.07,2.13); a*=0.5;} return v;",
    "}",
    "vec3 filmic(vec3 x){",
    "  x=max(x,vec3(0.));",
    "  return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14),0.,1.);",
    "}",
    "vec3 studioEnv(vec3 r, float rgh){",
    "  float sharp = 1. - rgh;",
    "  vec3 sL = normalize(vec3(-0.82, 0.28, 0.48) + lightShift * 0.35);",
    "  vec3 sR = normalize(vec3( 0.84, 0.22, 0.42) - lightShift * 0.22);",
    "  vec3 sT = normalize(vec3( 0.02, 0.96, 0.28) + lightShift * 0.18);",
    "  float bandL = pow(sat(dot(r, sL)), mix(4., 64., sharp*sharp));",
    "  float bandR = pow(sat(dot(r, sR)), mix(3., 44., sharp*sharp));",
    "  float vBoxL = pow(sat(1. - abs(r.x + 0.56 - lightShift.x*0.18)*mix(1.4,5.0,sharp)), 2.6) * sat(1. - abs(r.y-0.14)*1.15) * (r.z>-0.25?1.:0.25);",
    "  float vBoxR = pow(sat(1. - abs(r.x - 0.62 + lightShift.x*0.14)*mix(1.5,5.5,sharp)), 3.0) * sat(1. - abs(r.y-0.08)*1.25) * (r.z>-0.25?1.:0.30);",
    "  float topGlow = pow(sat(dot(r, sT)), mix(2., 18., sharp));",
    "  float horizon = exp(-abs(r.y + 0.06)*mix(2.2, 6.2, sharp));",
    "  vec3 bg = vec3(0.065,0.072,0.11) + vec3(0.05,0.055,0.075)*sat(r.y);",
    "  if(r.y < 0.) bg += vec3(0.085,0.062,0.032) * sat(-r.y) * 0.45;",
    "  return bg + vec3(1.05,0.96,0.80)*(vBoxL*1.95+bandL*1.15)",
    "            + vec3(0.82,0.90,1.08)*(vBoxR*1.15+bandR*0.65)",
    "            + vec3(1.02,0.94,0.82)*(topGlow*1.35)",
    "            + vec3(0.34,0.29,0.20)*(horizon*0.48);",
    "}",
    "void main(){",
    "  vec3 n = normalize(gl_FrontFacing ? N : -N);",
    "  vec3 v = normalize(V);",
    "  vec3 r = reflect(-v, n);",
    "  float nv = sat(dot(n, v));",
    "  vec3 albedo = pow(base, vec3(2.2));",
    "  float rgh = rough; float mtl = metal;",
    "  vec3 keyDir = normalize(vec3(-0.62, 0.92, 0.72) + lightShift * 0.35);",
    "  vec3 rimDir = normalize(vec3(0.78, 0.42, -0.46) - lightShift * 0.2);",
    "  vec3 fillDir = normalize(vec3(0.72, 0.25, 0.65));",
    // Glass (matKind == 1) & dip tube (matKind == 9)
    "  if(matKind == 1 || matKind == 9){",
    "    bool tube = (matKind == 9);",
    "    float fres = 0.055 + 0.945 * pow(1. - nv, tube ? 2.4 : 3.2);",
    "    vec3 env = studioEnv(r, tube ? 0.26 : rgh);",
    "    float ks = pow(sat(dot(r, keyDir)), tube ? 28. : 165.) * 3.8;",
    "    float rs = pow(sat(dot(r, rimDir)), tube ? 18. : 64.) * 1.85;",
    "    float tr = pow(1. - nv, tube ? 1.8 : 2.1);",
    "    vec3 tint = albedo * 0.85 + vec3(0.15);",
    "    float alpha, lum = dot(env, vec3(0.30, 0.55, 0.15));",
    "    vec3 col;",
    "    if(tube){",
    "      alpha = clamp(0.18 + 0.38 * fres, 0.16, 0.55);",
    "      col = tint*0.65 + env*0.55 + vec3(1.0,0.96,0.88)*ks*0.25;",
    "    } else {",
    "      alpha = clamp(0.11 + 0.58 * fres + 0.18 * sat(lum - 0.18) + 0.26 * sat(ks*0.35+rs*0.25), 0.11, 0.90);",
    "      col = tint*(0.28+0.72*tr)*0.62 + env*(0.48+0.92*fres) + vec3(1.05,0.98,0.86)*ks*0.58 + vec3(0.82,0.90,1.05)*rs*0.42;",
    "    }",
    "    vec3 fc = pow(filmic(col), vec3(1./2.2));",
    "    frag = vec4(fc * alpha, alpha);",
    "    return;",
    "  }",
    // Procedural object-space materials
    "  if(matKind == 5){", // marble
    "    float warp = fbm(vec2(O.x*2.1+O.z*1.4, O.z*2.1-O.y*0.6));",
    "    float v1 = pow(sat(1.-abs(sin(O.x*1.6+O.z*2.3+warp*3.8))), 14.);",
    "    float v2 = pow(sat(1.-abs(sin(O.x*3.2-O.z*1.5+warp*5.2))), 22.);",
    "    float sh = fbm(O.xz * 6.0);",
    "    albedo = albedo*(0.86+0.24*sh) + vec3(0.52,0.42,0.24)*(v1*0.30+v2*0.14);",
    "    rgh = clamp(rgh + (0.08 - 0.10*sh) - 0.06*v1, 0.12, 0.68);",
    "  } else if(matKind == 4){", // brushed aluminum
    "    float br = sin(O.y*220. + fbm(vec2(O.x*24., O.y*4.))*3.)*0.5+0.5;",
    "    float st = noise2(vec2(O.x*18.+O.z*18., O.y*3.));",
    "    albedo *= (0.91 + 0.12*br + 0.05*st);",
    "    rgh = clamp(rgh + (br - 0.5)*0.09, 0.14, 0.55);",
    "  } else if(matKind == 3){", // brushed gold
    "    float br = fbm(vec2(O.x*26.+O.z*26., O.y*42.));",
    "    float fn = sin((O.x+O.z)*140. + br*4.)*0.5+0.5;",
    "    albedo *= (0.93 + 0.11*br + 0.04*fn);",
    "    rgh = clamp(rgh + (br - 0.5)*0.08, 0.10, 0.48);",
    "  } else if(matKind == 6){", // oud chips
    "    float gr = fbm(vec2(O.x*32.+O.y*14., O.z*32.-O.y*18.));",
    "    float pr = noise2(O.xz * 75.);",
    "    albedo *= (0.62 + 0.68*gr + 0.16*pr);",
    "    rgh = clamp(rgh + (0.5 - gr)*0.25, 0.38, 0.92);",
    "  } else if(matKind == 7){", // embossed foil label
    "    float pp = fbm(O.xy * 55.);",
    "    float gls = sin(O.x*80.)*sin(O.y*120.)*0.5+0.5;",
    "    albedo *= (0.92 + 0.10*pp + 0.04*gls);",
    "    if(isCanLabel > 0){",
    "      float ey = abs(O.y + 0.32);",
    "      if(ey < 0.016 || abs(ey - 0.036) < 0.008){ albedo=vec3(0.76,0.58,0.24); mtl=0.88; rgh=0.22; }",
    "    }",
    "  } else if(matKind == 8){", // enamel crest
    "    float rad = length(vec2(O.x, O.y - 1.72));",
    "    albedo *= (0.85 + 0.28*(1.-sat(rad*1.6)) + noise2(O.xy*60.)*0.06);",
    "    rgh = 0.16;",
    "  }",
    "  float k = dot(n, keyDir);",
    "  float diffKey = sat(k*0.82 + 0.18);",
    "  float diffFill = sat(dot(n, fillDir)) * 0.30;",
    "  float soft = 0.28 + 0.12*n.y + 0.10*n.z + 0.06*n.x;",
    "  float diff = soft + 0.96*diffKey + diffFill;",
    "  vec3 env = studioEnv(r, rgh);",
    "  float specPow = 6. + 140.*pow(1. - rgh, 2.2);",
    "  float ks = pow(sat(dot(r, keyDir)), specPow) * (1. - 0.72*rgh);",
    "  float rs = pow(sat(dot(r, rimDir)), 4. + 52.*pow(1. - rgh, 2.)) * (1. - 0.65*rgh);",
    "  vec3 f0 = mix(vec3(0.04), albedo, mtl);",
    "  vec3 F = f0 + (1. - f0) * pow(1. - nv, 5.);",
    "  vec3 col;",
    "  if(matKind == 2){", // luminous perfume liquid
    "    float hg = sat((O.y + 0.42)/0.72);",
    "    float core = 0.58 + 0.45*hg + 0.35*(1.-hg)*pow(1.-nv,1.55);",
    "    col = albedo*(core*(0.62+0.65*diffKey+0.25*diffFill)) + vec3(1.05,0.96,0.80)*(ks*1.2+rs*0.52) + env*F.x*0.55;",
    "  } else {",
    "    col = albedo*(1.-mtl)*diff*vec3(1.03,1.0,0.97) + F*(env*0.68 + ks*vec3(2.4,2.2,2.0) + rs*vec3(1.05,1.0,1.06));",
    "  }",
    "  float er = pow(1. - nv, 3.6) * sat(n.y*0.5+0.55) * (0.22 + 0.38*mtl);",
    "  col += vec3(0.85,0.72,0.46) * (er * 0.28);",
    "  col *= (0.86 + 0.14*sat((P.y + 0.95)*2.5));",
    "  frag = vec4(pow(filmic(col), vec3(1./2.2)), 1.);",
    "}"
  ].join("\n"));

  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));

  const u = {};
  for (const k of "pivot travel axis angle t yaw pitch distanceZ aspect fov target base rough metal matKind isCanLabel lightShift sloshX sloshZ".split(" ")) {
    u[k] = gl.getUniformLocation(program, k);
  }

  function classify(id) {
    if (id.startsWith("glass_")) return 1;
    if (id.startsWith("dip_tube_")) return 9;
    if (id.startsWith("liquid_")) return 2;
    if (id.startsWith("plinth_lower") || id.startsWith("plinth_upper")) return 5;
    if (id.startsWith("oud_") || id.startsWith("disc_oud")) return 6;
    if (id.startsWith("label_")) return 7;
    if (id.startsWith("emblem_backing")) return 8;
    if (id.startsWith("canister_body") || id.startsWith("canister_neck") || id.startsWith("atom_crimp") || id.startsWith("pump_")) return 4;
    if (id.includes("gold") || id.includes("brass") || id.includes("trim") || id.includes("crown") || id.includes("ring") || id.includes("emblem_")) return 3;
    return 0;
  }

  const meshes = scene.parts.map(p => {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    function upload(target, data) {
      const buffer = gl.createBuffer();
      gl.bindBuffer(target, buffer);
      gl.bufferData(target, data, gl.STATIC_DRAW);
      return buffer;
    }
    const vb = upload(gl.ARRAY_BUFFER, new Float32Array(p.vertices));
    const ib = upload(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(p.indices));
    for (let i = 0; i < 2; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 24, i * 12);
    }
    return { p, vao, vb, ib, matKind: classify(p.id) };
  });

  let draws = 0;
  function draw({
    yaw = 0, pitch = 0, distance = 4.6, fov = 1.3,
    target = [0, 0, 0], progress = 0, parts = {}, colors = {},
    omit = null, lightShift = [0, 0, 0], sloshX = 0, sloshZ = 0
  } = {}) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, w, h);
    gl.useProgram(program);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    gl.uniform1f(u.aspect, w / h);
    gl.uniform1f(u.distanceZ, distance);
    gl.uniform1f(u.fov, fov);
    gl.uniform1f(u.yaw, yaw);
    gl.uniform1f(u.pitch, pitch);
    gl.uniform3fv(u.target, target);
    gl.uniform3fv(u.lightShift, lightShift);
    gl.uniform1f(u.sloshX, sloshX);
    gl.uniform1f(u.sloshZ, sloshZ);

    const omitSet = omit && omit.length ? new Set(omit) : null;
    for (const { p, vao, matKind } of meshes) {
      if (omitSet && omitSet.has(p.id)) continue;
      const isGlass = (matKind === 1 || matKind === 9);
      if (isGlass) {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        if (matKind === 1) {
          gl.enable(gl.CULL_FACE);
          gl.cullFace(gl.BACK);
        } else {
          gl.disable(gl.CULL_FACE);
        }
      } else {
        gl.disable(gl.BLEND);
        gl.depthMask(true);
        gl.disable(gl.CULL_FACE);
      }
      gl.bindVertexArray(vao);
      gl.uniform3fv(u.axis, p.axis);
      gl.uniform3fv(u.pivot, p.pivot);
      gl.uniform3fv(u.travel, p.travel);
      gl.uniform1f(u.angle, p.angle);
      gl.uniform1f(u.rough, p.rough);
      gl.uniform1f(u.metal, p.metal);
      gl.uniform1i(u.matKind, matKind);
      gl.uniform1i(u.isCanLabel, p.id.startsWith("label_canister") ? 1 : 0);
      const c = colors[p.id] ?? p.color;
      gl.uniform3f(u.base, ((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255);
      gl.uniform1f(u.t, parts[p.id] ?? progress);
      gl.drawElements(gl.TRIANGLES, p.indices.length, gl.UNSIGNED_INT, 0);
    }
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    if (!draws && gl.getError() !== gl.NO_ERROR) throw Error("SAQL draw failed");
    canvas.dataset.saqlBuild = scene.build;
    canvas.dataset.saqlFrames = String(++draws);
  }

  function dispose() {
    for (const m of meshes) {
      gl.deleteBuffer(m.vb);
      gl.deleteBuffer(m.ib);
      gl.deleteVertexArray(m.vao);
    }
    gl.deleteProgram(program);
  }

  return { draw, dispose };
};
