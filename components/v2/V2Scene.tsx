"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import WebGLBoundary from "./WebGLBoundary";

type Quality = "high" | "medium" | "low";

// Long enough for the loader's entrance tween to finish before WebGL start-up.
const PREWARM_DELAY_MS = 1600;

const vertexShader = /* glsl */ `
uniform float uTime;
uniform float uScroll;
uniform float uVelocity;
uniform vec2 uPointer;
uniform vec2 uPointerMotion;
uniform float uEntrance;
uniform float uIntro;
uniform float uIntroProgress;

varying vec2 vUv;
varying float vDepth;
varying float vFold;
varying float vPointer;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = p * 2.03 + 11.7;
    a *= 0.5;
  }
  return v;
}

void main() {
  vUv = uv;
  vec3 p = position;

  float t = uTime;
  float scroll = uScroll;
  float speed = clamp(abs(uVelocity), 0.0, 1.0);

  float slowT = t * 0.62;
  float fastT = t * 1.15;

  // Always-on travelling cloth waves. The dominant energy travels left -> right
  // along a curved rising diagonal ( / ), rather than vertically through the page.
  vec2 waveP = p.xy;
  float curveA = sin(p.y * 0.58 + t * 0.24) * 0.42;
  float curveB = sin(p.y * 1.06 - t * 0.17) * 0.16;
  waveP.x += curveA + curveB;
  waveP.y += sin(p.x * 0.24 - t * 0.16) * 0.10;

  float diagonalA = waveP.x * 0.78 - waveP.y * 0.38;
  float diagonalB = waveP.x * 0.52 - waveP.y * 0.24;

  float longWave =
    sin(diagonalA - t * 0.78) * 0.20 +
    sin(diagonalB - t * 0.61 + sin(waveP.y * 0.82 + t * 0.19) * 0.58) * 0.15 +
    sin(waveP.x * 0.34 - waveP.y * 0.15 - t * 0.49) * 0.11;

  float crossWave =
    sin(waveP.x * 1.22 - waveP.y * 0.52 - t * 0.90) * 0.055 +
    cos(waveP.x * 0.92 - waveP.y * 0.30 - t * 0.72) * 0.042;

  float field =
    longWave +
    crossWave +
    sin(p.x * 0.58 - p.y * 0.22 - slowT * 0.56 + scroll * 3.4) * 0.070 +
    sin(p.x * 0.31 - p.y * 0.12 - slowT * 0.42 + scroll * 1.8) * 0.052;

  float grain = (fbm(p.xy * 0.42 + vec2(t * 0.035, -t * 0.028)) - 0.5) * 0.13;
  float breathing =
    sin(t * 0.46 + p.y * 0.20) * 0.045 +
    cos(t * 0.34 - p.x * 0.16) * 0.034;

  float chapterWave =
    sin(p.y * 1.4 + scroll * 9.0 + fastT * 0.42) * 0.045 * smoothstep(0.12, 0.72, scroll) +
    cos(p.x * 1.1 - scroll * 7.0 - fastT * 0.26) * 0.038 * smoothstep(0.42, 0.96, scroll);

  float introBreath =
    sin(p.y * 0.74 + t * 0.34) * 0.145 +
    cos(p.x * 0.53 - t * 0.27) * 0.105 +
    sin((p.x + p.y) * 0.31 + t * 0.19) * 0.07;
  float introLift = exp(-distance(uv, vec2(0.5, 0.48)) * 3.2) * 0.17;
  float introSettle = 1.0 - smoothstep(0.72, 1.0, uIntroProgress) * 0.26;

  vec2 fromPointer = uv - uPointer;
  float d = length(fromPointer);
  float influence = exp(-d * 4.0);
  float pointerSpeed = clamp(length(uPointerMotion) * 9.0, 0.0, 1.0);
  vec2 dir = pointerSpeed > 0.001 ? normalize(uPointerMotion) : vec2(1.0, 0.0);
  vec2 tangent = vec2(-dir.y, dir.x);

  float ring = sin(d * 40.0 - t * 7.5 + dot(fromPointer, dir) * 18.0);
  float vortex = dot(normalize(fromPointer + vec2(0.0001)), tangent);

  float pointerDepth =
    influence * 0.20 +
    ring * influence * pointerSpeed * 0.13 +
    vortex * influence * pointerSpeed * 0.08;

  p.z += (field + grain + breathing + chapterWave + pointerDepth) * mix(0.52, 1.0, uEntrance);
  p.z += (introBreath + introLift) * uIntro * introSettle;
  p.z += sin(p.y * 1.8 + t * 2.8) * speed * 0.09;
  p.x += sin(p.y * 0.58 + t * 0.16) * 0.032 * uIntro;

  p.xy += tangent * ring * influence * pointerSpeed * 0.065;
  p.xy += dir * influence * pointerSpeed * 0.040;

  float edgeCurl = smoothstep(0.52, 1.0, abs(uv.x - 0.5) * 2.0);
  p.z += edgeCurl * sin(t * 0.30 + uv.y * 4.0) * 0.045;

  // Broad crests roll left -> right in the same curved / direction at idle.
  float rollingLift =
    sin(
      uv.x * 5.4 -
      uv.y * 2.05 -
      t * 0.72 +
      sin(uv.y * 3.1 + t * 0.20) * 0.82
    ) * 0.052 +
    sin(
      uv.x * 3.15 -
      uv.y * 1.12 -
      t * 0.54 +
      cos(uv.y * 2.2 - t * 0.16) * 0.54
    ) * 0.037;
  p.z += rollingLift;

  vDepth = p.z;
  vFold = field + grain;
  vPointer = influence * (0.4 + pointerSpeed * 0.6);

  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;

const fragmentShader = /* glsl */ `
uniform float uTime;
uniform float uScroll;
uniform float uDark;
uniform vec2 uPointer;
uniform vec2 uPointerMotion;
uniform float uIntro;
uniform float uIntroProgress;

varying vec2 vUv;
varying float vDepth;
varying float vFold;
varying float vPointer;

void main() {
  float scroll = uScroll;

  vec3 ivory = vec3(0.945, 0.925, 0.885);
  vec3 pearl = vec3(0.78, 0.80, 0.77);
  vec3 graphite = vec3(0.075, 0.090, 0.092);
  vec3 ink = vec3(0.025, 0.035, 0.036);

  float darkBand = uDark;
  vec3 base = mix(ivory, pearl, smoothstep(0.08, 0.48, scroll));
  base = mix(base, graphite, darkBand * 0.92);
  base = mix(base, ivory, smoothstep(0.84, 1.0, scroll) * (1.0 - darkBand));

  // The velvet nap flows mostly left -> right and bends upward in a soft / curve.
  vec2 windUv = vUv;
  float windCurve =
    sin(vUv.y * 5.0 - uTime * 0.42) * 0.018 +
    sin(vUv.y * 2.3 + uTime * 0.19) * 0.010;
  windUv.x += uTime * 0.018 + windCurve;
  windUv.y += sin(vUv.x * 3.2 - uTime * 0.31) * 0.005;

  float velvetA =
    0.5 + 0.5 * sin(
      windUv.y * 610.0 -
      windUv.x * 34.0 +
      sin(windUv.y * 12.0 - uTime * 0.26) * 0.90
    );
  float velvetB =
    0.5 + 0.5 * sin(
      windUv.y * 180.0 -
      windUv.x * 24.0 +
      uTime * 0.46
    );
  float nap = (velvetA - 0.5) * 0.009 + (velvetB - 0.5) * 0.007;

  // A broad satin-like highlight crosses the fabric from left -> right.
  // It resets only while fully off-screen, avoiding a random white flash in the middle.
  float lightTravel = fract(uTime * 0.060);
  float sweep = mix(-0.34, 1.34, lightTravel);
  float sheenAxis =
    windUv.x -
    windUv.y * 0.32 +
    sin(windUv.y * 4.2 - uTime * 0.24) * 0.045;
  float sheenCore = exp(-pow(sheenAxis - sweep, 2.0) * 9.0);
  float sheenHalo = exp(-pow(sheenAxis - sweep, 2.0) * 3.2);
  float sheen = sheenCore * 0.56 + sheenHalo * 0.20;

  vec2 pm = uPointerMotion;
  float pSpeed = clamp(length(pm) * 9.0, 0.0, 1.0);
  vec2 pDir = pSpeed > 0.001 ? normalize(pm) : vec2(1.0, 0.0);
  vec2 fromP = vUv - uPointer;
  float wake = exp(-abs(dot(fromP, vec2(-pDir.y, pDir.x))) * 14.0)
    * exp(-max(dot(fromP, pDir), 0.0) * 4.0)
    * pSpeed;

  float shade = 0.79 + vDepth * 0.34 + vFold * 0.10;
  vec3 color = base * shade;
  color += nap;
  color += sheen * mix(0.085, 0.046, darkBand);
  color += vPointer * mix(vec3(0.10), vec3(0.035), darkBand);
  color += wake * mix(vec3(0.11), vec3(0.055), darkBand);

  float vignette = smoothstep(0.92, 0.28, distance(vUv, vec2(0.5)));
  color *= mix(0.88, 1.05, vignette);

  vec3 loaderIvory = vec3(0.93, 0.905, 0.855);
  vec3 loaderShadow = vec3(0.055, 0.066, 0.065);
  float loaderCenter = 1.0 - smoothstep(0.08, 0.72, distance(vUv, vec2(0.5, 0.48)));
  float loaderFold = 0.5 + 0.5 * sin(vUv.y * 7.0 + vUv.x * 2.1 + uTime * 0.27);
  float loaderLight = clamp(
    0.18 + loaderCenter * 0.76 + loaderFold * 0.12 + vDepth * 0.48 + sheen * 0.16,
    0.0,
    1.0
  );
  vec3 loaderColor = mix(loaderShadow, loaderIvory, loaderLight);
  float loaderEdge = smoothstep(0.30, 0.82, distance(vUv, vec2(0.5)));
  loaderColor = mix(loaderColor, loaderShadow, loaderEdge * 0.62);

  float sweepPosition = mix(-0.18, 1.18, smoothstep(0.0, 1.0, uIntroProgress));
  float loaderSweep = exp(-pow((vUv.x * 0.78 + vUv.y * 0.22) - sweepPosition, 2.0) * 13.0);
  loaderColor += loaderSweep * vec3(0.11, 0.105, 0.09);
  loaderColor += nap * 0.85;

  color = mix(color, loaderColor, uIntro);

  gl_FragColor = vec4(mix(color, ink, darkBand * 0.06 * (1.0 - uIntro)), 0.985);
}
`;

const mobileVertexShader = /* glsl */ `
uniform float uTime;
uniform float uScroll;
uniform float uVelocity;
uniform float uEntrance;
uniform float uIntro;

varying vec2 vUv;
varying float vDepth;
varying float vFold;
varying float vPointer;

void main() {
  vUv = uv;
  vec3 p = position;

  float t = uTime;
  float scroll = uScroll;
  float speed = clamp(abs(uVelocity), 0.0, 1.0);

  float waveA =
    sin(p.x * 0.62 - p.y * 0.28 - t * 0.62 + scroll * 2.4) * 0.18;
  float waveB =
    sin(p.x * 0.34 - p.y * 0.16 - t * 0.43 + scroll * 1.35) * 0.105;
  float waveC =
    sin(p.x * 1.05 - p.y * 0.46 - t * 0.74) * 0.038;
  float breathing =
    sin(t * 0.38 + p.y * 0.22) * 0.038 +
    cos(t * 0.27 - p.x * 0.14) * 0.026;

  float introBreath =
    (sin(p.y * 0.66 + t * 0.30) * 0.11 +
     cos(p.x * 0.48 - t * 0.23) * 0.075) * uIntro;

  float field = waveA + waveB + waveC + breathing;

  p.z += field * mix(0.58, 1.0, uEntrance);
  p.z += introBreath;
  p.z += sin(p.y * 1.55 + t * 2.25) * speed * 0.055;
  p.x += sin(p.y * 0.50 + t * 0.14) * 0.020 * uIntro;

  float edgeCurl = smoothstep(0.58, 1.0, abs(uv.x - 0.5) * 2.0);
  p.z += edgeCurl * sin(t * 0.26 + uv.y * 3.5) * 0.032;

  vDepth = p.z;
  vFold = field;
  vPointer = 0.0;

  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;

const mobileFragmentShader = /* glsl */ `
uniform float uTime;
uniform float uScroll;
uniform float uDark;
uniform float uIntro;
uniform float uIntroProgress;

varying vec2 vUv;
varying float vDepth;
varying float vFold;
varying float vPointer;

void main() {
  float scroll = uScroll;

  vec3 ivory = vec3(0.945, 0.925, 0.885);
  vec3 pearl = vec3(0.78, 0.80, 0.77);
  vec3 graphite = vec3(0.075, 0.090, 0.092);
  vec3 ink = vec3(0.025, 0.035, 0.036);

  float darkBand = uDark;

  vec3 base = mix(ivory, pearl, smoothstep(0.08, 0.48, scroll));
  base = mix(base, graphite, darkBand * 0.92);
  base = mix(base, ivory, smoothstep(0.84, 1.0, scroll) * (1.0 - darkBand));

  vec2 windUv = vUv;
  windUv.x += uTime * 0.016 + sin(vUv.y * 3.6 - uTime * 0.28) * 0.016;

  float nap =
    sin(windUv.y * 250.0 - windUv.x * 25.0 + uTime * 0.34) * 0.0065;

  float lightTravel = fract(uTime * 0.055);
  float sweep = mix(-0.34, 1.34, lightTravel);
  float sheenAxis =
    windUv.x - windUv.y * 0.31 +
    sin(windUv.y * 3.5 - uTime * 0.20) * 0.034;
  float sheen =
    exp(-pow(sheenAxis - sweep, 2.0) * 7.5) * 0.48;

  float shade = 0.80 + vDepth * 0.31 + vFold * 0.075;
  vec3 color = base * shade;
  color += nap;
  color += sheen * mix(0.072, 0.040, darkBand);

  float vignette = smoothstep(0.94, 0.30, distance(vUv, vec2(0.5)));
  color *= mix(0.90, 1.04, vignette);

  vec3 loaderIvory = vec3(0.93, 0.905, 0.855);
  vec3 loaderShadow = vec3(0.055, 0.066, 0.065);
  float loaderCenter =
    1.0 - smoothstep(0.10, 0.74, distance(vUv, vec2(0.5, 0.48)));
  float loaderLight =
    clamp(0.19 + loaderCenter * 0.72 + vDepth * 0.42, 0.0, 1.0);
  vec3 loaderColor = mix(loaderShadow, loaderIvory, loaderLight);

  float sweepPosition =
    mix(-0.18, 1.18, smoothstep(0.0, 1.0, uIntroProgress));
  float loaderSweep =
    exp(-pow((vUv.x * 0.78 + vUv.y * 0.22) - sweepPosition, 2.0) * 11.0);
  loaderColor += loaderSweep * vec3(0.09, 0.085, 0.074);

  color = mix(color, loaderColor, uIntro);

  gl_FragColor = vec4(
    mix(color, ink, darkBand * 0.055 * (1.0 - uIntro)),
    0.985
  );
}
`;

function MobileFrameDriver({
  constrained,
  onPerformanceDrop,
}: {
  constrained: boolean;
  onPerformanceDrop: () => void;
}) {
  const invalidate = useThree((state) => state.invalidate);

  useEffect(() => {
    let frame = 0;
    let last = performance.now();
    let accumulator = 0;
    let warmup = 0;
    let samples = 0;
    let longFrames = 0;

    const targetMs = 1000 / (constrained ? 50 : 60);

    const tick = (now: number) => {
      const dt = Math.min(Math.max(now - last, 0), 80);
      last = now;

      if (document.hidden) {
        accumulator = 0;
        warmup = 0;
        samples = 0;
        longFrames = 0;
        frame = requestAnimationFrame(tick);
        return;
      }

      accumulator += dt;
      warmup += dt;

      if (accumulator >= targetMs) {
        invalidate();
        accumulator %= targetMs;
      }

      if (!constrained && warmup >= 1200) {
        samples += 1;
        if (dt >= 24) longFrames += 1;

        if (samples >= 90) {
          if (longFrames >= 10) onPerformanceDrop();
          samples = 0;
          longFrames = 0;
        }
      }

      frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [constrained, invalidate, onPerformanceDrop]);

  return null;
}

function qualityTier(): Quality {
  if (typeof window === "undefined") return "medium";

  const nav = navigator as Navigator & { deviceMemory?: number };
  const memory = nav.deviceMemory ?? 8;
  const cores = navigator.hardwareConcurrency ?? 8;
  const mobile = window.innerWidth < 760;

  if (mobile) return "low";
  if (memory <= 4 || cores <= 4) return "low";
  if (window.innerWidth > 1280 && memory >= 8 && cores >= 8) return "high";
  return "medium";
}

function MaterialField({
  quality,
  mobile,
}: {
  quality: Quality;
  mobile: boolean;
}) {
  const mesh = useRef<THREE.Mesh>(null);
  const scrollTarget = useRef(0);
  const velocityTarget = useRef(0);
  const pointerTarget = useRef(new THREE.Vector2(0.5, 0.5));
  const pointerMotionTarget = useRef(new THREE.Vector2());
  const previousPointer = useRef(new THREE.Vector2(0.5, 0.5));
  const lastY = useRef(0);
  const lastPointerT = useRef(0);
  const scrollRange = useRef(1);
  // Document positions where the sections with light text begin and end.
  const darkFrom = useRef(Infinity);
  const darkTo = useRef(Infinity);

  const material = useMemo(() => new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uScroll: { value: 0 },
      uDark: { value: 0 },
      uVelocity: { value: 0 },
      uPointer: { value: new THREE.Vector2(0.5, 0.5) },
      uPointerMotion: { value: new THREE.Vector2() },
      uEntrance: { value: 0 },
      uIntro: { value: 1 },
      uIntroProgress: { value: 0 },
    },
    vertexShader: mobile ? mobileVertexShader : vertexShader,
    fragmentShader: mobile ? mobileFragmentShader : fragmentShader,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
  }), [mobile]);

  useEffect(() => () => material.dispose(), [material]);

  useEffect(() => {
    const updateScrollRange = () => {
      const sectionTop = (selector: string) => {
        const section = document.querySelector(selector);
        return section ? section.getBoundingClientRect().top + window.scrollY : Infinity;
      };
      darkFrom.current = sectionTop(".v2-results");
      darkTo.current = sectionTop(".v2-faq");
      scrollRange.current = Math.max(
        document.documentElement.scrollHeight - window.innerHeight,
        1,
      );
    };

    const pointerFine =
      quality !== "low" &&
      window.matchMedia("(pointer: fine)").matches;

    const onPointer = (event: PointerEvent) => {
      const now = performance.now();
      const dt = lastPointerT.current
        ? THREE.MathUtils.clamp(now - lastPointerT.current, 1, 64)
        : 16.667;
      const frameNormalize = 16.667 / dt;

      const x = event.clientX / Math.max(window.innerWidth, 1);
      const y = 1 - event.clientY / Math.max(window.innerHeight, 1);

      pointerMotionTarget.current.set(
        THREE.MathUtils.clamp(
          (x - previousPointer.current.x) * 4.4 * frameNormalize,
          -0.22,
          0.22,
        ),
        THREE.MathUtils.clamp(
          (y - previousPointer.current.y) * 4.4 * frameNormalize,
          -0.22,
          0.22,
        ),
      );

      pointerTarget.current.set(x, y);
      previousPointer.current.set(x, y);
      lastPointerT.current = now;
    };

    const onVisibilityChange = () => {
      if (document.hidden) return;
      lastY.current = window.scrollY;
      lastPointerT.current = 0;
      updateScrollRange();
    };

    updateScrollRange();
    lastY.current = window.scrollY;

    const resizeObserver = typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(updateScrollRange)
      : null;
    resizeObserver?.observe(document.documentElement);

    window.addEventListener("resize", updateScrollRange, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);

    if (pointerFine) {
      window.addEventListener("pointermove", onPointer, { passive: true });
    }

    return () => {
      window.removeEventListener("resize", updateScrollRange);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (pointerFine) {
        window.removeEventListener("pointermove", onPointer);
      }
      resizeObserver?.disconnect();
    };
  }, [material, quality]);

  useFrame(({ clock, camera }, delta) => {
    if (!mesh.current || document.hidden) return;

    const t = clock.elapsedTime;
    const scrollY = window.scrollY;
    const frameMs = THREE.MathUtils.clamp(delta * 1000, 1, 64);
    const dy = scrollY - lastY.current;

    scrollTarget.current = THREE.MathUtils.clamp(
      scrollY / scrollRange.current,
      0,
      1,
    );
    velocityTarget.current = THREE.MathUtils.clamp(
      (dy / frameMs) * 0.12,
      -1,
      1,
    );
    lastY.current = scrollY;

    material.uniforms.uTime.value = t;
    material.uniforms.uScroll.value = THREE.MathUtils.damp(
      material.uniforms.uScroll.value,
      scrollTarget.current,
      3.0,
      delta,
    );
    // The page darkens slowly, over more than a screen of scrolling. It is half way
    // when a section's top edge is mid-screen, so text is read on a matching shade.
    const viewport = window.innerHeight;
    const passed = (top: number) =>
      THREE.MathUtils.smoothstep(scrollY + viewport * 1.2 - top, 0, viewport * 1.4);
    material.uniforms.uDark.value = THREE.MathUtils.damp(
      material.uniforms.uDark.value,
      passed(darkFrom.current) * (1 - passed(darkTo.current)),
      3.0,
      delta,
    );
    material.uniforms.uVelocity.value = THREE.MathUtils.damp(
      material.uniforms.uVelocity.value,
      velocityTarget.current,
      10.0,
      delta,
    );
    velocityTarget.current *= Math.pow(0.0015, delta);

    if (!mobile) {
      material.uniforms.uPointer.value.lerp(
        pointerTarget.current,
        1 - Math.exp(-7.0 * delta),
      );
      material.uniforms.uPointerMotion.value.lerp(
        pointerMotionTarget.current,
        1 - Math.exp(-12.0 * delta),
      );
      pointerMotionTarget.current.multiplyScalar(Math.pow(0.0005, delta));
    }

    material.uniforms.uEntrance.value = THREE.MathUtils.damp(
      material.uniforms.uEntrance.value,
      1,
      2.3,
      delta,
    );

    const win = window as Window & {
      __wvV2IntroState?: { active: boolean; progress: number };
    };
    const introState = win.__wvV2IntroState;
    const introTarget = introState && !introState.active ? 0 : 1;
    const introProgress = introState ? introState.progress / 100 : 0;

    material.uniforms.uIntro.value = THREE.MathUtils.damp(
      material.uniforms.uIntro.value,
      introTarget,
      introTarget > material.uniforms.uIntro.value ? 2.8 : 1.65,
      delta,
    );
    material.uniforms.uIntroProgress.value = THREE.MathUtils.damp(
      material.uniforms.uIntroProgress.value,
      introProgress,
      4.2,
      delta,
    );

    const intro = material.uniforms.uIntro.value;
    const scroll = material.uniforms.uScroll.value;
    const velocity = material.uniforms.uVelocity.value;
    const pointer = material.uniforms.uPointer.value;

    const idleX = Math.sin(t * 0.34) * 0.16 + Math.sin(t * 0.63) * 0.045;
    const idleY = Math.cos(t * 0.28) * 0.11;
    const pointerX = mobile || quality === "low" ? 0 : (pointer.x - 0.5) * 0.32;
    const pointerY = mobile || quality === "low" ? 0 : (pointer.y - 0.5) * 0.22;

    mesh.current.position.x = THREE.MathUtils.damp(mesh.current.position.x, idleX + pointerX, 2.7, delta);
    mesh.current.position.y = THREE.MathUtils.damp(mesh.current.position.y, idleY + pointerY, 2.7, delta);
    mesh.current.position.z = THREE.MathUtils.damp(
      mesh.current.position.z,
      -0.55 + scroll * 0.18 + intro * 0.20,
      2.4,
      delta,
    );

    mesh.current.rotation.x = THREE.MathUtils.damp(
      mesh.current.rotation.x,
      -0.31 + scroll * 0.15 - velocity * 0.04 + intro * 0.10,
      2.5,
      delta,
    );
    mesh.current.rotation.y = THREE.MathUtils.damp(
      mesh.current.rotation.y,
      pointerX * 0.20 + Math.sin(t * 0.21) * 0.035 + intro * Math.sin(t * 0.16) * 0.025,
      2.4,
      delta,
    );
    mesh.current.rotation.z = THREE.MathUtils.damp(
      mesh.current.rotation.z,
      -0.055 + scroll * 0.11 + Math.sin(t * 0.24) * 0.038 - intro * 0.018,
      2.4,
      delta,
    );

    const pulse = 1.44 + Math.sin(t * 0.42) * 0.025 + Math.abs(velocity) * 0.014 + intro * 0.22;
    mesh.current.scale.x = THREE.MathUtils.damp(mesh.current.scale.x, pulse, 2.8, delta);
    mesh.current.scale.y = THREE.MathUtils.damp(mesh.current.scale.y, pulse * (0.95 + intro * 0.025), 2.8, delta);

    camera.position.x = THREE.MathUtils.damp(
      camera.position.x,
      pointerX * 0.28 + idleX * 0.16 + intro * Math.sin(t * 0.18) * 0.045,
      2.4,
      delta,
    );
    camera.position.y = THREE.MathUtils.damp(
      camera.position.y,
      pointerY * 0.23 + idleY * 0.15 + intro * Math.cos(t * 0.15) * 0.035,
      2.4,
      delta,
    );
    camera.position.z = THREE.MathUtils.damp(
      camera.position.z,
      5.15 - scroll * 0.16 + Math.sin(t * 0.23) * 0.075 - intro * 0.96,
      intro > 0.02 ? 1.7 : 2.0,
      delta,
    );
    camera.lookAt(0, 0, 0);
  });

  const segments = mobile
    ? [48, 36]
    : quality === "high"
      ? [132, 104]
      : quality === "medium"
        ? [92, 72]
        : [44, 34];

  return (
    <mesh ref={mesh}>
      <planeGeometry args={[10.1, 8.0, segments[0], segments[1]]} />
      <primitive object={material} attach="material" />
    </mesh>
  );
}

function DustField({ quality }: { quality: Quality }) {
  const points = useRef<THREE.Points>(null);
  const count = quality === "high" ? 720 : quality === "medium" ? 420 : 140;

  const positions = useMemo(() => {
    const array = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      const a = i * 2.3999632297;
      const radius = 1.4 + ((i * 31) % 100) / 100 * 4.6;
      array[i * 3] = Math.cos(a) * radius;
      array[i * 3 + 1] = Math.sin(a) * radius * 0.70;
      array[i * 3 + 2] = -0.5 - ((i * 19) % 100) / 100 * 1.6;
    }
    return array;
  }, [count]);

  useFrame(({ clock }, delta) => {
    if (!points.current || document.hidden) return;
    points.current.rotation.z += delta * 0.024;
    points.current.rotation.y = Math.sin(clock.elapsedTime * 0.14) * 0.048;
    points.current.position.y = Math.sin(clock.elapsedTime * 0.22) * 0.10;
  });

  return (
    <points ref={points}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <pointsMaterial
        size={quality === "low" ? 0.011 : 0.015}
        color="#f5efe3"
        opacity={quality === "low" ? 0.13 : 0.22}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </points>
  );
}

export default function V2Scene() {
  const [quality, setQuality] = useState<Quality>("medium");
  const [reduced, setReduced] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [constrained, setConstrained] = useState(false);
  const [ready, setReady] = useState(false);
  const [canStart, setCanStart] = useState(false);
  const [prewarm, setPrewarm] = useState(false);

  const handlePerformanceDrop = useCallback(() => {
    setConstrained(true);
  }, []);

  useEffect(() => {
    const win = window as Window & { __wvV2IntroHandoff?: boolean };
    const start = () => setCanStart(true);

    if (win.__wvV2IntroHandoff) {
      start();
      return;
    }

    // Create the context and compile shaders while the loader still covers the
    // page, so that work does not stall the hand-off transition.
    const prewarmTimer = window.setTimeout(() => setPrewarm(true), PREWARM_DELAY_MS);
    window.addEventListener("wv:intro-handoff", start, { once: true });
    return () => {
      window.clearTimeout(prewarmTimer);
      window.removeEventListener("wv:intro-handoff", start);
    };
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    let resizeFrame = 0;

    const apply = () => {
      resizeFrame = 0;
      const nextReduced = media.matches;
      const nextMobile = window.matchMedia("(max-width: 760px)").matches;
      const nextQuality = qualityTier();

      setReduced((current) => current === nextReduced ? current : nextReduced);
      setMobile((current) => current === nextMobile ? current : nextMobile);
      setQuality((current) => current === nextQuality ? current : nextQuality);
      if (!nextMobile) setConstrained(false);
    };

    const schedule = () => {
      if (resizeFrame) return;
      resizeFrame = window.requestAnimationFrame(apply);
    };

    apply();
    media.addEventListener("change", schedule);
    window.addEventListener("resize", schedule, { passive: true });

    return () => {
      if (resizeFrame) window.cancelAnimationFrame(resizeFrame);
      media.removeEventListener("change", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, []);

  if (!canStart && (!prewarm || reduced)) {
    return <div className="v2-canvas-shell v2-canvas-fallback" aria-hidden="true" />;
  }

  if (reduced) {
    return <div className="v2-canvas-shell v2-canvas-fallback is-ready" aria-hidden="true" />;
  }

  const dpr: [number, number] = mobile
    ? (constrained ? [0.82, 0.9] : [0.9, 1])
    : quality === "high"
      ? [1, 1.4]
      : quality === "medium"
        ? [1, 1.15]
        : [1, 1.05];

  return (
    <WebGLBoundary fallback={<div className="v2-canvas-shell v2-canvas-fallback is-ready" aria-hidden="true" />}>
      <div
        className={`v2-canvas-shell ${ready && canStart ? "is-ready" : ""}`}
        // The shell now exists before the hand-off; without this it would cross-fade
        // in under the loader instead of already being there.
        style={{ transition: "none" }}
        aria-hidden="true"
      >
        <Canvas
          frameloop={!canStart ? "never" : mobile ? "demand" : "always"}
          dpr={dpr}
          camera={{ position: [0, 0, 5.15], fov: 42 }}
          gl={{
            alpha: true,
            antialias: !mobile && quality !== "low",
            powerPreference: "high-performance",
            stencil: false,
          }}
          onCreated={({ gl, scene, camera }) => {
            gl.compileAsync(scene, camera).catch(() => {});
            setReady(true);
          }}
        >
          {mobile && canStart && (
            <MobileFrameDriver
              constrained={constrained}
              onPerformanceDrop={handlePerformanceDrop}
            />
          )}
          <MaterialField quality={quality} mobile={mobile} />
          {!mobile && <DustField quality={quality} />}
        </Canvas>
        <div className="v2-canvas-atmosphere" />
      </div>
    </WebGLBoundary>
  );
}
