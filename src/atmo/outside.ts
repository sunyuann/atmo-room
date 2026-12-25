import * as THREE from 'three'

export interface VistaState {
  hour: number
  dayness: number
  night: number
  gold: number
  gloom: number
  cloud: number
  wet: boolean
  windKph: number
  precipitation: number
  timeSec: number
  /** Moon direction in window space (x right, y up, z out through the glass). */
  moonDir: THREE.Vector3
  /** Sun direction as seen from the moon's disc (x right, y up, z toward the viewer). */
  moonLight: THREE.Vector3
  moonFraction: number
  /** 0 when the moon is below the horizon, 1 when it is up. */
  moonUp: number
}

const VISTA_VERT = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`

const VISTA_FRAG = /* glsl */ `
  precision highp float;

  varying vec3 vWorldPos;
  varying vec2 vUv;

  uniform vec3 uRight;
  uniform vec3 uOutward;
  uniform float uTime;
  uniform float uHour;
  uniform float uDayness;
  uniform float uNight;
  uniform float uGold;
  uniform float uGloom;
  uniform float uCloud;
  uniform float uWet;
  uniform float uWind;
  uniform float uMorning;
  uniform vec3 uMoonDir;
  uniform vec3 uMoonLight;
  uniform float uMoonFrac;
  uniform float uMoonUp;

  // Convert authored sRGB palette values into true linear light so ACES + sRGB output
  // preserves deep photographic sky, cloud, cliff, and ocean contrast without double-gamma washout!
  vec3 lin(float r, float g, float b) {
    return pow(vec3(r, g, b), vec3(2.2));
  }

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  vec2 hash22(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xx + p3.yz) * p3.zy);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash12(i);
    float b = hash12(i + vec2(1.0, 0.0));
    float c = hash12(i + vec2(0.0, 1.0));
    float d = hash12(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  const mat2 ROT = mat2(0.80, -0.60, 0.60, 0.80);

  float fbm3(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 3; i++) {
      v += a * noise(p);
      p = ROT * p * 2.03 + vec2(17.1, 31.7);
      a *= 0.5;
    }
    return v;
  }

  float fbm4(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = ROT * p * 2.03 + vec2(17.1, 31.7);
      a *= 0.5;
    }
    return v;
  }

  float fbm5(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 5; i++) {
      v += a * noise(p);
      p = ROT * p * 2.05 + vec2(11.4, 23.9);
      a *= 0.5;
    }
    return v;
  }

  float ridged4(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      float n = 1.0 - abs(noise(p) * 2.0 - 1.0);
      v += a * n * n;
      p = ROT * p * 2.12 + vec2(7.3, 19.8);
      a *= 0.5;
    }
    return v;
  }

  vec3 sunDirection() {
    float az = mix(0.20, -0.20, clamp((uHour - 6.0) / 13.5, 0.0, 1.0));
    float dayArc = sin(clamp((uHour - 5.6) / 14.0, 0.0, 1.0) * 3.14159265);
    float elev = mix(-0.04, 0.26, pow(max(dayArc, 0.0), 0.82));
    elev = mix(elev, 0.045 + 0.020 * uMorning, uGold * 0.84);
    return normalize(vec3(az, elev, 1.0));
  }

  vec3 moonDirection() {
    return normalize(uMoonDir);
  }

  // How much moonlight there is: zero when the moon is down, scaling with the lit fraction of its disc.
  float moonStrength() {
    return uMoonUp * (0.06 + 0.94 * uMoonFrac);
  }

  vec3 evalSkyBase(vec3 rd, vec3 sunDir, vec3 moonDir, out vec3 sunTint) {
    float y = clamp(rd.y * 3.1, 0.0, 1.0);
    float horiz = pow(1.0 - y, 3.8);
    float mid = pow(1.0 - y, 1.45);

    vec3 zenDay = lin(0.14, 0.40, 0.78);
    vec3 midDay = lin(0.36, 0.65, 0.92);
    vec3 horDay = lin(0.78, 0.89, 0.97);

    vec3 zenGloom = mix(lin(0.28, 0.35, 0.43), lin(0.16, 0.21, 0.28), uWet);
    vec3 midGloom = mix(lin(0.48, 0.54, 0.60), lin(0.30, 0.36, 0.43), uWet);
    vec3 horGloom = mix(lin(0.68, 0.72, 0.76), lin(0.46, 0.52, 0.58), uWet);

    vec3 zenGold = mix(lin(0.15, 0.20, 0.45), lin(0.25, 0.40, 0.68), uMorning);
    vec3 midGold = mix(lin(0.82, 0.34, 0.36), lin(0.92, 0.58, 0.50), uMorning);
    vec3 horGold = mix(lin(1.00, 0.62, 0.24), lin(1.00, 0.80, 0.52), uMorning);

    // Moonless coastal night: near-black blue zenith, a faint grey-blue airglow at the horizon.
    vec3 zenNight = mix(lin(0.012, 0.018, 0.042), lin(0.035, 0.040, 0.055), max(uGloom, uWet));
    vec3 midNight = mix(lin(0.022, 0.034, 0.068), lin(0.050, 0.056, 0.072), max(uGloom, uWet));
    vec3 horNight = mix(lin(0.060, 0.075, 0.105), lin(0.075, 0.082, 0.098), max(uGloom, uWet));

    vec3 zen = mix(zenDay, zenGloom, uGloom);
    vec3 midC = mix(midDay, midGloom, uGloom);
    vec3 hor = mix(horDay, horGloom, uGloom);

    zen = mix(zen, zenNight, uNight);
    midC = mix(midC, midNight, uNight);
    hor = mix(hor, horNight, uNight);

    float goldAmt = uGold * (1.0 - uWet * 0.50);
    zen = mix(zen, zenGold, goldAmt * 0.88);
    midC = mix(midC, midGold, goldAmt * 0.94);
    hor = mix(hor, horGold, goldAmt * 0.97);

    vec3 col = mix(zen, midC, mid);
    col = mix(col, hor, horiz);

    float muS = max(dot(rd, sunDir), 0.0);
    float sunVis = clamp(uDayness * 1.15 + uGold * 0.90, 0.0, 1.0) * (1.0 - uGloom * 0.78) * (1.0 - uWet * 0.86);
    sunTint = mix(lin(1.0, 0.97, 0.90), mix(lin(1.0, 0.52, 0.18), lin(1.0, 0.74, 0.42), uMorning), clamp(uGold * 1.35, 0.0, 1.0));
    col += sunTint * pow(muS, 5.0) * (0.24 + 0.75 * goldAmt) * (1.0 - uGloom * 0.55) * (1.0 - uNight * (1.0 - goldAmt));
    col += sunTint * pow(muS, 42.0) * 0.70 * sunVis;

    float muM = max(dot(rd, moonDir), 0.0);
    float moonVis = uNight * (1.0 - goldAmt * 0.8) * moonStrength();
    col += lin(0.42, 0.55, 0.80) * pow(muM, 14.0) * 0.045 * moonVis * (1.0 - uWet * 0.65);
    col += lin(0.78, 0.86, 1.0) * pow(muM, 400.0) * 0.14 * moonVis * (1.0 - uGloom * 0.7);
    return col;
  }

  // Point stars on a cell grid with a magnitude spread: mostly faint pinpricks, a few bright ones,
  // dimmed by atmospheric extinction toward the horizon. stretch > 1 elongates each star vertically
  // (used for its reflection, which rippled water smears into a short column).
  vec3 starLayer(vec3 rd, float stretch, float twinkleAmt) {
    float y = clamp(rd.y * 3.1, 0.0, 1.0);
    vec2 starUV = rd.xy / (rd.z + 0.35) * 150.0;
    vec2 cell = floor(starUV);
    vec2 f = fract(starUV) - 0.5;
    vec2 rnd = hash22(cell);
    float present = step(0.915, rnd.x);
    float mag = hash12(cell + 17.3);
    float bright = 0.10 + 1.35 * pow(mag, 7.0);
    vec2 starPos = (hash22(cell + 5.1) - 0.5) * 0.60;
    vec2 dv = f - starPos;
    dv.y /= stretch;
    float d = length(dv);
    float core = smoothstep(0.05 + 0.04 * pow(mag, 4.0), 0.0, d);
    float tw = 1.0 - twinkleAmt * 0.15 + twinkleAmt * 0.15 * sin(uTime * (0.9 + rnd.y * 2.2) + rnd.x * 40.0);
    float extinction = smoothstep(0.02, 0.40, y);
    vec3 starCol = mix(lin(0.82, 0.88, 1.0), lin(1.0, 0.92, 0.80), rnd.y);
    return starCol * present * core * bright * tw * extinction;
  }

  vec3 evalSkyRefl(vec3 rd, vec3 sunDir, vec3 moonDir) {
    vec3 sunTint;
    vec3 col = evalSkyBase(rd, sunDir, moonDir, sunTint);
    float y = clamp(rd.y * 3.1, 0.0, 1.0);
    if (y > 0.01) {
      float cov = clamp(0.30 + uCloud * 0.58 + uWet * 0.24 + uGold * 0.10, 0.24, 0.95);
      vec2 windDrift = vec2(uTime * (0.0055 + uWind * 0.00028), uTime * 0.0020);
      vec2 cUV = rd.xz / (y + 0.16) * 0.72 + windDrift;
      float shape = fbm3(cUV * 1.45);
      float density = smoothstep(1.0 - cov, 1.0 - cov + 0.32, shape) * smoothstep(0.01, 0.08, y);
      float goldAmt = uGold * (1.0 - uWet * 0.50);
      vec3 cBright = mix(mix(lin(0.96, 0.97, 0.99), lin(0.72, 0.76, 0.82), uGloom), lin(0.09, 0.11, 0.16), uNight);
      cBright = mix(cBright, mix(lin(1.00, 0.58, 0.26), lin(1.00, 0.78, 0.55), uMorning), goldAmt * 0.92);
      col = mix(col, cBright * 0.75, density * 0.75);
    }
    return col;
  }

  vec3 evalSky(vec3 rd, vec3 sunDir, vec3 moonDir, bool includeDetails, out float cloudMask) {
    float y = clamp(rd.y * 3.1, 0.0, 1.0);
    float goldAmt = uGold * (1.0 - uWet * 0.50);
    vec3 sunTint;
    vec3 col = evalSkyBase(rd, sunDir, moonDir, sunTint);

    float muS = max(dot(rd, sunDir), 0.0);
    float sunVis = clamp(uDayness * 1.15 + uGold * 0.90, 0.0, 1.0) * (1.0 - uGloom * 0.78) * (1.0 - uWet * 0.86);
    if (includeDetails) {
      float sunDisc = smoothstep(0.99935, 0.99980, muS);
      col += sunTint * sunDisc * 4.5 * sunVis;
    }

    // Nighttime crisp starfield + glowing moon disc & lunar corona
    float clearNight = uNight * (1.0 - goldAmt * 0.85) * (1.0 - uGloom * 0.82) * (1.0 - uWet * 0.92);
    if (includeDetails && clearNight > 0.02 && y > 0.012) {
      col += starLayer(rd, 1.0, 1.0) * clearNight * 1.8;
    }

    // The moon at about twice its true size (~1° across) so the phase reads on a monitor, lit from
    // today's real sun angle: crescent, quarter, gibbous, or full, with faint earthshine on the dark side.
    float moonSky = (1.0 - goldAmt * 0.6) * uMoonUp * clamp(uNight * 1.4 + 0.25, 0.0, 1.0);
    if (includeDetails && moonSky > 0.02) {
      const float MOON_R = 0.0085;
      vec3 e1 = normalize(cross(vec3(0.0, 1.0, 0.0), moonDir));
      vec3 e2 = cross(moonDir, e1);
      vec2 p = vec2(dot(rd, e1), dot(rd, e2)) / MOON_R;
      float r = length(p);
      if (dot(rd, moonDir) > 0.0 && r < 1.2) {
        float disc = 1.0 - smoothstep(0.90, 1.0, r);
        vec3 n = vec3(p, sqrt(max(1.0 - r * r, 0.0)));
        float lit = smoothstep(-0.04, 0.10, dot(n, normalize(uMoonLight)));
        float maria = smoothstep(0.42, 0.68, fbm3(p * 1.6 + vec2(3.7, 1.2)));
        float albedo = (0.92 - 0.30 * maria) * (0.80 + 0.20 * n.z);
        float haze = 1.0 - 0.55 * max(uGloom, uWet) - 0.35 * goldAmt;
        float k = disc * moonSky * (1.0 - uWet * 0.75);
        vec3 face = lin(0.97, 0.96, 0.92) * albedo * lit * 1.9 * haze * (0.35 + 0.65 * uNight);
        vec3 earthshine = lin(0.05, 0.06, 0.08) * 0.03 * (1.0 - lit) * uNight;
        col = col * (1.0 - k * uNight * 0.92) + (face + earthshine) * k;
      }
    }

    // Volumetric multi-octave coastal cumulus & stratus cloud deck with crisp self-shadowing
    cloudMask = 0.0;
    float cov = clamp(0.30 + uCloud * 0.58 + uWet * 0.24 + uGold * 0.10, 0.24, 0.95);
    if (y > 0.003) {
      float planeDist = 1.0 / (y + 0.12);
      vec2 windDrift = vec2(uTime * (0.0055 + uWind * 0.00028), uTime * 0.0020);
      vec2 cUV = rd.xz * planeDist * 0.72 + windDrift;

      float billow = fbm5(cUV * 1.45);
      float crisp = ridged4(cUV * 2.9 - windDrift * 1.3);
      float shape = billow * 0.76 + crisp * 0.24;
      float density = smoothstep(1.0 - cov, 1.0 - cov + 0.30, shape);
      density *= smoothstep(0.003, 0.055, y);
      cloudMask = density;

      if (density > 0.004) {
        vec3 lightDir = normalize(mix(sunDir, moonDir, uNight));
        vec2 shadowStep = lightDir.xz * 0.16;
        float occ = fbm4((cUV + shadowStep) * 1.45) * 0.78 + crisp * 0.22;
        float lit = clamp(0.52 + (shape - occ) * 2.9 + (1.0 - y) * 0.12, 0.04, 1.0);
        float silver = pow(max(dot(rd, lightDir), 0.0), 7.0) * (1.0 - density * 0.45);

        vec3 cldBrightDay = mix(lin(0.99, 0.99, 1.00), lin(0.76, 0.80, 0.85), uGloom);
        vec3 cldDarkDay   = mix(lin(0.42, 0.52, 0.66), lin(0.22, 0.27, 0.34), max(uGloom, uWet));

        vec3 cldBrightGold = mix(lin(1.00, 0.58, 0.26), lin(1.00, 0.78, 0.55), uMorning);
        vec3 cldDarkGold   = mix(lin(0.24, 0.17, 0.32), lin(0.36, 0.28, 0.44), uMorning);

        vec3 cldBrightNight = lin(0.10, 0.12, 0.17);
        vec3 cldDarkNight   = lin(0.025, 0.030, 0.045);

        vec3 cBright = mix(cldBrightDay, cldBrightNight, uNight);
        vec3 cDark   = mix(cldDarkDay, cldDarkNight, uNight);
        cBright = mix(cBright, cldBrightGold, goldAmt * 0.94);
        cDark   = mix(cDark, cldDarkGold, goldAmt * 0.90);

        vec3 cloudCol = mix(cDark, cBright, lit) + sunTint * silver * (0.45 * (1.0 - uNight) + 0.14 * uNight);
        col = mix(col, cloudCol, density * 0.94);
      }
    }

    // Slanted distant rain squall shafts sweeping across the sea when wet
    if (uWet > 0.05 && includeDetails) {
      vec2 rainSkyUV = vec2(rd.x * 10.0 - rd.y * 2.5 + uTime * 0.38, rd.y * 3.2 - uTime * 2.0);
      float curtain = fbm4(vec2(rainSkyUV.x * 1.9, rainSkyUV.y * 0.20));
      float shaft = smoothstep(0.38, 0.76, curtain) * smoothstep(0.42, 0.0, y);
      col = mix(col, mix(lin(0.42, 0.48, 0.55), lin(0.09, 0.12, 0.18), uNight), shaft * uWet * 0.42);
    }

    return col;
  }

  // Coastal bay in sightline slope units (az = across, rd.y = up). Three layered landforms, each
  // built from a fractal ridgeline that tapers smoothly beneath its own waterline (no vertical cuts):
  //   near promontory on the right, a softer island on the left, and far blue mountains behind.
  const float WATER_RIGHT = -0.023;  // near promontory waterline (~1.1 km)
  const float WATER_LEFT  = -0.011;  // left island waterline (~2.4 km)
  const float WATER_FAR   = -0.0025; // distant range (~6.5 km)

  // Fractal ridge profile in 0..1: rolling shoulders broken by sharper ridged peaks.
  float mtn(float x, float seed) {
    float v = 0.0;
    float a = 0.52;
    for (int i = 0; i < 5; i++) {
      float n = noise(vec2(x, seed));
      float r = 1.0 - abs(2.0 * n - 1.0);
      v += a * mix(n, r * r, 0.5);
      x = x * 2.09 + 3.1;
      a *= 0.5;
    }
    return v;
  }

  // Right promontory: a long wooded headland that climbs toward the right edge of the pane and
  // sinks gradually into the bay in front of the open water.
  float rightPromontory(float az) {
    float rise = smoothstep(0.0, 0.40, az);
    float mass = 0.026 + 0.112 * pow(rise, 1.1);
    float prof = 0.40 + 1.05 * mtn(az * 6.5 + 2.3, 2.3);
    float taper = smoothstep(-0.015, 0.085, az);
    float shape = mass * prof * taper - 0.004;
    float pines = (noise(vec2(az * 210.0, 4.7)) - 0.5) * 0.0016 * smoothstep(0.02, 0.1, az);
    return WATER_RIGHT + max(shape + pines, 0.0);
  }

  // Left island: soft rounded hills with a gentle valley, easing down into the sea on both sides.
  float leftIsland(float az) {
    float lobe = smoothstep(-0.47, -0.30, az) * (1.0 - smoothstep(-0.20, -0.06, az));
    float prof = 0.45 + 1.0 * mtn(az * 8.0 + 4.0, 7.1);
    float shape = 0.070 * lobe * prof - 0.003;
    return WATER_LEFT + max(shape, 0.0);
  }

  // Distant blue ranges that frame both sides and leave the horizon open in the middle.
  float farHorizonRange(float az) {
    float rightRise = 0.118 * smoothstep(0.03, 0.38, az);
    float leftRise = 0.060 * smoothstep(-0.02, -0.36, az);
    float prof = 0.50 + 0.95 * mtn(az * 4.6 + 1.7, 9.3);
    float shape = (rightRise + leftRise) * prof - 0.003;
    return WATER_FAR + max(shape, 0.0);
  }

  vec3 sunTintFor() {
    return mix(lin(1.0, 0.96, 0.89), mix(lin(1.0, 0.55, 0.24), lin(1.0, 0.76, 0.50), uMorning), clamp(uGold * 1.3, 0.0, 1.0));
  }

  // Lights and colours a landform from its ridgeline: wooded lower slopes, bare rock near the crest,
  // fall-line gullies that catch light on one side, then sea-mist and aerial perspective on top.
  vec3 shadeCoastalLand(
    vec3 rd,
    float az,
    float ridgeY,
    float waterY,
    float slopeX,
    vec3 horMist,
    vec3 sunDir,
    vec3 moonDir,
    float baseHaze,
    float seed
  ) {
    float span = max(ridgeY - waterY, 0.002);
    float t = clamp((rd.y - waterY) / span, 0.0, 1.0);

    // Fall lines that run down the slope; their gradient bends the normal so one side of each gully is lit.
    float eps = 0.0025;
    vec2 gp = vec2(az * 46.0 + seed * 3.1, t * 2.4 + seed);
    float gC = ridged4(gp);
    float gX = ridged4(vec2(gp.x + eps * 46.0, gp.y));
    float broad = fbm3(vec2(az * 14.0 + seed, t * 1.8));
    float nx = -slopeX * 0.85 - (gX - gC) / eps * 0.011;
    vec3 N = normalize(vec3(nx, 0.55 + 0.25 * t, 0.62));

    vec3 activeLight = normalize(mix(sunDir, moonDir, uNight));
    vec3 L = normalize(vec3(activeLight.x * 1.7, max(activeLight.y, 0.05) + 0.25, 0.55));
    float ndl = clamp(dot(N, L), 0.0, 1.0);
    float skyUp = clamp(0.5 + 0.5 * N.y, 0.0, 1.0);

    // Wooded slopes (deep cypress to sage), bare granite near the crest, dark wet rock at the waterline.
    float canopy = fbm3(vec2(az * 70.0 + seed, t * 24.0));
    vec3 forestDark = lin(0.035, 0.070, 0.060);
    vec3 forestLit = mix(lin(0.10, 0.18, 0.11), lin(0.20, 0.27, 0.15), smoothstep(0.30, 0.75, canopy * 0.6 + broad * 0.6));
    float rockAmt = smoothstep(0.62, 0.90, t * 0.85 + (broad - 0.5) * 0.55 + (gC - 0.5) * 0.25);
    vec3 rock = mix(lin(0.26, 0.25, 0.24), lin(0.50, 0.46, 0.41), broad);
    vec3 albedo = mix(mix(forestDark, forestLit, 0.30 + 0.70 * ndl), rock, rockAmt);
    float shore = 1.0 - smoothstep(0.015, 0.075, t);
    albedo = mix(albedo, mix(lin(0.07, 0.075, 0.08), lin(0.20, 0.19, 0.17), canopy), shore * 0.75);

    float directVis = clamp(uDayness * 1.05 + uGold * 0.85, 0.0, 1.0) * (1.0 - uGloom * 0.78) * (1.0 - uWet * 0.82);
    float sunUp = smoothstep(-0.02, 0.06, sunDir.y);
    vec3 ambient = horMist * (0.46 + 0.34 * skyUp);
    vec3 sunIllum = sunTintFor() * directVis * sunUp * pow(ndl, 1.1) * 1.30;
    vec3 moonIllum = lin(0.45, 0.60, 0.88) * uNight * (1.0 - uWet * 0.65) * pow(ndl, 1.2) * 0.32 * moonStrength();
    vec3 col = albedo * (ambient + sunIllum + moonIllum);

    // Gentle surf curl kissing the foot of the slope.
    float surge = 0.5 + 0.5 * sin(uTime * 1.25 + az * 68.0 + canopy * 3.5);
    float surf = smoothstep(0.028 * surge + 0.006, 0.0, rd.y - waterY) * (0.55 + 0.45 * canopy);
    vec3 foamCol = mix(lin(0.90, 0.95, 0.98), lin(0.18, 0.24, 0.34), uNight * 0.85);
    col = mix(col, foamCol * (ambient + sunIllum * 0.5), surf * 0.55);

    // Valley mist pools in the low ground, so every ridge fades back into the next.
    float valleyMist = exp(-t * 2.6) * 0.20;
    float weatherHaze = mix(baseHaze, min(0.95, baseHaze + 0.28), max(uGloom, uWet * 0.95));
    float totalHaze = clamp(weatherHaze + valleyMist * (1.0 - weatherHaze) + uNight * 0.05, 0.0, 0.96);
    return mix(col, horMist, totalHaze);
  }

  float seaHeight(vec2 p, float dist) {
    float chop = 0.78 + clamp(uWind / 28.0, 0.0, 1.2) * 0.70 + uWet * 0.55;
    float t = uTime * (0.85 + uWind * 0.020);
    float h = 0.0;

    float a1 = 1.0 / (1.0 + dist * 0.0022);
    float w1 = sin(dot(p, vec2(0.28, 0.960)) * 0.22 + t * 1.20);
    float w2 = sin(dot(p, vec2(-0.38, 0.925)) * 0.31 + t * 1.45 + 1.7);
    h += (pow(0.5 + 0.5 * w1, 1.75) * 0.42 + pow(0.5 + 0.5 * w2, 1.75) * 0.30) * chop * a1;

    float a2 = 1.0 / (1.0 + dist * 0.0070);
    float w3 = sin(dot(p, vec2(0.64, 0.768)) * 0.68 + t * 2.15 + 3.1);
    float w4 = sin(dot(p, vec2(-0.71, 0.704)) * 0.95 + t * 2.55 + 0.8);
    h += (pow(0.5 + 0.5 * w3, 2.0) * 0.15 + pow(0.5 + 0.5 * w4, 2.0) * 0.11) * chop * a2;

    float a3 = 1.0 / (1.0 + dist * 0.022);
    if (a3 > 0.04) {
      h += (fbm4(p * 1.45 + vec2(t * 0.60, t * 0.88)) - 0.5) * 0.13 * chop * a3;
    }
    float a4 = 1.0 / (1.0 + dist * 0.085);
    if (a4 > 0.06) {
      h += (noise(p * 4.4 - vec2(t * 0.85, -t * 1.15)) - 0.5) * 0.018 * chop * a4;
      if (uWet > 0.05) {
        float rip = sin(length(fract(p * 2.1) - 0.5) * 24.0 - uTime * 14.0);
        h += rip * 0.008 * uWet * a4;
      }
    }
    return h;
  }

  void main() {
    vec3 rdWorld = normalize(vWorldPos - cameraPosition);
    // Hillside overlook: the horizon sits just above the monitors, leaving most of the pane to sky and headland.
    vec3 rd = normalize(vec3(
      dot(rdWorld, uRight),
      rdWorld.y - 0.065,
      max(dot(rdWorld, uOutward), 0.08)
    ));

    vec3 sunDir = sunDirection();
    vec3 moonDir = moonDirection();
    float goldAmt = uGold * (1.0 - uWet * 0.50);

    float az = rd.x / max(rd.z, 0.12);
    float ridgeRight = rightPromontory(az);
    float ridgeLeft  = leftIsland(az);
    float ridgeFar   = farHorizonRange(az);

    const float AA = 0.0012;
    bool coveredByRight = (ridgeRight > WATER_RIGHT + AA) && (rd.y >= WATER_RIGHT + AA) && (rd.y <= ridgeRight - AA);

    vec3 dummyTint;
    vec3 horMistCol = evalSkyBase(normalize(vec3(rd.x, 0.001, rd.z)), sunDir, moonDir, dummyTint);
    float dummyCloud = 0.0;
    vec3 finalCol = (rd.y >= -0.003 && !coveredByRight)
      ? evalSky(vec3(rd.x, max(rd.y, 0.001), rd.z), sunDir, moonDir, true, dummyCloud)
      : horMistCol;

    // Photorealistic animated ocean below horizon (rd.y < 0)
    if (rd.y < 0.0 && !coveredByRight) {
      float camAlt = 22.0;
      float dist = camAlt / max(-rd.y, 0.0010);
      vec2 seaXZ = (rd.xz / max(-rd.y, 0.0010)) * camAlt;

      float eps = clamp(0.05 + dist * 0.0030, 0.05, 1.2);
      float hC = seaHeight(seaXZ, dist);
      float hX = seaHeight(seaXZ + vec2(eps, 0.0), dist);
      float hZ = seaHeight(seaXZ + vec2(0.0, eps), dist);
      vec3 N = normalize(vec3(hC - hX, eps * 0.92, hC - hZ));

      vec3 reflDir = reflect(rd, N);
      reflDir.y = abs(reflDir.y) * 0.85 + 0.010;
      reflDir = normalize(reflDir);
      vec3 skyRefl = evalSkyRefl(reflDir, sunDir, moonDir);

      // Calm bay water mirrors the dark silhouette bulk of both the right promontory and left island.
      if (ridgeRight > WATER_RIGHT && rd.y < WATER_RIGHT && rd.y > WATER_RIGHT - 0.055) {
        float mirrored = smoothstep(0.006, -0.006, reflDir.y - (ridgeRight - WATER_RIGHT) * 0.85);
        vec3 landRefl = mix(lin(0.05, 0.08, 0.09), horMistCol, mix(0.45, 0.78, max(uGloom, uWet))) * 0.72;
        skyRefl = mix(skyRefl, landRefl, mirrored * 0.75);
      } else if (ridgeLeft > WATER_LEFT && rd.y < WATER_LEFT && rd.y > WATER_LEFT - 0.035) {
        float mirrored = smoothstep(0.005, -0.005, reflDir.y - (ridgeLeft - WATER_LEFT) * 0.82);
        vec3 landRefl = mix(lin(0.07, 0.11, 0.14), horMistCol, mix(0.62, 0.86, max(uGloom, uWet))) * 0.78;
        skyRefl = mix(skyRefl, landRefl, mirrored * 0.65);
      }

      float NoV = clamp(dot(N, -rd), 0.0, 1.0);
      float fresnel = clamp(0.03 + 0.95 * pow(1.0 - NoV, 4.4), 0.03, 0.90);

      // Deep ocean absorption + rich emerald-turquoise wave-crest subsurface scatter
      vec3 deepDay    = mix(lin(0.04, 0.19, 0.36), lin(0.09, 0.16, 0.22), max(uGloom, uWet));
      vec3 crestDay   = mix(lin(0.08, 0.48, 0.54), lin(0.18, 0.28, 0.32), max(uGloom, uWet));
      vec3 deepNight  = lin(0.015, 0.032, 0.075);
      vec3 crestNight = lin(0.035, 0.075, 0.135);

      vec3 waterDeep  = mix(deepDay, deepNight, uNight);
      vec3 waterCrest = mix(crestDay, crestNight, uNight);
      waterCrest = mix(waterCrest, lin(0.32, 0.24, 0.22), goldAmt * 0.45);

      float waveShade = clamp(hC * 1.45 + 0.42, 0.0, 1.0);
      vec3 activeLight = normalize(mix(sunDir, moonDir, uNight));
      float sss = pow(clamp(dot(rd, -activeLight) * 0.5 + 0.5, 0.0, 1.0), 2.0) * waveShade;
      vec3 waterBody = mix(waterDeep, waterCrest, clamp(waveShade * 0.75 + sss * 0.45, 0.0, 1.0));

      vec3 seaCol = mix(waterBody, skyRefl, fresnel * 0.86);

      // Mirrored stars: each reflected star becomes a short vertical shimmer that the swell breaks up,
      // fading into the horizon haze and vanishing under moonlight glare, cloud, or rain.
      float starNight = uNight * (1.0 - goldAmt * 0.85) * (1.0 - uGloom * 0.82) * (1.0 - uWet * 0.92);
      if (starNight > 0.02) {
        vec3 sd = reflDir;
        sd.x += N.x * 0.30;
        sd.y = max(sd.y + N.z * 0.10, 0.012);
        vec3 starRefl = starLayer(normalize(sd), 5.5, 0.0);
        float ripple = 0.35 + 0.65 * smoothstep(0.25, 0.75, noise(vec2(seaXZ.x * 0.9 + uTime * 0.7, seaXZ.y * 0.5 - uTime * 0.5)));
        float farFade = exp(-max(dist - 30.0, 0.0) * 0.0016);
        seaCol += starRefl * ripple * farFade * starNight * (0.30 + 0.70 * fresnel) * 1.15;
      }

      // Dancing GGX solar glitter path across the ocean swells
      float sunGlintVis = clamp(uDayness * 1.1 + uGold * 0.95, 0.0, 1.0) * (1.0 - uGloom * 0.72) * (1.0 - uWet * 0.80);
      vec3 H_sun = normalize(sunDir - rd);
      float NoHs = max(dot(N, H_sun), 0.0);
      vec3 sunSpecTint = mix(lin(1.0, 0.97, 0.90), mix(lin(1.0, 0.55, 0.20), lin(1.0, 0.78, 0.46), uMorning), clamp(uGold * 1.35, 0.0, 1.0));
      float specTight = pow(NoHs, 85.0) * 1.45;
      float specMed   = pow(NoHs, 24.0) * (0.30 + 0.60 * goldAmt);
      seaCol += sunSpecTint * (specTight + specMed) * sunGlintVis;

      // Shimmering silver moonlight glitter path at night
      float moonGlintVis = uNight * (1.0 - goldAmt * 0.7) * (1.0 - uGloom * 0.65) * (1.0 - uWet * 0.72) * moonStrength();
      vec3 H_moon = normalize(moonDir - rd);
      float NoHm = max(dot(N, H_moon), 0.0);
      // Moonlight is ~400,000x dimmer than sun: the sea stays dark and only scattered wave facets
      // catch it, so the path reads as broken glitter rather than a lit column.
      float facet = smoothstep(0.52, 0.90, noise(seaXZ * 5.5 + vec2(uTime * 0.8, -uTime * 0.5)));
      float facetFine = smoothstep(0.60, 0.95, noise(seaXZ * 13.0 + vec2(-uTime * 1.1, uTime * 0.7)));
      float moonPath = pow(NoHm, 150.0) * 0.55 + pow(NoHm, 28.0) * 0.035;
      seaCol += lin(0.74, 0.84, 1.0) * moonPath * (0.10 + 0.90 * facet * (0.35 + 0.65 * facetFine)) * moonGlintVis * 0.60;

      // Gentle surf curl along the promontory waterline, plus wind whitecaps
      float hasRightShore = smoothstep(WATER_RIGHT, WATER_RIGHT + 0.004, ridgeRight);
      float surge = 0.55 + 0.45 * sin(uTime * 1.25 + az * 68.0 + fbm3(vec2(az * 30.0, uTime * 0.2)) * 4.0);
      float shoreSurf = hasRightShore * smoothstep(WATER_RIGHT - 0.0055 * surge - 0.0015, WATER_RIGHT, rd.y)
                        * (0.55 + 0.45 * fbm3(vec2(az * 95.0, rd.y * 220.0 + uTime * 1.4)));
      float steep = 1.0 - N.y;
      float foamTex = fbm3(seaXZ * 1.7 + vec2(uTime * 0.35, -uTime * 0.25));
      float whitecapThresh = mix(0.068, 0.026, clamp(uWind / 32.0 + uWet * 0.65, 0.0, 1.0));
      float foam = smoothstep(whitecapThresh, whitecapThresh + 0.042, steep * (0.65 + 0.75 * foamTex));
      foam = clamp(foam / (1.0 + dist * 0.005) + shoreSurf * 0.65, 0.0, 1.0);

      vec3 foamCol = mix(lin(0.92, 0.96, 0.99), lin(0.22, 0.28, 0.40), uNight * 0.85);
      foamCol = mix(foamCol, lin(1.0, 0.76, 0.54), goldAmt * 0.60);
      seaCol = mix(seaCol, foamCol, foam * 0.76);

      // Exponential coastal mist fade into the horizon
      float fogRate = mix(0.0011, 0.0034, max(uGloom, uWet));
      float fog = 1.0 - exp(-max(dist - 24.0, 0.0) * fogRate);
      vec3 hazedSea = mix(seaCol, horMistCol, clamp(fog, 0.0, 1.0));
      finalCol = mix(hazedSea, finalCol, smoothstep(-0.0022, 0.0, rd.y));
    }

    // 1. Far horizon mountain silhouettes (soft atmospheric blue/gold veil)
    if (ridgeFar > WATER_FAR) {
      float coverFar = smoothstep(-AA, AA, ridgeFar - rd.y) * smoothstep(WATER_FAR - AA, WATER_FAR + AA, rd.y);
      if (coverFar > 0.0) {
        float slopeFar = (farHorizonRange(az + 0.004) - ridgeFar) / 0.004;
        vec3 farCol = shadeCoastalLand(rd, az, ridgeFar, WATER_FAR, slopeFar, horMistCol, sunDir, moonDir, 0.82, 11.4);
        finalCol = mix(finalCol, farCol, coverFar);
      }
    }

    // 2. Left misty bay island-cape
    if (ridgeLeft > WATER_LEFT) {
      float coverLeft = smoothstep(-AA, AA, ridgeLeft - rd.y) * smoothstep(WATER_LEFT - AA, WATER_LEFT + AA, rd.y);
      if (coverLeft > 0.0) {
        float slopeLeft = (leftIsland(az + 0.004) - ridgeLeft) / 0.004;
        vec3 leftCol = shadeCoastalLand(rd, az, ridgeLeft, WATER_LEFT, slopeLeft, horMistCol, sunDir, moonDir, 0.62, 5.8);
        finalCol = mix(finalCol, leftCol, coverLeft);
      }
    }

    // 3. Right wooded promontory
    if (ridgeRight > WATER_RIGHT) {
      float coverRight = smoothstep(-AA, AA, ridgeRight - rd.y) * smoothstep(WATER_RIGHT - AA, WATER_RIGHT + AA, rd.y);
      if (coverRight > 0.0) {
        float slopeRight = (rightPromontory(az + 0.004) - ridgeRight) / 0.004;
        vec3 rightCol = shadeCoastalLand(rd, az, ridgeRight, WATER_RIGHT, slopeRight, horMistCol, sunDir, moonDir, 0.42, 2.3);
        finalCol = mix(finalCol, rightCol, coverRight);
      }
    }

    gl_FragColor = vec4(max(finalCol, vec3(0.0)), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

const RAIN_GLASS_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const RAIN_GLASS_FRAG = /* glsl */ `
  precision highp float;
  varying vec2 vUv;

  uniform float uTime;
  uniform float uWet;
  uniform float uNight;
  uniform float uGold;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  vec2 dropLayer(vec2 uv, float t, float scale) {
    vec2 aspect = vec2(2.0, 1.0);
    vec2 p = uv * scale * aspect;
    p.y += t * 0.24;
    vec2 id = floor(p);
    vec2 gv = fract(p) - 0.5;

    float n = hash12(id);
    t += n * 6.283185;

    float wiggle = sin(3.0 * (uv.y * scale + t * 0.18) + sin(uv.y * scale * 7.0)) * (0.28 - abs(gv.x)) * (n - 0.5);
    float dx = (n - 0.5) * 0.42 + wiggle * 0.35;
    float dy = -sin(t + sin(t + sin(t) * 0.5)) * 0.36;

    vec2 dropPos = (gv - vec2(dx, dy)) / aspect;
    float drop = smoothstep(0.056, 0.016, length(dropPos));
    // Specular bottom-crescent glint on each glass water bead
    float glint = smoothstep(0.032, 0.006, length(dropPos - vec2(0.0, -0.014)));

    vec2 trailPos = (gv - vec2(dx, t * 0.12)) / aspect;
    trailPos.y = (fract(trailPos.y * 6.0) - 0.5) / 6.0;
    float trail = smoothstep(0.025, 0.007, length(trailPos));
    float fogTrail = smoothstep(-0.04, 0.04, dropPos.y) * smoothstep(0.45, dy, gv.y) * smoothstep(0.045, 0.01, abs(dropPos.x));

    return vec2(drop + trail * fogTrail + glint * 0.65, fogTrail);
  }

  void main() {
    if (uWet < 0.01) discard;

    vec2 streakUV = vec2(vUv.x * 40.0 + vUv.y * 6.0, vUv.y * 3.4 + uTime * 3.8);
    float colId = floor(streakUV.x);
    float r1 = hash12(vec2(colId, 4.1));
    float streakPhase = fract(streakUV.y * (0.7 + r1 * 0.8) + r1 * 11.0);
    float streakX = abs(fract(streakUV.x) - 0.5);
    float fallingStreak = smoothstep(0.15, 0.02, streakX) * smoothstep(0.0, 0.22, streakPhase) * smoothstep(0.75, 0.25, streakPhase) * step(0.42, r1);

    vec2 d1 = dropLayer(vUv, uTime * 0.85, 11.0);
    vec2 d2 = dropLayer(vUv + vec2(0.37, 0.19), uTime * 0.55 + 4.2, 18.0);
    float drops = clamp(d1.x + d2.x * 0.85, 0.0, 1.4);
    float trails = clamp(d1.y + d2.y * 0.65, 0.0, 1.0);

    vec3 dayTint = pow(vec3(0.86, 0.93, 0.99), vec3(2.2));
    vec3 nightTint = pow(vec3(0.48, 0.62, 0.82), vec3(2.2));
    vec3 goldTint = pow(vec3(1.00, 0.82, 0.62), vec3(2.2));
    vec3 tint = mix(dayTint, nightTint, uNight * 0.75);
    tint = mix(tint, goldTint, uGold * 0.55);

    float alpha = (drops * 0.42 + trails * 0.12 + fallingStreak * 0.16) * uWet;
    gl_FragColor = vec4(tint * (1.0 + drops * 0.55), clamp(alpha, 0.0, 0.68));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

export class WindowOutside {
  readonly group = new THREE.Group()
  readonly vistaMesh: THREE.Mesh
  readonly rainMesh: THREE.Mesh
  private readonly vistaMat: THREE.ShaderMaterial
  private readonly rainMat: THREE.ShaderMaterial

  constructor(anchor: THREE.Vector3, outward: THREE.Vector3) {
    const out = outward.clone().normalize()
    const up = new THREE.Vector3(0, 1, 0)
    const right = new THREE.Vector3().crossVectors(out, up).normalize()

    this.vistaMat = new THREE.ShaderMaterial({
      vertexShader: VISTA_VERT,
      fragmentShader: VISTA_FRAG,
      side: THREE.DoubleSide,
      depthWrite: false,
      uniforms: {
        uRight: { value: right },
        uOutward: { value: out },
        uTime: { value: 0 },
        uHour: { value: 14 },
        uDayness: { value: 1 },
        uNight: { value: 0 },
        uGold: { value: 0 },
        uGloom: { value: 0.15 },
        uCloud: { value: 0.2 },
        uWet: { value: 0 },
        uWind: { value: 12 },
        uMorning: { value: 0 },
        uMoonDir: { value: new THREE.Vector3(0.1, 0.14, 1).normalize() },
        uMoonLight: { value: new THREE.Vector3(0, 0, 1) },
        uMoonFrac: { value: 1 },
        uMoonUp: { value: 1 },
      },
    })

    this.vistaMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 2.1), this.vistaMat)
    this.vistaMesh.name = 'OceanVista'
    this.vistaMesh.position.copy(anchor)
    this.vistaMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), out.clone().negate())
    this.group.add(this.vistaMesh)

    this.rainMat = new THREE.ShaderMaterial({
      vertexShader: RAIN_GLASS_VERT,
      fragmentShader: RAIN_GLASS_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uWet: { value: 0 },
        uNight: { value: 0 },
        uGold: { value: 0 },
      },
    })

    this.rainMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.72, 1.56), this.rainMat)
    this.rainMesh.name = 'RainGlass'
    this.rainMesh.position.copy(anchor).addScaledVector(out, -0.09)
    this.rainMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), out.clone().negate())
    this.group.add(this.rainMesh)
  }

  update(state: VistaState) {
    const u = this.vistaMat.uniforms
    u.uTime.value = state.timeSec
    u.uHour.value = state.hour
    u.uDayness.value = state.dayness
    u.uNight.value = state.night
    u.uGold.value = state.gold
    u.uGloom.value = state.gloom
    u.uCloud.value = state.cloud
    const wetAmount = state.wet ? Math.min(1, 0.68 + state.precipitation * 0.18) : 0
    u.uWet.value = wetAmount
    u.uWind.value = Math.max(5, state.windKph)
    u.uMorning.value = state.hour < 12 ? 1.0 : 0.0
    u.uMoonDir.value.copy(state.moonDir)
    u.uMoonLight.value.copy(state.moonLight)
    u.uMoonFrac.value = state.moonFraction
    u.uMoonUp.value = state.moonUp

    const ru = this.rainMat.uniforms
    ru.uTime.value = state.timeSec
    ru.uWet.value = wetAmount
    ru.uNight.value = state.night
    ru.uGold.value = state.gold
    this.rainMesh.visible = wetAmount > 0.01
  }
}
