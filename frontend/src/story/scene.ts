import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { Pass, FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import { buildForest } from "./trees";

/** Story scale: 1 corridor metre = S world units. North is -z. India keeps left, so northbound runs at x < 0. */
export const S = 0.35;
export const LANE = 7.1;
export const zOf = (m: number) => -m * S;
export const ZONE = { start: zOf(1000), end: zOf(1300) };
/** Palette follows Winter Hacks: navy ink, brand blue, slate. Only the warned cab gets colour. */
export const PALETTE = { ink: "#0c1a34", blue: "#0d53af", blueLit: "#3d7fe6", slate: "#6b7a90", mist: "#9aa8ba" };
export const CABS = {
  A: { m: 400, x: -LANE, heading: -1, color: PALETTE.blueLit },
  B: { m: 400, x: LANE, heading: 1, color: PALETTE.slate },
  C: { m: 1450, x: -LANE, heading: -1, color: PALETTE.mist },
} as const;
export type CabId = keyof typeof CABS;
export const LAMBDA_POS = new THREE.Vector3(0, 46, zOf(760));
export const SENSOR_POS = new THREE.Vector3(-12.4, 7.2, ZONE.start + 6);

export interface SceneState {
  fogDensity: number;
  veil: number;
  zone: number;
  unknown: number;
  beams: number;
  lambda: number;
  voice: number;
  beacons: number;
  sensor: number;
  sensorVis: number;
}

const NOISE = /* glsl */ `
float hash13(vec3 p){ p = fract(p*0.1031); p += dot(p, p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float vnoise(vec3 p){
  vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(hash13(i),hash13(i+vec3(1,0,0)),f.x), mix(hash13(i+vec3(0,1,0)),hash13(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash13(i+vec3(0,0,1)),hash13(i+vec3(1,0,1)),f.x), mix(hash13(i+vec3(0,1,1)),hash13(i+vec3(1,1,1)),f.x),f.y), f.z);
}
float fbm(vec3 p){ float a=0.5, s=0.0; for(int i=0;i<4;i++){ s+=a*vnoise(p); p=p*2.03+vec3(1.7,9.2,3.1); a*=0.5; } return s; }
`;

const FOG_FN = /* glsl */ `
uniform vec3 uFogColor; uniform float uFogDensity;
vec3 applyFog(vec3 col, vec3 world){
  float d = length(world - cameraPosition);
  float k = uFogDensity*d;
  float f = 1.0 - exp(-k*k);
  return mix(col, uFogColor, clamp(f,0.0,1.0));
}
float fogKeep(vec3 world, float boost){
  float d = length(world - cameraPosition);
  float k = uFogDensity*d*boost;
  return exp(-k*k);
}
`;

/**
 * The fog bank over the affected stretch, raymarched as a post pass so it respects scene depth:
 * trees and trucks inside the bank are fogged by exactly the fog in front of them, with no hard box edges.
 */
class FogBankPass extends Pass {
  quad: FullScreenQuad;
  material: THREE.ShaderMaterial;
  constructor(private camera: THREE.PerspectiveCamera, time: { value: number }, center: THREE.Vector3, half: THREE.Vector3) {
    super();
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        tDepth: { value: null },
        uInvProj: { value: new THREE.Matrix4() },
        uCamWorld: { value: new THREE.Matrix4() },
        uCamPos: { value: new THREE.Vector3() },
        uNear: { value: 0.1 },
        uFar: { value: 1000 },
        uCenter: { value: center },
        uHalf: { value: half },
        uTime: time,
        uTint: { value: new THREE.Color("#f4f8fc") },
        uBlue: { value: new THREE.Color(PALETTE.blueLit) },
        uOn: { value: 0 },
        uUnknown: { value: 0 },
        uLight: { value: 1 },
      },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        #include <packing>
        uniform sampler2D tDiffuse, tDepth; uniform mat4 uInvProj, uCamWorld; uniform vec3 uCamPos, uCenter, uHalf, uTint, uBlue;
        uniform float uNear, uFar, uTime, uOn, uUnknown, uLight;
        varying vec2 vUv;
        ${NOISE}
        // rd components of exactly 0 would give inf - inf = NaN; NaN pixels render black and bloom smears them.
        vec2 box(vec3 ro, vec3 rd){ rd = sign(rd + 1e-12) * max(abs(rd), vec3(1e-5)); vec3 m = 1.0/rd; vec3 n = m*ro; vec3 k = abs(m)*uHalf; vec3 t1 = -n-k, t2 = -n+k;
          return vec2(max(max(t1.x,t1.y),t1.z), min(min(t2.x,t2.y),t2.z)); }
        float dens(vec3 p){
          vec3 q = p - uCenter;
          float edge = smoothstep(uHalf.z, uHalf.z - 34.0, abs(q.z)) * smoothstep(uHalf.x, uHalf.x - 30.0, abs(q.x));
          float h = smoothstep(uHalf.y*2.0, 0.0, p.y); // reaches zero at the top face
          float n = fbm(p*vec3(0.04, 0.085, 0.028) + vec3(uTime*0.04, 0.0, uTime*0.015));
          return max(n - 0.28, 0.0) * 2.2 * edge * h * h;
        }
        void main(){
          vec4 base = texture2D(tDiffuse, vUv);
          vec4 v = uInvProj * vec4(vUv*2.0-1.0, 1.0, 1.0); v /= v.w;
          vec3 vd = normalize(v.xyz);
          vec3 rd = normalize((uCamWorld * vec4(vd, 0.0)).xyz);
          float depth = texture2D(tDepth, vUv).x;
          float vz = perspectiveDepthToViewZ(depth, uNear, uFar);
          float tScene = (-vz) / max(-vd.z, 1e-4);
          vec2 t = box(uCamPos - uCenter, rd);
          t.x = max(t.x, 0.0); t.y = min(t.y, tScene);
          if (t.y <= t.x) { gl_FragColor = base; return; }
          const int STEPS = 32;
          float stepL = (t.y - t.x) / float(STEPS);
          float dither = hash13(vec3(gl_FragCoord.xy, 1.0)); // stable per pixel: no shimmer
          float T = 1.0; vec3 acc = vec3(0.0);
          vec3 tint = mix(uTint, mix(uTint, uBlue, 0.16), uOn);
          tint = mix(tint, vec3(0.78, 0.8, 0.83), uUnknown);
          for (int i = 0; i < STEPS; i++) {
            vec3 p = uCamPos + rd * (t.x + (float(i) + dither) * stepL);
            float d = dens(p) * stepL * 0.1;
            float lit = 0.78 + 0.3*smoothstep(0.0, 18.0, p.y);
            acc += T * d * tint * lit * uLight;
            T *= exp(-d);
            if (T < 0.02) break;
          }
          gl_FragColor = vec4(base.rgb * T + acc, 1.0);
        }`,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.material);
  }
  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
    const u = this.material.uniforms;
    u.tDiffuse.value = readBuffer.texture;
    u.tDepth.value = readBuffer.depthTexture;
    u.uInvProj.value.copy(this.camera.projectionMatrixInverse);
    u.uCamWorld.value.copy(this.camera.matrixWorld);
    u.uCamPos.value.setFromMatrixPosition(this.camera.matrixWorld);
    u.uNear.value = this.camera.near;
    u.uFar.value = this.camera.far;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }
  dispose() {
    this.material.dispose();
    this.quad.dispose();
  }
}

export class World {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  composer: EffectComposer;
  bloom: UnrealBloomPass;
  fogBank: FogBankPass;
  final: ShaderPass;
  clock = new THREE.Clock();
  maskCanvas = document.createElement("canvas");
  maskCtx: CanvasRenderingContext2D;
  maskTex: THREE.CanvasTexture;
  shared = {
    uTime: { value: 0 },
    uFogColor: { value: new THREE.Color("#c3d3e4") },
    uFogDensity: { value: 0.02 },
  };
  fogBase = new THREE.Color("#c3d3e4");
  fogGrey = new THREE.Color("#c4c7cc");
  cabs: Record<CabId, THREE.Group> = {} as Record<CabId, THREE.Group>;
  private roadMat!: THREE.ShaderMaterial;
  private beamMats: THREE.ShaderMaterial[] = [];
  private beacons: THREE.Mesh[] = [];
  private rings: THREE.Mesh[] = [];
  private lambda = new THREE.Group();
  private lambdaMats: THREE.Material[] = [];
  private sensorBeam!: THREE.Mesh;
  private sensorLight!: THREE.Mesh;
  private pixelRatio = 1;
  private voice = 0;
  reduced: boolean;

  constructor(canvas: HTMLCanvasElement, reduced: boolean, mobile: boolean, cameraStations: [number, number][] = []) {
    this.reduced = reduced;
    // alpha: a wiped canvas shows the page's sky behind it, never black.
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: "high-performance" });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.5, 2400);
    this.scene.fog = new THREE.FogExp2(this.shared.uFogColor.value.getHex(), 0.02);
    this.scene.background = this.shared.uFogColor.value;

    this.maskCanvas.width = 256;
    this.maskCanvas.height = 160;
    this.maskCtx = this.maskCanvas.getContext("2d")!;
    this.maskCtx.fillStyle = "#000";
    this.maskCtx.fillRect(0, 0, 256, 160);
    this.maskTex = new THREE.CanvasTexture(this.maskCanvas);

    this.buildSky();
    this.buildRoad();
    this.buildLamps();
    const clear: [number, number, number][] = cameraStations.map(([x, z]) => [x, z, 26]);
    clear.push([SENSOR_POS.x, SENSOR_POS.z, 7]);
    this.scene.add(buildForest(mobile ? 120 : 230, clear).group);
    this.buildCabs();
    this.buildLambda();
    this.buildSensor();

    const hemi = new THREE.HemisphereLight("#e6eef8", "#7d8a99", 1.5);
    const sun = new THREE.DirectionalLight("#fff4e6", 0.9);
    sun.position.set(80, 120, -260);
    this.scene.add(hemi, sun);

    this.composer = new EffectComposer(this.renderer);
    for (const rt of [this.composer.renderTarget1, this.composer.renderTarget2]) {
      rt.depthTexture = new THREE.DepthTexture(rt.width, rt.height);
      rt.depthTexture.type = THREE.UnsignedIntType;
    }
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    const len = ZONE.start - ZONE.end;
    this.fogBank = new FogBankPass(
      this.camera,
      this.shared.uTime,
      new THREE.Vector3(0, 13, (ZONE.start + ZONE.end) / 2),
      new THREE.Vector3(80, 13, len / 2 + 30),
    );
    this.composer.addPass(this.fogBank);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.35, 0.5, 0.92);
    this.composer.addPass(this.bloom);
    this.final = new ShaderPass({
      uniforms: {
        tDiffuse: { value: null },
        tMask: { value: this.maskTex },
        uTime: this.shared.uTime,
        uVeil: { value: 0.8 },
        uUnknown: { value: 0 },
        uAspect: { value: 1 },
        uVeilColor: { value: new THREE.Color("#e8f0f8") },
      },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse, tMask; uniform float uTime, uVeil, uUnknown, uAspect; uniform vec3 uVeilColor;
        varying vec2 vUv;
        ${NOISE}
        void main(){
          vec2 d = vUv - 0.5;
          vec3 c = texture2D(tDiffuse, vUv).rgb;
          float m = texture2D(tMask, vUv).r;
          vec2 q = vUv*vec2(uAspect,1.0);
          float n = fbm(vec3(q*2.0 + vec2(uTime*0.03, uTime*0.008), uTime*0.035));
          float n2 = fbm(vec3(q*5.0 - vec2(uTime*0.04, 0.0), 3.0 + uTime*0.025));
          float veil = uVeil * clamp(smoothstep(0.15, 0.85, n*0.95 + 0.3) * (0.85 + 0.3*n2), 0.0, 1.0);
          veil *= 1.0 - m*0.95;
          c = mix(c, uVeilColor*(0.9 + 0.12*n), veil*0.9);
          float l = dot(c, vec3(0.2126,0.7152,0.0722));
          c = mix(c, vec3(l)*vec3(0.97,0.99,1.02), uUnknown*0.85);
          c *= mix(1.0, smoothstep(1.3, 0.35, length(d*vec2(1.1,1.0))), 0.28);
          gl_FragColor = vec4(max(c, 0.0), 1.0);
        }`,
    });
    this.composer.addPass(this.final);
    this.composer.addPass(new OutputPass());
  }

  private fogUniforms() {
    return { uFogColor: this.shared.uFogColor, uFogDensity: this.shared.uFogDensity, uTime: this.shared.uTime };
  }

  private buildSky() {
    const geo = new THREE.SphereGeometry(1800, 32, 16);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: { ...this.fogUniforms(), uZenith: { value: new THREE.Color("#8fbbe6") }, uSun: { value: new THREE.Color("#fff6ea") } },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uFogColor, uZenith, uSun; uniform float uFogDensity;
        varying vec3 vDir;
        void main(){
          float h = vDir.y;
          vec3 col = mix(uFogColor, uZenith, smoothstep(0.04, 0.7, h));
          vec3 sd = normalize(vec3(0.4, 0.12, -1.0));
          float g = pow(max(dot(normalize(vDir), sd), 0.0), 14.0);
          col = mix(col, uSun, g * 0.6);
          col = mix(col, uFogColor, clamp(uFogDensity*26.0, 0.0, 1.0) * 0.85);
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    const sky = new THREE.Mesh(geo, mat);
    sky.frustumCulled = false;
    sky.onBeforeRender = (_r, _s, cam) => sky.position.copy(cam.position);
    this.scene.add(sky);
  }

  private buildRoad() {
    const geo = new THREE.PlaneGeometry(3200, 3200, 1, 1);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, 0, -400);
    const cabPos = Object.values(CABS).map((c) => new THREE.Vector3(c.x, 0, zOf(c.m)));
    const cabDir = Object.values(CABS).map((c) => new THREE.Vector3(0, 0, c.heading));
    this.roadMat = new THREE.ShaderMaterial({
      uniforms: {
        ...this.fogUniforms(),
        uCabPos: { value: cabPos },
        uCabDir: { value: cabDir },
        uZoneStart: { value: ZONE.start },
        uZoneEnd: { value: ZONE.end },
        uZoneOn: { value: 0 },
        uUnknown: { value: 0 },
        uBlue: { value: new THREE.Color(PALETTE.blue) },
      },
      vertexShader: `varying vec3 vWorld; void main(){ vec4 w = modelMatrix*vec4(position,1.0); vWorld = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uCabPos[3]; uniform vec3 uCabDir[3]; uniform float uZoneStart, uZoneEnd, uZoneOn, uUnknown, uTime; uniform vec3 uBlue;
        varying vec3 vWorld;
        ${NOISE}
        ${FOG_FN}
        float line(float x, float c, float w){ float aa = fwidth(x)*1.5; return 1.0 - smoothstep(w*0.5, w*0.5 + aa, abs(x - c)); }
        void main(){
          vec2 p = vWorld.xz; float ax = abs(p.x);
          float n = fbm(vec3(p*0.12, 0.0)); float n2 = fbm(vec3(p*0.9, 4.0)); float grit = vnoise(vec3(p*9.0, 2.0));
          float road = step(1.25, ax) * (1.0 - step(10.4, ax));
          float shoulder = step(10.4, ax) * (1.0 - step(12.6, ax));
          // Frosted fields: pale, patchy hoarfrost over dry grass.
          vec3 grass = vec3(0.30, 0.33, 0.27);
          vec3 frost = vec3(0.82, 0.86, 0.9);
          vec3 ground = mix(grass, frost, smoothstep(0.35, 0.65, n*0.8 + n2*0.4)) * (0.88 + 0.2*grit);
          vec3 asphalt = vec3(0.10, 0.105, 0.115) * (0.8 + 0.3*n2 + 0.15*grit);
          vec3 col = ground;
          col = mix(col, mix(asphalt*1.4, frost*0.7, 0.35), shoulder);
          col = mix(col, asphalt, road);
          col = mix(col, mix(grass*0.9, frost, 0.5), 1.0 - step(1.25, ax));
          float dash = step(0.45, fract(p.y / 4.2));
          float wear = 0.8 + 0.2*vnoise(vec3(p*1.5, 5.0));
          col = mix(col, vec3(0.86, 0.72, 0.32)*wear, line(ax, 1.55, 0.14));
          col = mix(col, vec3(0.92)*wear, line(ax, 10.05, 0.14));
          col = mix(col, vec3(0.92)*wear, line(ax, 5.3, 0.12) * dash);
          float inZ = step(uZoneEnd, p.y) * step(p.y, uZoneStart);
          float nb = step(p.x, -1.25) * step(-10.4, p.x);
          float hatch = step(0.6, fract((p.x - p.y) * 0.22));
          vec3 zc = mix(uBlue, vec3(0.45), uUnknown);
          col = mix(col, zc, uZoneOn * inZ * nb * hatch * 0.55);
          float bars = (line(p.y, uZoneStart, 0.6) + line(p.y, uZoneEnd, 0.6)) * nb;
          col = mix(col, zc, clamp(bars, 0.0, 1.0) * uZoneOn);
          // Daylight under fog, plus headlight pools.
          vec3 light = vec3(0.98, 1.0, 1.05);
          for (int i = 0; i < 3; i++) {
            vec2 rel = p - uCabPos[i].xz;
            float along = dot(rel, uCabDir[i].xz);
            float side = dot(rel, vec2(-uCabDir[i].z, uCabDir[i].x));
            float spread = 0.9 + max(along, 0.0)*0.22;
            float beam = step(4.4, along) * exp(-side*side/(2.0*spread*spread)) * smoothstep(4.4, 7.0, along) * exp(-max(along-4.4,0.0)/22.0);
            light += vec3(1.0, 0.95, 0.85) * beam * 1.2;
            // contact shadow under each truck
            float under = smoothstep(5.8, 3.6, abs(along - 0.2)) * smoothstep(2.2, 1.2, abs(side));
            light *= 1.0 - under*0.55;
          }
          col *= light;
          gl_FragColor = vec4(applyFog(col, vWorld), 1.0);
        }`,
    });
    this.scene.add(new THREE.Mesh(geo, this.roadMat));

    const railMat = new THREE.MeshStandardMaterial({ color: "#a7b0ba", metalness: 0.7, roughness: 0.35 });
    const postMat = new THREE.MeshStandardMaterial({ color: "#6d7580", roughness: 0.6 });
    for (const sx of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.34, 1100), railMat);
      rail.position.set(sx * 10.9, 0.72, -440);
      this.scene.add(rail);
      const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.14, 0.8, 0.14), postMat, 280);
      const m = new THREE.Matrix4();
      for (let i = 0; i < 280; i++) posts.setMatrixAt(i, m.makeTranslation(sx * 10.95, 0.4, 100 - i * 4));
      this.scene.add(posts);
    }
    const med = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.55, 1100), new THREE.MeshStandardMaterial({ color: "#8a929b", roughness: 0.9 }));
    med.position.set(0, 0.27, -440);
    this.scene.add(med);
  }

  private coneMaterial(color: string, strength: number, len: number) {
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: { ...this.fogUniforms(), uColor: { value: new THREE.Color(color) }, uStrength: { value: strength }, uLen: { value: len } },
      vertexShader: /* glsl */ `
        varying float vT; varying vec3 vWorld; varying vec3 vN;
        uniform float uLen;
        void main(){
          vec4 local = vec4(position, 1.0);
          vec3 nrm = normal;
          #ifdef USE_INSTANCING
            local = instanceMatrix * local;
            nrm = mat3(instanceMatrix) * nrm;
          #endif
          vT = clamp(-position.y / uLen, 0.0, 1.0);
          vec4 w = modelMatrix * local; vWorld = w.xyz;
          vN = normalize(mat3(modelMatrix) * nrm);
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; uniform float uStrength;
        varying float vT; varying vec3 vWorld; varying vec3 vN;
        ${FOG_FN}
        void main(){
          vec3 v = normalize(cameraPosition - vWorld);
          // pow() of a negative base is NaN on the GPU, and bloom spreads one NaN pixel over the whole frame
          // (that was the black flash). Interpolated vT can land a hair above 1, so clamp every base.
          float t = clamp(vT, 0.0, 1.0);
          float edge = pow(clamp(abs(dot(normalize(vN), v)), 0.0, 1.0), 1.6);
          float fall = pow(1.0 - t, 1.8) * smoothstep(0.0, 0.06, t);
          float a = edge * fall * uStrength * fogKeep(vWorld, 0.55);
          gl_FragColor = vec4(uColor * a, 1.0);
        }`,
    });
  }

  private glowMaterial(size: number) {
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { ...this.fogUniforms(), uSize: { value: size }, uPR: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute vec3 color; attribute float scale;
        uniform float uSize, uPR; varying vec3 vColor; varying vec3 vWorld;
        void main(){
          vColor = color;
          vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz;
          vec4 mv = viewMatrix * w;
          gl_PointSize = clamp(uSize * scale * uPR * (260.0 / -mv.z), 1.5, 180.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vColor; varying vec3 vWorld;
        ${FOG_FN}
        void main(){
          float d = length(gl_PointCoord - 0.5);
          float a = exp(-d*d*22.0) + 0.6*exp(-d*d*90.0);
          gl_FragColor = vec4(vColor * a * fogKeep(vWorld, 0.45), 1.0);
        }`,
    });
  }

  private buildLamps() {
    const spacing = 14;
    const zs: number[] = [];
    for (let z = 40; z > -880; z -= spacing) zs.push(z);
    const pole = new THREE.CylinderGeometry(0.12, 0.18, 11, 8);
    pole.translate(0, 5.5, 0);
    const arm = new THREE.BoxGeometry(9.2, 0.14, 0.14);
    arm.translate(0, 10.9, 0);
    const head = new THREE.BoxGeometry(0.9, 0.18, 0.4);
    const metal = new THREE.MeshStandardMaterial({ color: "#59626d", roughness: 0.5, metalness: 0.6 });
    const poles = new THREE.InstancedMesh(pole, metal, zs.length);
    const arms = new THREE.InstancedMesh(arm, metal, zs.length);
    const heads = new THREE.InstancedMesh(head, metal, zs.length * 2);
    const coneGeo = new THREE.ConeGeometry(5.2, 10.8, 28, 1, true);
    coneGeo.translate(0, -5.4, 0);
    const cones = new THREE.InstancedMesh(coneGeo, this.coneMaterial("#dfe9ff", 0.06, 10.8), zs.length * 2);
    const m = new THREE.Matrix4();
    const glowPos: number[] = [], glowCol: number[] = [], glowScale: number[] = [];
    zs.forEach((z, i) => {
      m.makeTranslation(0, 0, z);
      poles.setMatrixAt(i, m);
      arms.setMatrixAt(i, m);
      [-4.4, 4.4].forEach((x, j) => {
        m.makeTranslation(x, 10.8, z);
        cones.setMatrixAt(i * 2 + j, m);
        heads.setMatrixAt(i * 2 + j, m.makeTranslation(x, 10.88, z));
        glowPos.push(x, 10.72, z);
        glowCol.push(0.95, 0.97, 1.0);
        glowScale.push(0.7);
      });
    });
    this.scene.add(poles, arms, heads, cones);
    for (let z = 40; z > -880; z -= 9) {
      for (const x of [-10.85, 10.85]) { glowPos.push(x, 0.85, z + 2); glowCol.push(1.0, 0.3, 0.15); glowScale.push(0.08); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(glowPos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(glowCol, 3));
    g.setAttribute("scale", new THREE.Float32BufferAttribute(glowScale, 1));
    const glows = new THREE.Points(g, this.glowMaterial(9));
    glows.frustumCulled = false;
    this.scene.add(glows);
  }

  private makeTruck(color: string, accent: boolean) {
    const g = new THREE.Group();
    const container = new THREE.MeshStandardMaterial({ color: "#d4dae2", roughness: 0.6, metalness: 0.15 });
    const cabMat = new THREE.MeshStandardMaterial({ color: "#1d2b47", roughness: 0.35, metalness: 0.45 });
    const glass = new THREE.MeshStandardMaterial({ color: "#0a1220", roughness: 0.05, metalness: 0.9 });
    const tyre = new THREE.MeshStandardMaterial({ color: "#141518", roughness: 0.9 });
    const chassis = new THREE.MeshStandardMaterial({ color: "#2a2f36", roughness: 0.8 });
    const stripeMat = new THREE.MeshStandardMaterial({ color, emissive: new THREE.Color(color), emissiveIntensity: accent ? 0.9 : 0.15, roughness: 0.4 });
    const box = new THREE.Mesh(new THREE.BoxGeometry(2.5, 2.9, 6.8), container);
    box.position.set(0, 2.15, 1.3);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.35, 9.0), chassis);
    frame.position.set(0, 0.62, 0.2);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(2.45, 2.4, 2.3), cabMat);
    cab.position.set(0, 1.85, -3.25);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.35, 1.6), cabMat);
    roof.position.set(0, 3.2, -3.05);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.95), glass);
    screen.position.set(0, 2.4, -4.41);
    screen.rotation.y = Math.PI;
    const grille = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.6, 0.06), chassis);
    grille.position.set(0, 1.15, -4.42);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.54, 0.28, 6.84), stripeMat);
    stripe.position.set(0, 1.25, 1.3);
    g.add(box, frame, cab, roof, screen, grille, stripe);
    const wheel = new THREE.CylinderGeometry(0.52, 0.52, 0.42, 16);
    wheel.rotateZ(Math.PI / 2);
    for (const z of [-3.3, 2.6, 3.9]) for (const x of [-1.15, 1.15]) {
      const w = new THREE.Mesh(wheel, tyre);
      w.position.set(x, 0.52, z);
      g.add(w);
    }
    const pos: number[] = [], col: number[] = [], sc: number[] = [];
    const add = (x: number, y: number, z: number, c: THREE.Color, k: number) => { pos.push(x, y, z); col.push(c.r, c.g, c.b); sc.push(k); };
    const head = new THREE.Color(1.0, 0.96, 0.88), tail = new THREE.Color(1, 0.12, 0.06);
    add(-0.85, 1.0, -4.45, head, 0.5); add(0.85, 1.0, -4.45, head, 0.5);
    add(-1.0, 0.95, 4.75, tail, 0.3); add(1.0, 0.95, 4.75, tail, 0.3);
    const gg = new THREE.BufferGeometry();
    gg.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    gg.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    gg.setAttribute("scale", new THREE.Float32BufferAttribute(sc, 1));
    const lights = new THREE.Points(gg, this.glowMaterial(9));
    lights.frustumCulled = false;
    g.add(lights);
    const beamGeo = new THREE.ConeGeometry(3.6, 30, 24, 1, true);
    beamGeo.translate(0, -15, 0);
    const beamMat = this.coneMaterial("#fff3dc", 0.1, 30);
    for (const x of [-0.85, 0.85]) {
      const b = new THREE.Mesh(beamGeo, beamMat);
      b.position.set(x, 1.0, -4.5);
      b.rotation.x = -Math.PI / 2 + 0.04;
      g.add(b);
    }
    return g;
  }

  private buildCabs() {
    (Object.keys(CABS) as CabId[]).forEach((id) => {
      const c = CABS[id];
      const t = this.makeTruck(c.color, id === "A");
      t.position.set(c.x, 0, zOf(c.m));
      if (c.heading > 0) t.rotation.y = Math.PI;
      this.cabs[id] = t;
      this.scene.add(t);
      const pillar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.45, 0.45, 60, 12, 1, true),
        new THREE.ShaderMaterial({
          transparent: true, depthWrite: false, side: THREE.DoubleSide,
          uniforms: { uColor: { value: new THREE.Color(c.color) }, uFade: { value: 0 }, uTime: this.shared.uTime },
          vertexShader: `varying float vY; void main(){ vY = position.y/60.0 + 0.5; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
          fragmentShader: `uniform vec3 uColor; uniform float uFade; varying float vY;
            void main(){ float y = 1.0 - clamp(vY, 0.0, 1.0); float a = y * y * uFade * 0.75; gl_FragColor = vec4(uColor, a); }`,
        }),
      );
      pillar.position.set(c.x, 34, zOf(c.m));
      this.beacons.push(pillar);
      this.scene.add(pillar);
    });
    // Warning pulse around Cab A: three small rings that stay near the truck.
    const ringGeo = new THREE.RingGeometry(0.9, 1.0, 64);
    ringGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 3; i++) {
      const r = new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({ color: PALETTE.blueLit, transparent: true, opacity: 0, depthWrite: false, fog: false }),
      );
      r.position.set(CABS.A.x, 0.06, zOf(CABS.A.m) - 0.5);
      r.renderOrder = 3;
      this.rings.push(r);
      this.scene.add(r);
    }
  }

  private buildLambda() {
    const blue = new THREE.Color(PALETTE.blue);
    const ringMat = new THREE.MeshBasicMaterial({ color: blue, transparent: true, depthWrite: false, fog: false });
    const ringMat2 = new THREE.MeshBasicMaterial({ color: new THREE.Color(PALETTE.blueLit), transparent: true, depthWrite: false, fog: false });
    const coreMat = new THREE.MeshBasicMaterial({ color: blue, wireframe: true, transparent: true, depthWrite: false, fog: false });
    const r1 = new THREE.Mesh(new THREE.TorusGeometry(6, 0.12, 8, 96), ringMat);
    const r2 = new THREE.Mesh(new THREE.TorusGeometry(4.6, 0.07, 8, 96), ringMat2);
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(2.1, 1), coreMat);
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const x = c.getContext("2d")!;
    x.fillStyle = PALETTE.ink;
    x.font = "700 190px Georgia, serif";
    x.textAlign = "center";
    x.textBaseline = "middle";
    x.fillText("λ", 128, 140);
    const spriteMat = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, fog: false });
    const sprite = new THREE.Sprite(spriteMat);
    sprite.scale.set(5.2, 5.2, 1);
    r1.userData.spin = 0.35;
    r2.userData.spin = -0.6;
    this.lambdaMats = [ringMat, ringMat2, coreMat, spriteMat];
    this.lambda.add(r1, r2, core, sprite);
    this.lambda.position.copy(LAMBDA_POS);
    this.scene.add(this.lambda);

    (Object.keys(CABS) as CabId[]).forEach((id) => {
      const cab = CABS[id];
      const end = new THREE.Vector3(cab.x, 4.6, zOf(cab.m));
      const mid = LAMBDA_POS.clone().lerp(end, 0.5);
      mid.y += 18;
      const curve = new THREE.QuadraticBezierCurve3(LAMBDA_POS.clone(), mid, end);
      const mat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false,
        uniforms: { uColor: { value: new THREE.Color(cab.color) }, uReveal: { value: 0 }, uFade: { value: 1 }, uTime: this.shared.uTime, uWarn: { value: id === "A" ? 1 : 0 } },
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor; uniform float uReveal, uTime, uWarn, uFade; varying vec2 vUv;
          void main(){
            float a = vUv.x;
            if (a > uReveal) discard;
            // Suppressed verdicts are dashed: the decision reached the cab, but no warning plays.
            float dash = mix(step(0.45, fract(a*34.0)), 1.0, uWarn);
            if (dash < 0.5) discard;
            float pulse = pow(fract(a*5.0 - uTime*0.9), 8.0) * uWarn;
            vec3 col = mix(uColor, vec3(1.0), pulse*0.7);
            gl_FragColor = vec4(col, (0.75 + 0.25*pulse) * uFade);
          }`,
      });
      this.beamMats.push(mat);
      this.scene.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 120, id === "A" ? 0.22 : 0.14, 8, false), mat));
    });
  }

  private buildSensor() {
    const metal = new THREE.MeshStandardMaterial({ color: "#5d6672", roughness: 0.5, metalness: 0.5 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 7.2, 8), metal);
    pole.position.set(SENSOR_POS.x, 3.6, SENSOR_POS.z);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.55, 0.9), new THREE.MeshStandardMaterial({ color: "#e3e8ee", roughness: 0.4 }));
    head.position.copy(SENSOR_POS);
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.9, 1.4), new THREE.MeshStandardMaterial({ color: "#1d2b47", roughness: 0.3, metalness: 0.5 }));
    panel.position.copy(SENSOR_POS).add(new THREE.Vector3(-0.3, -1.2, 0));
    this.sensorLight = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), new THREE.MeshBasicMaterial({ color: PALETTE.blueLit, fog: false }));
    this.sensorLight.position.copy(SENSOR_POS).add(new THREE.Vector3(0.5, 0.1, 0));
    const beamGeo = new THREE.CylinderGeometry(0.12, 0.12, 1, 8, 1, true);
    beamGeo.rotateX(Math.PI / 2);
    beamGeo.translate(0, 0, -0.5);
    this.sensorBeam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: PALETTE.blueLit, transparent: true, opacity: 0, depthWrite: false, fog: false }));
    this.sensorBeam.position.copy(SENSOR_POS).add(new THREE.Vector3(1.2, -0.4, 0));
    this.sensorBeam.rotation.y = -0.06;
    this.scene.add(pole, head, panel, this.sensorLight, this.sensorBeam);
  }

  wipe(x: number, y: number, strength = 1) {
    const ctx = this.maskCtx, w = this.maskCanvas.width, h = this.maskCanvas.height;
    const r = w * 0.13;
    const g = ctx.createRadialGradient(x * w, y * h, 0, x * w, y * h, r);
    g.addColorStop(0, `rgba(255,255,255,${0.5 * strength})`);
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x * w, y * h, r, 0, Math.PI * 2);
    ctx.fill();
  }

  resize(w: number, h: number, quality: number) {
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, quality);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(this.pixelRatio);
    this.composer.setSize(w, h);
    this.bloom.resolution.set(w * 0.5, h * 0.5);
    this.camera.aspect = w / h;
    this.camera.fov = w / h < 0.8 ? 58 : 42;
    this.camera.updateProjectionMatrix();
    this.final.uniforms.uAspect.value = w / h;
    this.scene.traverse((o) => {
      const m = (o as THREE.Points).material as THREE.ShaderMaterial | undefined;
      if (m && "uniforms" in m && m.uniforms?.uPR) m.uniforms.uPR.value = this.pixelRatio;
    });
  }

  apply(s: SceneState) {
    const sh = this.shared;
    sh.uFogDensity.value = s.fogDensity;
    sh.uFogColor.value.copy(this.fogBase).lerp(this.fogGrey, s.unknown);
    (this.scene.fog as THREE.FogExp2).density = s.fogDensity;
    (this.scene.fog as THREE.FogExp2).color.copy(sh.uFogColor.value);
    this.final.uniforms.uVeil.value = s.veil;
    this.final.uniforms.uUnknown.value = s.unknown;
    const fb = this.fogBank.material.uniforms;
    fb.uOn.value = s.zone;
    fb.uUnknown.value = s.unknown;
    this.roadMat.uniforms.uZoneOn.value = s.zone;
    this.roadMat.uniforms.uUnknown.value = s.unknown;
    this.beamMats.forEach((m) => {
      m.uniforms.uReveal.value = s.beams;
      m.uniforms.uFade.value = s.beacons * (1 - s.unknown * 0.6);
    });
    this.beacons.forEach((b) => ((b.material as THREE.ShaderMaterial).uniforms.uFade.value = s.beacons * (1 - s.unknown * 0.6)));
    this.lambda.visible = s.lambda > 0.01;
    this.lambda.scale.setScalar(0.6 + 0.4 * s.lambda);
    this.lambdaMats.forEach((m) => (m.opacity = s.lambda * (1 - s.unknown * 0.6)));
    const vis = THREE.MathUtils.clamp(s.sensorVis, 50, 900);
    this.sensorBeam.scale.set(1, 1, vis * S);
    (this.sensorBeam.material as THREE.MeshBasicMaterial).opacity = s.sensor * 0.85;
    this.voice = s.voice;
  }

  render(cam: { pos: THREE.Vector3; look: THREE.Vector3 }) {
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const t = (this.shared.uTime.value += this.reduced ? 0 : dt);
    this.camera.position.copy(cam.pos);
    this.camera.lookAt(cam.look);
    this.camera.updateMatrixWorld();

    const ctx = this.maskCtx;
    ctx.fillStyle = "rgba(0,0,0,0.018)";
    ctx.fillRect(0, 0, this.maskCanvas.width, this.maskCanvas.height);
    this.maskTex.needsUpdate = true;

    this.lambda.children.forEach((c) => {
      if (c.userData.spin) { c.rotation.x = 1.2 + Math.sin(t * 0.3) * 0.2; c.rotation.z += dt * c.userData.spin; }
      else if (c instanceof THREE.Mesh) c.rotation.y += dt * 0.4;
    });
    this.sensorLight.visible = Math.sin(t * 6) > -0.3;
    this.rings.forEach((r, i) => {
      const k = (t * 0.45 + i / 3) % 1;
      r.scale.setScalar(2.6 + k * 7.5); // stays within ~10 m of the cab
      (r.material as THREE.MeshBasicMaterial).opacity = this.voice * (1 - k) * 0.85;
      r.visible = this.voice > 0.01;
    });
    this.composer.render(dt);
  }

  dispose() {
    this.renderer.dispose();
    this.composer.dispose();
  }
}
