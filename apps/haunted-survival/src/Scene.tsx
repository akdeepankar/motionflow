import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { CONFIG, GUN_KINDS, ZOMBIE_KINDS, angleDiff, type GunKind, type Zombie, type ZombieKind } from "./game/logic";
import { mulberry32 } from "./game/rng";
import { gunLength, instantiate, instantiateStatic, loadModels, stopLoadUpdates, type LoadStage, type LoadedModel, type ModelSet } from "./models";
import type { GameSession } from "./session";
import { Atmosphere } from "./atmosphere";
import { WATER_LEVEL, groundHeight } from "./game/terrain";
import { weatherForWave } from "./game/weather";
import { World } from "./world";

const DEG = Math.PI / 180;

/** Runs the game rules once per frame. */
function Driver({ session, atmos }: { session: GameSession; atmos: Atmosphere }) {
  useFrame((_, dt) => {
    session.update(dt);
    // The weather follows the wave: day, rain, night, and again.
    atmos.step(Math.min(dt, 0.1), weatherForWave(session.state.wave));
  });
  return null;
}

/** Moves the camera with the player's view and keeps the gun in front of it. */
/** Where each gun is held relative to the camera, in metres, and how hard it kicks back. */
const GUN_HOLD: Record<GunKind, { x: number; y: number; z: number; kick: number }> = {
  pistol: { x: 0.2, y: -0.19, z: -0.42, kick: 1.3 },
  shotgun: { x: 0.24, y: -0.24, z: -0.6, kick: 1 },
  rifle: { x: 0.24, y: -0.23, z: -0.62, kick: 0.6 },
};

function Rig({ session, models }: { session: GameSession; models: ModelSet }) {
  const guns = useMemo(() => {
    const make = (k: GunKind) => (models[k] ? instantiateStatic(models[k]!) : null);
    return { pistol: make("pistol"), shotgun: make("shotgun"), rifle: make("rifle") };
  }, [models.pistol, models.shotgun, models.rifle]);
  const gunModel = guns.shotgun ?? guns.pistol ?? guns.rifle;
  const gunSlots = useRef<Record<GunKind, THREE.Group | null>>({ pistol: null, shotgun: null, rifle: null });
  const fallback = useRef<THREE.Group>(null);
  const { camera } = useThree();
  const gunOuter = useRef<THREE.Group>(null);
  const gunInner = useRef<THREE.Group>(null);
  const flash = useRef<THREE.PointLight>(null);
  const flashMesh = useRef<THREE.Mesh>(null);
  const view = useRef({ yaw: 0, pitch: 0 });
  const bowInner = useRef<THREE.Group>(null);
  const nocked = useRef<THREE.Group>(null);
  const bowString = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(9), 3));
    return new THREE.Line(g, new THREE.LineBasicMaterial({ color: "#e8e2cf" }));
  }, []);

  useFrame((state, dt) => {
    const s = session.state;
    const fx = session.fx;
    const v = view.current;
    // Follow the logical view almost immediately, smoothing only the sensor steps.
    const k = 1 - Math.exp(-dt * 50);
    v.yaw += angleDiff(s.yaw, v.yaw) * k;
    v.pitch += (s.pitch - v.pitch) * k;

    const t = state.clock.elapsedTime;
    // Camera shake is skipped entirely when Reduced_Effects is on.
    const shake = session.settings.reducedEffects ? 0 : fx.shake * 0.05;
    camera.rotation.order = "YXZ";
    camera.rotation.y = -v.yaw * DEG + Math.sin(t * 50) * shake * 0.4;
    camera.rotation.x = v.pitch * DEG + fx.recoil * 0.018 + Math.cos(t * 43) * shake * 0.4;
    camera.rotation.z = 0;
    // Stand on the hills: follow the ground under the player, eased so steps do not jolt the view.
    const here = playerScene(session);
    const ground = groundHeight(here.x, here.z);
    session.groundY += (ground - session.groundY) * (1 - Math.exp(-dt * 10));
    camera.position.set(Math.sin(t * 37) * shake, session.groundY + CONFIG.eyeHeight + Math.cos(t * 41) * shake, 0);

    const outer = gunOuter.current;
    const inner = gunInner.current;
    if (outer && inner) {
      outer.position.copy(camera.position);
      outer.quaternion.copy(camera.quaternion);
      const sway = s.phase === "playing" ? Math.sin(t * 1.6) * 0.004 : 0;
      // Each gun has its own grip point. Switching drops the old gun out of view and raises the new one.
      const kind = s.gun;
      const hold = GUN_HOLD[kind];
      const lift = fx.equip * 0.32;
      inner.position.set(hold.x, hold.y + sway - lift, hold.z + fx.recoil * 0.07 * hold.kick);
      inner.rotation.x = fx.recoil * 0.1 * hold.kick - fx.equip * 0.5;
      for (const k of GUN_KINDS) {
        const slot = gunSlots.current[k];
        if (slot) slot.visible = k === kind && guns[k] !== null;
      }
      if (fallback.current) fallback.current.visible = guns[kind] === null;
      const muzzleZ = guns[kind] ? -gunLength(kind) / 2 - 0.03 : -0.5;
      if (flashMesh.current) flashMesh.current.position.set(0, 0.02, muzzleZ);
      if (flash.current) flash.current.position.set(0, 0.03, muzzleZ - 0.05);
      const bowOut = session.weapon === "bow";
      inner.visible = !bowOut;
      const b = bowInner.current;
      if (b) {
        b.visible = bowOut;
        // Held low and to the right, turned in toward the crosshair, so the arrow shows its side.
        // Upright, with no lean. The pull angle on the phone glides it left and right and turns
        // it to face where the arrow will go.
        const aim = -session.aimView * DEG;
        b.position.set(0.22 + Math.sin(-aim) * 0.12, -0.25 + sway, -0.46);
        b.rotation.set(0, aim, 0);
        // The string is pulled back toward the player by the draw.
        const pull = session.draw * BOW_PULL;
        const pos = bowString.geometry.getAttribute("position") as THREE.BufferAttribute;
        pos.setXYZ(0, 0, BOW_TIP_Y, BOW_TIP_Z);
        pos.setXYZ(1, 0, 0, BOW_TIP_Z + pull);
        pos.setXYZ(2, 0, -BOW_TIP_Y, BOW_TIP_Z);
        pos.needsUpdate = true;
        if (nocked.current) {
          nocked.current.visible = s.arrowCooldown === 0;
          nocked.current.position.z = BOW_TIP_Z + pull;
        }
      }
    }
    if (flash.current) flash.current.intensity = fx.muzzle * 9;
    if (flashMesh.current) {
      flashMesh.current.visible = fx.muzzle > 0.15;
      flashMesh.current.scale.setScalar(0.5 + fx.muzzle);
    }
  });

  return (
    <group ref={gunOuter}>
      <group ref={gunInner}>
        {GUN_KINDS.map((k) =>
          guns[k] ? (
            <group key={k} ref={(el) => (gunSlots.current[k] = el)} visible={false}>
              <primitive object={guns[k]!} />
            </group>
          ) : null,
        )}
        <group ref={fallback} visible={gunModel === null}>
          <mesh position={[0, 0, 0]}>
            <boxGeometry args={[0.07, 0.1, 0.42]} />
            <meshStandardMaterial color="#2a2d33" metalness={0.7} roughness={0.4} />
          </mesh>
          <mesh position={[0, 0.025, -0.3]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.018, 0.02, 0.3, 10]} />
            <meshStandardMaterial color="#17191d" metalness={0.8} roughness={0.35} />
          </mesh>
          <mesh position={[0, -0.1, 0.1]} rotation={[0.25, 0, 0]}>
            <boxGeometry args={[0.06, 0.15, 0.07]} />
            <meshStandardMaterial color="#4a3426" roughness={0.8} />
          </mesh>
        </group>
        <mesh ref={flashMesh} position={[0, 0.025, -0.5]} visible={false}>
          <sphereGeometry args={[0.07, 8, 8]} />
          <meshBasicMaterial color="#ffd27a" />
        </mesh>
        <pointLight ref={flash} position={[0, 0.03, -0.55]} color="#ffb85c" intensity={0} distance={14} />
      </group>
      <group ref={bowInner} visible={false} scale={1.45}>
        <group rotation={[0, Math.PI / 2, 0]}>
          <mesh rotation={[0, 0, -BOW_ARC / 2]}>
            <torusGeometry args={[BOW_R, 0.016, 8, 40, BOW_ARC]} />
            <meshStandardMaterial color="#5a3a1e" roughness={0.7} />
          </mesh>
        </group>
        <mesh position={[0, 0, -BOW_R]}>
          <cylinderGeometry args={[0.024, 0.024, 0.12, 10]} />
          <meshStandardMaterial color="#20140c" roughness={0.9} />
        </mesh>
        <primitive object={bowString} />
        <group ref={nocked} position={[0, 0, BOW_TIP_Z]} scale={1.35}>
          <ArrowBody />
        </group>
      </group>
    </group>
  );
}

const BOW_R = 0.34;
const BOW_ARC = 2.3;
/** Where the bow's limb tips sit, relative to the bow's centre. */
const BOW_TIP_Y = BOW_R * Math.sin(BOW_ARC / 2);
const BOW_TIP_Z = -BOW_R * Math.cos(BOW_ARC / 2);
/** How far the string travels toward the player at full draw. */
const BOW_PULL = 0.3;

/** An arrow pointing down -Z from its nock at the origin. */
function ArrowBody() {
  return (
    <>
      <mesh position={[0, 0, -0.42]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.008, 0.008, 0.84, 6]} />
        <meshStandardMaterial color="#c9a26b" roughness={0.8} />
      </mesh>
      <mesh position={[0, 0, -0.88]} rotation={[-Math.PI / 2, 0, 0]}>
        <coneGeometry args={[0.022, 0.08, 6]} />
        <meshStandardMaterial color="#9aa3ad" metalness={0.8} roughness={0.3} emissive="#3a4a20" />
      </mesh>
      <mesh position={[0, 0, -0.06]}>
        <boxGeometry args={[0.002, 0.05, 0.1]} />
        <meshStandardMaterial color="#d23a2a" />
      </mesh>
      <mesh position={[0, 0, -0.06]}>
        <boxGeometry args={[0.05, 0.002, 0.1]} />
        <meshStandardMaterial color="#d23a2a" />
      </mesh>
    </>
  );
}

const ARROW_POOL = 16;

/**
 * Arrows in flight, drawn from a fixed pool, large and with a glowing trail. Each starts at the
 * bow, low and to the right, and eases onto its true line over the first metres, so the player
 * sees it from the side instead of only its tail.
 */
function Arrows({ session }: { session: GameSession }) {
  const refs = useRef<(THREE.Group | null)[]>([]);
  const tmp = useMemo(() => new THREE.Vector3(), []);
  useFrame(() => {
    const arrows = session.state.arrows;
    const yaw = (session.state.yaw * Math.PI) / 180;
    // Player's right, in game coordinates (x east, y north).
    const rx = Math.cos(yaw);
    const ry = -Math.sin(yaw);
    for (let i = 0; i < ARROW_POOL; i++) {
      const g = refs.current[i];
      if (!g) continue;
      const a = arrows[i];
      if (!a) {
        g.visible = false;
        continue;
      }
      g.visible = true;
      const k = Math.max(0, 1 - a.travelled / 9);
      const ox = rx * 0.5 * k;
      const oy = ry * 0.5 * k;
      const oh = -0.35 * k;
      g.position.set(a.x + ox, session.groundY + a.h + oh, -(a.y + oy));
      // The body points down -Z, so look away from the direction of travel, bent slightly while
      // it converges on the line of sight.
      tmp.set(a.x + ox - a.dx + rx * 0.06 * k, a.h + oh - a.dh - 0.04 * k, -(a.y + oy - a.dy + ry * 0.06 * k));
      g.lookAt(tmp);
    }
  });
  return (
    <>
      {Array.from({ length: ARROW_POOL }, (_, i) => (
        <group key={i} ref={(el) => (refs.current[i] = el)} visible={false} scale={3.2}>
          <ArrowBody />
          <mesh position={[0, 0, 0.55]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.004, 0.018, 1.1, 6, 1, true]} />
            <meshBasicMaterial color="#b8ff7a" transparent opacity={0.45} depthWrite={false} blending={THREE.AdditiveBlending} />
          </mesh>
          <pointLight color="#b8ff7a" intensity={3} distance={6} />
        </group>
      ))}
    </>
  );
}

/** Where the player stands in the scene's coordinates: x east, z south. */
function playerScene(session: GameSession): { x: number; z: number } {
  return { x: session.player.x, z: -session.player.y };
}

/**
 * The land: hills, grass, trees and gravestones, built piece by piece around the player as they
 * walk, so the world has no edge. It sits in a group that moves opposite to the player, so the
 * camera can stay at the origin.
 */
function WorldView({ session, models }: { session: GameSession; models: ModelSet }) {
  const world = useMemo(() => new World(), []);
  const group = useRef<THREE.Group>(null);
  useEffect(() => {
    world.setModels(models);
  }, [world, models]);
  useEffect(() => () => world.dispose(), [world]);
  useFrame((_, dt) => {
    const p = playerScene(session);
    world.update(p.x, p.z, Math.min(dt, 0.1));
    group.current?.position.set(-p.x, 0, -p.z);
  });
  return (
    <group ref={group}>
      <primitive object={world.root} />
    </group>
  );
}

/** A tileable canvas of soft ripples for the river. */
function waterTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = "#2f86b3";
  g.fillRect(0, 0, 256, 256);
  const r = mulberry32(31);
  for (let i = 0; i < 160; i++) {
    const x = r() * 256;
    const y = r() * 256;
    const w = 16 + r() * 40;
    g.strokeStyle = `rgba(235,248,255,${0.1 + r() * 0.2})`;
    g.lineWidth = 1 + r() * 1.6;
    // Drawn again one tile over each way, so the texture repeats without a seam.
    for (const ox of [-256, 0, 256]) {
      for (const oy of [-256, 0, 256]) {
        g.beginPath();
        g.moveTo(x + ox, y + oy);
        g.quadraticCurveTo(x + ox + w / 2, y + oy - 3, x + ox + w, y + oy);
        g.stroke();
      }
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.repeat.set(1, 1);
  return t;
}

const WATER_SIZE = 640;
const WATER_TILE = 14;

/**
 * One big water surface that follows the player. The terrain hides it everywhere except where
 * the ground dips below the water level, which is the river. Ripples drift along the river.
 */
function Water({ session, atmos }: { session: GameSession; atmos: Atmosphere }) {
  const tex = useMemo(() => waterTexture(), []);
  const mesh = useRef<THREE.Mesh>(null);
  const material = useRef<THREE.MeshStandardMaterial>(null);
  useFrame((state) => {
    // The water's own glow fades with the light, so it is not bright blue at night.
    if (material.current) material.current.emissiveIntensity = 0.15 + 0.85 * atmos.light;
    const p = playerScene(session);
    const t = state.clock.elapsedTime;
    // The ripples are fixed to the world, then slide slowly along the river's direction.
    tex.repeat.set(WATER_SIZE / WATER_TILE, WATER_SIZE / WATER_TILE);
    tex.offset.set(p.x / WATER_TILE + t * 0.012, -p.z / WATER_TILE - t * 0.05);
    mesh.current?.position.set(0, WATER_LEVEL, 0);
  });
  return (
    <mesh ref={mesh} rotation={[-Math.PI / 2, 0, 0]} renderOrder={2}>
      <planeGeometry args={[WATER_SIZE, WATER_SIZE]} />
      <meshStandardMaterial
        ref={material}
        map={tex}
        color="#d4efff"
        transparent
        opacity={0.88}
        roughness={0.1}
        metalness={0.2}
        emissive="#0d3f5c"
        depthWrite={false}
      />
    </mesh>
  );
}

/** Mountains far off in every direction. They stay at the horizon however far the player walks. */
function Mountains({ session, models }: { session: GameSession; models: ModelSet }) {
  const group = useRef<THREE.Group>(null);
  const peaks = useMemo(() => {
    const r = mulberry32(808);
    const list: { x: number; z: number; ry: number; s: number }[] = [];
    const n = 9;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + (r() - 0.5) * 0.2;
      const d = 205 + r() * 25;
      const x = Math.sin(a) * d;
      const z = Math.cos(a) * d;
      list.push({ x, z, ry: Math.atan2(x, z) + Math.PI + (r() - 0.5) * 0.4, s: 2.3 + r() * 1.1 });
    }
    return list;
  }, []);
  useFrame(() => {
    // A little parallax, so a long walk still shifts the peaks a bit.
    const p = playerScene(session);
    group.current?.position.set(-p.x * 0.015, -14, -p.z * 0.015);
  });
  if (!models.mountain) return null;
  return (
    <group ref={group}>
      {peaks.map((p, i) => (
        <primitive key={i} object={instantiateStatic(models.mountain!)} position={[p.x, 0, p.z]} rotation={[0, p.ry, 0]} scale={p.s} />
      ))}
    </group>
  );
}

const SUN_DIR = new THREE.Vector3(70, 95, -120).normalize();
const MOON_DIR = new THREE.Vector3(-55, 72, -125).normalize();

const discTextures = new Map<string, THREE.Texture>();
/** A sun or a moon drawn once on a canvas: a soft glow round a bright disc, the moon with faint craters. */
function discTexture(kind: "sun" | "moon"): THREE.Texture {
  const cached = discTextures.get(kind);
  if (cached) return cached;
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  const glow = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  if (kind === "sun") {
    glow.addColorStop(0, "rgba(255,252,232,1)");
    glow.addColorStop(0.2, "rgba(255,244,190,0.9)");
    glow.addColorStop(0.45, "rgba(255,236,160,0.25)");
    glow.addColorStop(1, "rgba(255,230,150,0)");
  } else {
    glow.addColorStop(0, "rgba(200,215,255,0.5)");
    glow.addColorStop(0.45, "rgba(170,190,255,0.22)");
    glow.addColorStop(1, "rgba(150,175,255,0)");
  }
  g.fillStyle = glow;
  g.fillRect(0, 0, 256, 256);
  if (kind === "moon") {
    g.fillStyle = "#f3f5ff";
    g.beginPath();
    g.arc(128, 128, 54, 0, Math.PI * 2);
    g.fill();
    const r = mulberry32(12);
    g.save();
    g.beginPath();
    g.arc(128, 128, 54, 0, Math.PI * 2);
    g.clip();
    for (let i = 0; i < 9; i++) {
      const a = r() * Math.PI * 2;
      const d = r() * 40;
      g.fillStyle = `rgba(150,160,190,${0.18 + r() * 0.18})`;
      g.beginPath();
      g.arc(128 + Math.cos(a) * d, 128 + Math.sin(a) * d, 5 + r() * 12, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  discTextures.set(kind, t);
  return t;
}

/**
 * The sky: a gradient dome, the sun, the moon, the stars and all the daylight. Colors and
 * strengths come from the atmosphere, which eases from one weather to the next, so this only
 * copies them into the scene each frame.
 */
function Sky({ atmos }: { atmos: Atmosphere }) {
  const { scene } = useThree();
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        // The atmosphere's own colors, so the dome changes as they ease.
        uniforms: {
          uTop: { value: atmos.skyTop },
          uMid: { value: atmos.skyMid },
          uHorizon: { value: atmos.skyHorizon },
        },
        vertexShader: `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform vec3 uTop;
          uniform vec3 uMid;
          uniform vec3 uHorizon;
          varying vec3 vDir;
          void main() {
            float h = clamp(vDir.y, 0.0, 1.0);
            vec3 c = mix(uHorizon, uMid, smoothstep(0.0, 0.25, h));
            c = mix(c, uTop, smoothstep(0.2, 0.85, h));
            gl_FragColor = vec4(c, 1.0);
          }
        `,
      }),
    [atmos],
  );
  useEffect(() => () => material.dispose(), [material]);
  const stars = useMemo(() => {
    const r = mulberry32(99);
    const pos = new Float32Array(900 * 3);
    for (let i = 0; i < 900; i++) {
      const a = r() * Math.PI * 2;
      const e = 0.04 + r() * 1.4;
      const d = 380;
      pos[i * 3] = Math.cos(e) * Math.sin(a) * d;
      pos[i * 3 + 1] = Math.sin(e) * d;
      pos[i * 3 + 2] = Math.cos(e) * Math.cos(a) * d;
    }
    return pos;
  }, []);
  const sunSprite = useRef<THREE.Sprite>(null);
  const moonSprite = useRef<THREE.Sprite>(null);
  const starMat = useRef<THREE.PointsMaterial>(null);
  const sunLight = useRef<THREE.DirectionalLight>(null);
  const moonLight = useRef<THREE.DirectionalLight>(null);
  const hemi = useRef<THREE.HemisphereLight>(null);
  const ambient = useRef<THREE.AmbientLight>(null);
  useFrame(() => {
    const fog = scene.fog as THREE.Fog | null;
    if (fog) {
      fog.color.copy(atmos.fog);
      fog.near = atmos.fogNear;
      fog.far = atmos.fogFar;
    }
    if (scene.background instanceof THREE.Color) scene.background.copy(atmos.skyHorizon);
    const showSprite = (sprite: THREE.Sprite | null, amount: number): void => {
      if (!sprite) return;
      sprite.visible = amount > 0.01;
      (sprite.material as THREE.SpriteMaterial).opacity = amount;
    };
    showSprite(sunSprite.current, atmos.sunVis);
    showSprite(moonSprite.current, atmos.moonVis);
    if (starMat.current) starMat.current.opacity = atmos.stars;
    if (sunLight.current) {
      sunLight.current.intensity = atmos.sun;
      sunLight.current.color.copy(atmos.sunColor);
    }
    if (moonLight.current) moonLight.current.intensity = atmos.moon;
    if (hemi.current) {
      hemi.current.intensity = atmos.hemi;
      hemi.current.color.copy(atmos.hemiSky);
      hemi.current.groundColor.copy(atmos.hemiGround);
    }
    if (ambient.current) {
      ambient.current.intensity = atmos.ambient;
      ambient.current.color.copy(atmos.ambientColor);
    }
  });
  return (
    <>
      <mesh renderOrder={-10} frustumCulled={false}>
        <sphereGeometry args={[400, 32, 16]} />
        <primitive object={material} attach="material" />
      </mesh>
      <points renderOrder={-9} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[stars, 3]} />
        </bufferGeometry>
        <pointsMaterial ref={starMat} color="#dfe6ff" size={1.6} sizeAttenuation={false} fog={false} transparent opacity={0} depthWrite={false} />
      </points>
      <sprite ref={sunSprite} position={SUN_DIR.clone().multiplyScalar(360)} scale={[110, 110, 1]} renderOrder={-9}>
        <spriteMaterial map={discTexture("sun")} transparent depthWrite={false} fog={false} />
      </sprite>
      <sprite ref={moonSprite} position={MOON_DIR.clone().multiplyScalar(360)} scale={[84, 84, 1]} renderOrder={-9} visible={false}>
        <spriteMaterial map={discTexture("moon")} transparent opacity={0} depthWrite={false} fog={false} />
      </sprite>
      <directionalLight ref={sunLight} position={SUN_DIR.clone().multiplyScalar(100)} intensity={3} color="#fff1d6" />
      <directionalLight ref={moonLight} position={MOON_DIR.clone().multiplyScalar(100)} intensity={0} color="#a9bcff" />
      <hemisphereLight ref={hemi} args={["#bfe3ff", "#6a9a45", 1.15]} />
      <ambientLight ref={ambient} intensity={0.35} color="#ffffff" />
    </>
  );
}

/** A neutral lamp that follows the player. It only shines when the light is poor, so night stays playable. */
function PlayerLamp({ session, atmos }: { session: GameSession; atmos: Atmosphere }) {
  const light = useRef<THREE.PointLight>(null);
  useFrame(() => {
    if (!light.current) return;
    light.current.intensity = atmos.player;
    light.current.position.set(0, session.groundY + 2.2, 0);
  });
  return <pointLight ref={light} intensity={0} distance={16} color="#e6ecff" />;
}

let cloudTexture: THREE.Texture | null = null;
/** A fluffy cloud with a flat, slightly shaded underside, painted once from overlapping soft puffs. */
function cloudPuff(): THREE.Texture {
  if (cloudTexture) return cloudTexture;
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 128;
  const g = c.getContext("2d")!;
  const r = mulberry32(5);
  const puff = (x: number, y: number, rad: number, shade: number): void => {
    const grad = g.createRadialGradient(x, y, 0, x, y, rad);
    grad.addColorStop(0, `rgba(${255 - shade},${255 - shade},${255 - Math.round(shade * 0.6)},0.95)`);
    grad.addColorStop(0.6, `rgba(${255 - shade},${255 - shade},${255 - Math.round(shade * 0.6)},0.6)`);
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad;
    g.beginPath();
    g.arc(x, y, rad, 0, Math.PI * 2);
    g.fill();
  };
  // Shaded underside first, then the bright tops over it.
  for (let i = 0; i < 7; i++) puff(40 + i * 29 + r() * 8, 84 + r() * 6, 26 + r() * 8, 26);
  for (let i = 0; i < 9; i++) puff(34 + i * 24 + r() * 10, 66 - Math.sin((i / 8) * Math.PI) * 18 + r() * 8, 24 + r() * 16, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  cloudTexture = t;
  return t;
}

const CLOUD_COUNT = 16;
/** Half-width of the square of sky the clouds fill around the player, in metres. */
const CLOUD_RANGE = 260;
/** How fast the wind carries the clouds, in metres per second. */
const CLOUD_WIND = 3.2;

/**
 * Clouds drifting with the wind. Each is one soft sprite high above the land. They are carried
 * along and wrap round the player, so the sky is never empty, and they fade out toward the edge
 * of the sky so none pops in or out. Their tint follows the weather: white by day, grey in rain,
 * dark blue at night.
 */
function Clouds({ session, atmos }: { session: GameSession; atmos: Atmosphere }) {
  const clouds = useMemo(() => {
    const r = mulberry32(77);
    return Array.from({ length: CLOUD_COUNT }, () => ({
      x: (r() * 2 - 1) * CLOUD_RANGE,
      z: (r() * 2 - 1) * CLOUD_RANGE,
      y: 70 + r() * 50,
      w: 70 + r() * 70,
      speed: 0.7 + r() * 0.6,
      opacity: 0.75 + r() * 0.25,
    }));
  }, []);
  const refs = useRef<(THREE.Sprite | null)[]>([]);
  const texture = useMemo(() => cloudPuff(), []);
  useFrame((state) => {
    const t = state.clock.elapsedTime;
    const p = playerScene(session);
    const wrap = (v: number): number => ((((v + CLOUD_RANGE) % (2 * CLOUD_RANGE)) + 2 * CLOUD_RANGE) % (2 * CLOUD_RANGE)) - CLOUD_RANGE;
    clouds.forEach((c, i) => {
      const s = refs.current[i];
      if (!s) return;
      // Far away, so walking moves them only a little; the wind carries them along +x.
      const x = wrap(c.x + t * CLOUD_WIND * c.speed - p.x * 0.05);
      const z = wrap(c.z - p.z * 0.05);
      s.position.set(x, c.y, z);
      const edge = Math.max(Math.abs(x), Math.abs(z)) / CLOUD_RANGE;
      const m = s.material as THREE.SpriteMaterial;
      m.color.copy(atmos.cloud);
      m.opacity = c.opacity * atmos.cloudOpacity * (1 - Math.pow(edge, 4));
    });
  });
  return (
    <>
      {clouds.map((c, i) => (
        <sprite key={i} ref={(el) => (refs.current[i] = el)} scale={[c.w, c.w / 2, 1]} renderOrder={-5}>
          <spriteMaterial map={texture} transparent depthWrite={false} fog={false} />
        </sprite>
      ))}
    </>
  );
}

const RAIN_DROPS = 5200;
const RAIN_BOX = 64;
const RAIN_HEIGHT = 34;

/**
 * Rain: thousands of streaks falling through a box around the player, all moved by the GPU. Each
 * streak is bright at the head and fades to nothing at the tail, and leans with the wind. How
 * much shows follows the weather, so it thickens when the rain starts and thins out when it ends.
 */
function Rain({ session, atmos }: { session: GameSession; atmos: Atmosphere }) {
  const { geometry, material } = useMemo(() => {
    const r = mulberry32(2024);
    const pos = new Float32Array(RAIN_DROPS * 2 * 3);
    const end = new Float32Array(RAIN_DROPS * 2);
    const seed = new Float32Array(RAIN_DROPS * 2 * 3);
    for (let i = 0; i < RAIN_DROPS; i++) {
      const x = (r() - 0.5) * RAIN_BOX;
      const y = r() * RAIN_HEIGHT;
      const z = (r() - 0.5) * RAIN_BOX;
      const speed = 0.85 + r() * 0.3;
      for (let v = 0; v < 2; v++) {
        const k = (i * 2 + v) * 3;
        pos[k] = x;
        pos[k + 1] = y;
        pos[k + 2] = z;
        seed[k] = speed;
        end[i * 2 + v] = v;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aEnd", new THREE.BufferAttribute(end, 1));
    geo.setAttribute("aSeed", new THREE.BufferAttribute(seed, 3));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uGround: { value: 0 },
        uAlpha: { value: 0 },
      },
      vertexShader: `
        attribute float aEnd;
        attribute vec3 aSeed;
        uniform float uTime;
        uniform float uGround;
        varying float vFade;
        void main() {
          float fall = uTime * 26.0 * aSeed.x;
          float y = mod(position.y - fall, ${RAIN_HEIGHT.toFixed(1)});
          vec3 p = vec3(position.x, uGround - 3.0 + y, position.z);
          // The streak leans back against its fall, with a gentle wind.
          p += aEnd * vec3(0.22, 1.0, 0.06) * 1.1;
          vFade = 1.0 - aEnd;
          // Fade out near the top and the bottom of the box.
          vFade *= smoothstep(0.0, 3.0, y) * (1.0 - smoothstep(${(RAIN_HEIGHT - 5).toFixed(1)}, ${RAIN_HEIGHT.toFixed(1)}, y));
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uAlpha;
        varying float vFade;
        void main() {
          gl_FragColor = vec4(0.78, 0.85, 0.94, uAlpha * vFade);
        }
      `,
    });
    return { geometry: geo, material: mat };
  }, []);
  const lines = useRef<THREE.LineSegments>(null);
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );
  useFrame((state) => {
    const on = atmos.rain > 0.01;
    if (lines.current) lines.current.visible = on;
    if (!on) return;
    material.uniforms.uTime!.value = state.clock.elapsedTime;
    material.uniforms.uGround!.value = session.groundY;
    material.uniforms.uAlpha!.value = 0.5 * atmos.rain;
    // Reduced effects thins the rain to a quarter.
    geometry.setDrawRange(0, session.settings.reducedEffects ? (RAIN_DROPS / 4) * 2 : RAIN_DROPS * 2);
  });
  return <lineSegments ref={lines} geometry={geometry} material={material} frustumCulled={false} renderOrder={3} visible={false} />;
}

const BAT_COUNT = 14;

/** One wing of a bat: a scalloped triangle fan out from the body along +x (or -x), flat in the x/z plane. */
function batWing(side: 1 | -1): THREE.BufferGeometry {
  const rim: [number, number, number][] = [
    [0, 0, 0.22],
    [0.45, 0.04, 0.16],
    [1.0, 0.1, -0.12],
    [0.78, 0.02, -0.18],
    [0.52, 0.02, -0.06],
    [0.3, 0, -0.2],
    [0, 0, -0.26],
  ];
  const pos: number[] = [];
  for (let i = 0; i + 1 < rim.length; i++) {
    const a = rim[i]!;
    const b = rim[i + 1]!;
    pos.push(0, 0, 0, a[0] * side, a[1], a[2], b[0] * side, b[1], b[2]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
  return g;
}

/**
 * Bats flying in the sky. Each circles the player at its own radius, height and speed, bobbing and
 * drifting in and out, with flapping wings. They stay high above the land and are drawn as flat
 * silhouettes, dark by day and a lighter purple at night so they still show against the dark sky.
 */
function Bats({ session, atmos }: { session: GameSession; atmos: Atmosphere }) {
  const built = useMemo(() => {
    const r = mulberry32(404);
    const material = new THREE.MeshBasicMaterial({ color: "#1d1426", side: THREE.DoubleSide, fog: false });
    const wingL = batWing(1);
    const wingR = batWing(-1);
    const body = new THREE.SphereGeometry(0.14, 8, 6);
    const ear = new THREE.ConeGeometry(0.04, 0.12, 4);
    const items = Array.from({ length: BAT_COUNT }, (_, i) => {
      const g = new THREE.Group();
      const scale = 1.3 + r() * 0.7;
      g.scale.setScalar(scale);
      const torso = new THREE.Mesh(body, material);
      torso.scale.set(1, 0.9, 2.1);
      const head = new THREE.Mesh(body, material);
      head.scale.setScalar(0.8);
      head.position.set(0, 0.02, 0.3);
      const earL = new THREE.Mesh(ear, material);
      earL.position.set(0.07, 0.15, 0.3);
      const earR = earL.clone();
      earR.position.x = -0.07;
      const left = new THREE.Group();
      left.add(new THREE.Mesh(wingL, material));
      const right = new THREE.Group();
      right.add(new THREE.Mesh(wingR, material));
      g.add(torso, head, earL, earR, left, right);
      return {
        g,
        left,
        right,
        radius: 22 + r() * 48,
        height: 9 + r() * 30,
        speed: (0.16 + r() * 0.16) * (r() < 0.5 ? 1 : -1),
        phase: (i / BAT_COUNT) * Math.PI * 2 + r(),
        flap: 9 + r() * 5,
        drift: r() * 6,
      };
    });
    return { material, items, geometries: [wingL, wingR, body, ear] };
  }, []);
  useEffect(
    () => () => {
      built.material.dispose();
      for (const g of built.geometries) g.dispose();
    },
    [built],
  );
  const next = useMemo(() => new THREE.Vector3(), []);
  useFrame((state) => {
    const t = state.clock.elapsedTime;
    built.material.color.copy(atmos.bat);
    const at = (b: (typeof built.items)[number], time: number, out: THREE.Vector3): THREE.Vector3 => {
      const a = b.phase + b.speed * time;
      // The circle breathes in and out, and the bat rises and sinks as it flies.
      const rad = b.radius + 7 * Math.sin(time * 0.23 + b.phase * 3) + b.drift * Math.sin(time * 0.7 + b.phase);
      return out.set(Math.cos(a) * rad, session.groundY + b.height + 3 * Math.sin(time * 0.9 + b.phase * 2), Math.sin(a) * rad);
    };
    for (const b of built.items) {
      at(b, t, b.g.position);
      at(b, t + 0.08, next);
      b.g.lookAt(next);
      // A slow bank into the turn.
      b.g.rotateZ(Math.sin(t * 0.6 + b.phase) * 0.25);
      const flap = Math.sin(t * b.flap + b.phase) * 0.75;
      b.left.rotation.z = flap;
      b.right.rotation.z = -flap;
    }
  });
  return (
    <>
      {built.items.map((b, i) => (
        <primitive key={i} object={b.g} />
      ))}
    </>
  );
}

/** How many zombies of each kind can be on screen at once, alive or falling. */
const POOL_SIZE: Record<ZombieKind, number> = { walker: 14, brute: 14, soldier: 14, runner: 14, stalker: 14, bloater: 14 };

/**
 * Zombie colours, picked to stand out against green grass and blue sky: pale violet or red skin,
 * a bright orange or deep purple shirt, and a dark outline round every part.
 */
const LOOK: Record<ZombieKind, { skin: string; shirt: string; pants: string; hair: string; scale: number }> = {
  walker: { skin: "#c3a8f0", shirt: "#ff8a1f", pants: "#26324d", hair: "#2a1a3a", scale: 1 },
  brute: { skin: "#ee6b5e", shirt: "#4b2a7a", pants: "#1d1a2e", hair: "#1a1020", scale: 1.32 },
  soldier: { skin: "#a9b79a", shirt: "#5a6340", pants: "#3a3a30", hair: "#2a2a22", scale: 1.05 },
  runner: { skin: "#ff4a3a", shirt: "#7a1018", pants: "#2a1216", hair: "#1a0a0a", scale: 0.92 },
  stalker: { skin: "#ff7048", shirt: "#8c2a1a", pants: "#2a1a16", hair: "#1a0e0a", scale: 1.12 },
  bloater: { skin: "#c4281f", shirt: "#3a1010", pants: "#1a0c0c", hair: "#120808", scale: 1.5 },
};

const boxCache = new Map<string, THREE.BoxGeometry>();
/** One shared box geometry per size. */
function box(w: number, h: number, d: number): THREE.BoxGeometry {
  const key = `${w}|${h}|${d}`;
  let g = boxCache.get(key);
  if (!g) {
    g = new THREE.BoxGeometry(w, h, d);
    boxCache.set(key, g);
  }
  return g;
}

const OUTLINE = new THREE.MeshBasicMaterial({ color: "#1b1030", side: THREE.BackSide });
const EYE = new THREE.MeshBasicMaterial({ color: "#fff35a" });
const MOUTH = new THREE.MeshBasicMaterial({ color: "#3a0f1f" });
const SHADOW = new THREE.MeshBasicMaterial({ color: "#10200a", transparent: true, opacity: 0.32, depthWrite: false });
const SHADOW_GEO = new THREE.CircleGeometry(0.7, 20).rotateX(-Math.PI / 2);

/** A part with a dark shell around it, so the zombie reads as a shape against any background. */
function part(g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
  const mesh = new THREE.Mesh(g, m);
  mesh.position.set(x, y, z);
  const shell = new THREE.Mesh(g, OUTLINE);
  shell.scale.setScalar(1.14);
  mesh.add(shell);
  return mesh;
}

/** One reusable zombie body, built once and handed to a zombie while it is on the field. */
interface Slot {
  root: THREE.Group;
  inner: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  head: THREE.Group;
  mats: THREE.MeshStandardMaterial[];
  zombieId: number | null;
  /** Facing in radians, eased so the zombie turns smoothly. */
  yaw: number | null;
  t: number;
}

function makeSlot(kind: ZombieKind, index: number): Slot {
  const look = LOOK[kind];
  const mat = (color: string): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, roughness: 0.85, flatShading: true });
  const skin = mat(look.skin);
  const shirt = mat(look.shirt);
  const pants = mat(look.pants);
  const hair = mat(look.hair);

  const inner = new THREE.Group();
  inner.scale.setScalar(look.scale);
  inner.add(new THREE.Mesh(SHADOW_GEO, SHADOW));

  const leg = (x: number): THREE.Group => {
    const g = new THREE.Group();
    g.position.set(x, 0.82, 0);
    g.add(part(box(0.22, 0.82, 0.24), pants, 0, -0.41, 0));
    g.add(part(box(0.24, 0.12, 0.32), skin, 0, -0.78, 0.04));
    return g;
  };
  const arm = (x: number): THREE.Group => {
    const g = new THREE.Group();
    g.position.set(x, 1.5, 0);
    g.add(part(box(0.17, 0.66, 0.17), skin, 0, -0.33, 0));
    g.add(part(box(0.22, 0.3, 0.22), shirt, 0, -0.1, 0));
    g.rotation.x = -1.35;
    return g;
  };
  const legL = leg(-0.15);
  const legR = leg(0.15);
  const armL = arm(-0.4);
  const armR = arm(0.4);
  const head = new THREE.Group();
  head.position.set(0, 1.82, 0.02);
  head.add(part(box(0.44, 0.44, 0.42), skin, 0, 0, 0));
  head.add(part(box(0.46, 0.12, 0.44), hair, 0, 0.26, -0.02));
  const eyeL = new THREE.Mesh(box(0.09, 0.08, 0.03), EYE);
  eyeL.position.set(-0.1, 0.04, 0.215);
  const eyeR = eyeL.clone();
  eyeR.position.x = 0.1;
  const mouth = new THREE.Mesh(box(0.2, 0.05, 0.03), MOUTH);
  mouth.position.set(0, -0.12, 0.215);
  head.add(eyeL, eyeR, mouth);

  inner.add(
    legL,
    legR,
    part(box(0.6, 0.72, 0.34), shirt, 0, 1.18, 0),
    part(box(0.62, 0.12, 0.36), pants, 0, 0.84, 0),
    armL,
    armR,
    head,
  );

  const root = new THREE.Group();
  root.add(inner);
  root.visible = false;
  return { root, inner, armL, armR, legL, legR, head, mats: [skin, shirt, pants, hair], zombieId: null, yaw: null, t: index * 1.7 };
}

/** Wraps an angle in radians to (-PI, PI]. */
function angleRad(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/** Moves one pooled body to match its zombie: position, facing, walk, sway, death fall and hit flash. */
function poseSlot(slot: Slot, z: Zombie, dt: number, px: number, pz: number): void {
  const g = slot.root;
  // Stand on the hill (or in the river bed) at this spot of the world.
  const floor = groundHeight(px + z.x, pz - z.y);
  g.position.set(z.x, floor, -z.y);
  // Face the player, easing toward the target so the body never snaps round.
  const want = Math.atan2(-z.x, z.y);
  slot.yaw = slot.yaw === null ? want : slot.yaw + angleRad(want - slot.yaw) * (1 - Math.exp(-dt * 8));
  g.rotation.y = slot.yaw;
  slot.t += dt;
  const swing = Math.sin(z.walk) * 0.55;
  slot.legL.rotation.x = swing;
  slot.legR.rotation.x = -swing;
  slot.armL.rotation.x = -1.35 + swing * 0.25;
  slot.armR.rotation.x = -1.35 - swing * 0.25;
  slot.head.rotation.z = Math.sin(slot.t * 1.7 + z.id) * 0.12;
  slot.head.rotation.x = 0.1 + Math.sin(slot.t * 1.1 + z.id) * 0.05;
  if (z.dying === null) {
    // A hunched lean and a side-to-side shamble.
    g.rotation.x = 0.1 + 0.04 * Math.sin(slot.t * 1.1 + z.id);
    g.rotation.z = Math.sin(z.walk * 0.5) * 0.06;
    slot.inner.position.y = Math.abs(Math.sin(z.walk)) * 0.04;
  } else {
    const p = 1 - Math.max(0, z.dying) / CONFIG.deathTime;
    g.rotation.x = -Math.min(1, p * 2.2) * (Math.PI / 2);
    g.rotation.z = 0;
    g.position.y = floor - p * 0.15;
  }
  // A short red flash when hit.
  const f = Math.min(1, z.flash / 0.18);
  for (const m of slot.mats) m.emissive.setRGB(f * 0.9, f * 0.1, f * 0.1);
}

/**
 * Zombies built in code: drawn from a fixed pool of bodies built once at start. A zombie that
 * appears takes a free body and a zombie that is gone hands it back, so nothing is created or
 * cloned while playing. Used until the Meshy models have loaded, or if they fail to load.
 */
function BlockZombies({ session }: { session: GameSession }) {
  const pools = useMemo(
    () =>
      Object.fromEntries(
        ZOMBIE_KINDS.map((k, n) => [k, Array.from({ length: POOL_SIZE[k] }, (_, i) => makeSlot(k, i + n * 40))]),
      ) as Record<ZombieKind, Slot[]>,
    [],
  );
  const taken = useRef(new Map<number, Slot>());
  const seen = useRef(new Set<number>());

  useFrame((_, dt) => {
    const map = taken.current;
    const now = seen.current;
    const where = playerScene(session);
    now.clear();
    for (const z of session.state.zombies) {
      now.add(z.id);
      let slot = map.get(z.id);
      if (!slot) {
        slot = pools[z.kind].find((s) => s.zombieId === null);
        if (!slot) continue;
        slot.zombieId = z.id;
        slot.yaw = null;
        slot.t = z.id * 1.7;
        slot.root.visible = true;
        map.set(z.id, slot);
      }
      poseSlot(slot, z, dt, where.x, where.z);
    }
    for (const [id, slot] of map) {
      if (now.has(id)) continue;
      slot.zombieId = null;
      slot.root.visible = false;
      map.delete(id);
    }
  });

  return (
    <>
      {ZOMBIE_KINDS.flatMap((k) => pools[k].map((s, i) => <primitive key={`${k}${i}`} object={s.root} />))}
    </>
  );
}

/** The Meshy bodies there are. `walker` and `brute` always exist; the others are used when they have loaded. */
type Body = "walker" | "brute" | "runner" | "priest" | "soldier";
/** Which Meshy body a kind uses, and how it is dressed: tint, glow, size and walking pace. */
interface ModelLook {
  body: Body;
  /** Multiplied into the texture. */
  tint: string;
  /** Extra light the body gives off. Zero for every kind, so no zombie has a coloured glow. */
  glow: [number, number, number];
  scale: [number, number, number];
  /** Playback speed of the clip. */
  pace: number;
}
/** The look of each kind when its own body has loaded. Every body keeps its own texture: no tint and no glow. */
const MODEL_LOOK: Record<ZombieKind, ModelLook> = {
  walker: { body: "walker", tint: "#ffffff", glow: [0, 0, 0], scale: [1, 1, 1], pace: 1 },
  brute: { body: "brute", tint: "#ffffff", glow: [0, 0, 0], scale: [1, 1, 1], pace: 0.85 },
  soldier: { body: "soldier", tint: "#ffffff", glow: [0, 0, 0], scale: [1, 1, 1], pace: 0.95 },
  runner: { body: "runner", tint: "#ffffff", glow: [0, 0, 0], scale: [1, 1, 1], pace: 0.9 },
  stalker: { body: "priest", tint: "#ffffff", glow: [0, 0, 0], scale: [1, 1, 1], pace: 1.1 },
  bloater: { body: "brute", tint: "#ffffff", glow: [0, 0, 0], scale: [1.3, 1.17, 1.3], pace: 0.65 },
};
/** The look of each kind when its own body is missing: the two original bodies, resized, with no tint. */
const FALLBACK_LOOK: Partial<Record<ZombieKind, ModelLook>> = {
  soldier: { body: "walker", tint: "#ffffff", glow: [0, 0, 0], scale: [1.04, 1.04, 1.04], pace: 0.95 },
  runner: { body: "walker", tint: "#ffffff", glow: [0, 0, 0], scale: [0.86, 0.96, 0.86], pace: 1.6 },
  stalker: { body: "walker", tint: "#ffffff", glow: [0, 0, 0], scale: [0.98, 1.14, 0.98], pace: 1.1 },
};
/** The look to use for a kind, given the bodies that loaded. */
function lookFor(kind: ZombieKind, bodies: Readonly<Partial<Record<Body, unknown>>>): ModelLook {
  const own = MODEL_LOOK[kind];
  return bodies[own.body] ? own : (FALLBACK_LOOK[kind] ?? own);
}
/** Bodies of each Meshy model kept ready. A wave never has more than 12 alive, plus those still falling. */
const MODEL_POOL: Record<Body, number> = { walker: 18, brute: 12, runner: 14, priest: 14, soldier: 14 };

const TINT = new THREE.Color();

/** One reusable Meshy zombie: a skinned body with its walk animation, dressed for whichever kind uses it. */
interface ModelSlot {
  root: THREE.Group;
  inner: THREE.Group;
  mixer: THREE.AnimationMixer;
  clip: number;
  mats: THREE.MeshStandardMaterial[];
  /** The materials' own colors, so a new kind starts from the original texture color. */
  base: THREE.Color[];
  glow: [number, number, number];
  pace: number;
  zombieId: number | null;
  yaw: number | null;
  t: number;
}

function makeModelSlot(model: LoadedModel, index: number): ModelSlot {
  const obj = instantiate(model);
  const inner = new THREE.Group();
  inner.add(obj);
  const root = new THREE.Group();
  root.add(inner);
  root.visible = false;
  const mixer = new THREE.AnimationMixer(obj);
  const clip = model.clips[0];
  if (clip) mixer.clipAction(clip).play();
  const mats: THREE.MeshStandardMaterial[] = [];
  obj.traverse((c) => {
    const mat = (c as THREE.Mesh).material;
    if (mat && !Array.isArray(mat) && (mat as THREE.MeshStandardMaterial).emissive) {
      const m = mat as THREE.MeshStandardMaterial;
      m.emissive.setRGB(0, 0, 0);
      mats.push(m);
    }
  });
  // A soft shadow on the ground, so the zombie sits on the grass instead of floating over it.
  inner.add(new THREE.Mesh(SHADOW_GEO, SHADOW));
  return {
    root,
    inner,
    mixer,
    clip: clip?.duration ?? 1,
    mats,
    base: mats.map((m) => m.color.clone()),
    glow: [0, 0, 0],
    pace: 1,
    zombieId: null,
    yaw: null,
    t: index * 1.7,
  };
}

/** Dresses a body for a kind: its tint, size, glow and walking pace. */
function dress(slot: ModelSlot, look: ModelLook): void {
  TINT.set(look.tint);
  slot.mats.forEach((m, i) => m.color.copy(slot.base[i]!).multiply(TINT));
  slot.inner.scale.set(look.scale[0], look.scale[1], look.scale[2]);
  slot.glow = look.glow;
  slot.pace = look.pace;
}

/** Moves one pooled Meshy body to match its zombie: position, facing, walk, sway, death fall and hit flash. */
function poseModelSlot(slot: ModelSlot, z: Zombie, dt: number, px: number, pz: number): void {
  const g = slot.root;
  const floor = groundHeight(px + z.x, pz - z.y);
  g.position.set(z.x, floor, -z.y);
  const want = Math.atan2(-z.x, z.y);
  slot.yaw = slot.yaw === null ? want : slot.yaw + angleRad(want - slot.yaw) * (1 - Math.exp(-dt * 8));
  g.rotation.y = slot.yaw;
  slot.t += dt;
  const t = slot.t;
  if (z.dying === null) {
    // The walk animation moves the limbs; slow sine waves add a hunched, unsteady lean on top.
    slot.mixer.update(dt * (0.92 + 0.16 * Math.sin(t * 0.7 + z.id)) * slot.pace);
    g.rotation.x = 0.08 + 0.04 * Math.sin(t * 1.1 + z.id);
    g.rotation.z = 0.05 * Math.sin(t * 1.6 + z.id * 1.3);
    slot.inner.position.x = 0.08 * Math.sin(t * 0.8 + z.id * 2);
  } else {
    const p = 1 - Math.max(0, z.dying) / CONFIG.deathTime;
    g.rotation.x = -Math.min(1, p * 2.2) * (Math.PI / 2);
    g.rotation.z = 0;
    g.position.y = floor - p * 0.15;
  }
  // A short red flash when hit, on top of the kind's own glow.
  const f = Math.min(1, z.flash / 0.18);
  for (const m of slot.mats) m.emissive.setRGB(f * 0.85 + slot.glow[0], f * 0.1 + slot.glow[1], f * 0.1 + slot.glow[2]);
}

/**
 * Zombies from the Meshy models, drawn from fixed pools of skinned bodies built once when the
 * models load. A zombie that appears takes a free body of its kind's model and is dressed for
 * it. Runners, stalkers (priests) and soldiers have bodies of their own; if one fails to load,
 * that kind uses a tinted, resized walker or brute instead.
 */
function ModelZombies({ session, bodies }: { session: GameSession; bodies: Partial<Record<Body, LoadedModel>> }) {
  const pools = useMemo(() => {
    const out: Partial<Record<Body, ModelSlot[]>> = {};
    (Object.keys(bodies) as Body[]).forEach((body, n) => {
      out[body] = Array.from({ length: MODEL_POOL[body] }, (_, i) => makeModelSlot(bodies[body]!, i + n * 40));
    });
    return out;
  }, [bodies]);
  const taken = useRef(new Map<number, ModelSlot>());
  const seen = useRef(new Set<number>());
  useFrame((_, dt) => {
    const map = taken.current;
    const now = seen.current;
    const where = playerScene(session);
    now.clear();
    for (const z of session.state.zombies) {
      now.add(z.id);
      let slot = map.get(z.id);
      if (!slot) {
        const look = lookFor(z.kind, pools);
        slot = pools[look.body]?.find((s) => s.zombieId === null);
        if (!slot) continue;
        slot.zombieId = z.id;
        slot.yaw = null;
        slot.t = z.id * 1.7;
        dress(slot, look);
        // A fresh walk phase so a crowd does not move in step.
        slot.mixer.setTime(((z.id * 0.37) % 1) * slot.clip);
        slot.root.visible = true;
        map.set(z.id, slot);
      }
      poseModelSlot(slot, z, dt, where.x, where.z);
    }
    for (const [id, slot] of map) {
      if (now.has(id)) continue;
      slot.zombieId = null;
      slot.root.visible = false;
      map.delete(id);
    }
  });
  return (
    <>
      {(Object.keys(pools) as Body[]).flatMap((body) =>
        pools[body]!.map((s, i) => <primitive key={`${body}${i}`} object={s.root} />),
      )}
    </>
  );
}
function Zombies({ session, models, zombiesTried }: { session: GameSession; models: ModelSet; zombiesTried: boolean }) {
  // The two original bodies are required; the soldier, runner and priest are used when they load.
  const bodies = useMemo(() => {
    if (!models.zombie || !models.brute) return null;
    const out: Partial<Record<Body, LoadedModel>> = { walker: models.zombie, brute: models.brute };
    if (models.soldier) out.soldier = models.soldier;
    if (models.runner) out.runner = models.runner;
    if (models.priest) out.priest = models.priest;
    return out;
  }, [models.zombie, models.brute, models.soldier, models.runner, models.priest]);
  if (bodies) return <ModelZombies session={session} bodies={bodies} />;
  // The box zombies are only for when the zombie models could not be loaded at all. While they
  // are still loading nothing is drawn, and the run does not start until they are in.
  return zombiesTried ? <BlockZombies session={session} /> : null;
}

/**
 * The 3D view. Memoised: the HUD around it updates ten times a second, and none of that should
 * re-render the scene. Everything inside reads the session directly each frame.
 */
export const Scene = memo(function Scene({ session }: { session: GameSession }) {
  const [models, setModels] = useState<ModelSet>({});
  const [zombiesTried, setZombiesTried] = useState(false);
  // The sky and light, starting on the weather of the current wave.
  const atmos = useMemo(() => new Atmosphere(weatherForWave(session.state.wave)), [session]);
  useEffect(() => {
    // A run waits until the zombie models are in, so the player never meets stand-in zombies.
    session.setAssetsReady(false);
    const onStage = (set: ModelSet, stage: LoadStage): void => {
      setModels(set);
      if (stage === "zombies") {
        setZombiesTried(true);
        session.setAssetsReady(true);
      }
    };
    void loadModels(onStage).catch(() => {
      setZombiesTried(true);
      session.setAssetsReady(true);
    });
    return () => stopLoadUpdates(onStage);
  }, [session]);
  return (
    <Canvas
      camera={{ fov: 72, near: 0.05, far: 420, position: [0, CONFIG.eyeHeight, 0] }}
      dpr={[1, 2]}
      gl={{ antialias: true, powerPreference: "high-performance" }}
    >
      <color attach="background" args={["#bfe3fa"]} />
      <fog attach="fog" args={["#cfe9fb", 70, 300]} />
      <Driver session={session} atmos={atmos} />
      <Sky atmos={atmos} />
      <PlayerLamp session={session} atmos={atmos} />
      <Clouds session={session} atmos={atmos} />
      <Bats session={session} atmos={atmos} />
      <WorldView session={session} models={models} />
      <Water session={session} atmos={atmos} />
      <Mountains session={session} models={models} />
      <Rain session={session} atmos={atmos} />
      <Zombies session={session} models={models} zombiesTried={zombiesTried} />
      <Arrows session={session} />
      <Rig session={session} models={models} />
    </Canvas>
  );
});
