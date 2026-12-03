import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";

/** 3D assets generated with Meshy and stored in `public/models`. */
export type ModelKey =
  | "zombie"
  | "brute"
  | "runner"
  | "priest"
  | "soldier"
  | "pistol"
  | "shotgun"
  | "rifle"
  | "gravestone"
  | "tree"
  | "tree2"
  | "crypt"
  | "mountain";

export interface LoadedModel {
  /** Template normalised to real-world size, standing on y = 0 and centred on x/z. */
  root: THREE.Object3D;
  clips: THREE.AnimationClip[];
}

export type ModelSet = Partial<Record<ModelKey, LoadedModel>>;

/** Target height in metres (for a gun: its length, muzzle to butt). */
const TARGET: Record<ModelKey, number> = {
  zombie: 1.85,
  brute: 2.35,
  runner: 1.78,
  priest: 2.1,
  soldier: 1.95,
  pistol: 0.24,
  shotgun: 0.9,
  rifle: 0.95,
  gravestone: 1.1,
  tree: 5,
  tree2: 7,
  mountain: 34,
  crypt: 5,
};

/** The rigged zombie bodies. Their animation clips are kept on the spot. */
const RIGGED: ReadonlySet<ModelKey> = new Set(["zombie", "brute", "runner", "priest", "soldier"]);
const GUN_KEYS: ReadonlySet<ModelKey> = new Set(["pistol", "shotgun", "rifle"]);

/**
 * True when the barrel is at the high end of the gun's long axis. Compares how tall the gun is
 * within the last 15% at each end: the muzzle end is the slimmer one.
 */
function muzzleAtMaxEnd(scene: THREE.Object3D, alongX: boolean, box: THREE.Box3, length: number): boolean {
  const lo = alongX ? box.min.x : box.min.z;
  const hi = alongX ? box.max.x : box.max.z;
  const band = length * 0.15;
  const ends = { lo: { min: Infinity, max: -Infinity }, hi: { min: Infinity, max: -Infinity } };
  const v = new THREE.Vector3();
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    const pos = mesh.isMesh ? (mesh.geometry.getAttribute("position") as THREE.BufferAttribute | undefined) : undefined;
    if (!pos) return;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      const a = alongX ? v.x : v.z;
      const end = a <= lo + band ? ends.lo : a >= hi - band ? ends.hi : null;
      if (!end) continue;
      if (v.y < end.min) end.min = v.y;
      if (v.y > end.max) end.max = v.y;
    }
  });
  const tall = (e: { min: number; max: number }) => (e.max >= e.min ? e.max - e.min : 0);
  return tall(ends.hi) < tall(ends.lo);
}

/** Length of a gun model after loading, in metres. The muzzle is at z = -length / 2. */
export function gunLength(key: "pistol" | "shotgun" | "rifle"): number {
  return TARGET[key];
}

function normalise(key: ModelKey, scene: THREE.Object3D): THREE.Object3D {
  const wrapper = new THREE.Group();
  wrapper.add(scene);
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());

  if (GUN_KEYS.has(key)) {
    // Lay the gun along -Z, barrel first, centred on the origin. Which end is the barrel is
    // found from the shape: the barrel end is the slimmer one, the grip or stock end the taller.
    const alongX = size.x >= size.z;
    const length = Math.max(alongX ? size.x : size.z, 0.0001);
    const muzzleAtMax = muzzleAtMaxEnd(scene, alongX, box, length);
    scene.position.sub(center);
    wrapper.scale.setScalar(TARGET[key] / length);
    wrapper.rotation.y = alongX ? (muzzleAtMax ? Math.PI / 2 : -Math.PI / 2) : muzzleAtMax ? Math.PI : 0;
    const outer = new THREE.Group();
    outer.add(wrapper);
    return outer;
  }
  if (RIGGED.has(key)) {
    // Rigged models already come at the requested height with the feet on y = 0.
    return wrapper;
  }
  const s = TARGET[key] / Math.max(size.y, 0.0001);
  scene.position.set(-center.x, -box.min.y, -center.z);
  wrapper.scale.setScalar(s);
  return wrapper;
}

/**
 * A copy of `clip` that stays on the spot: the hips keep their height bounce, but no longer
 * travel forwards or sideways. The game moves the zombie itself, so a clip that also moved the
 * body would make it slide away from its position and snap back every time it looped.
 */
export function inPlace(clip: THREE.AnimationClip): THREE.AnimationClip {
  const out = clip.clone();
  for (const track of out.tracks) {
    if (!track.name.endsWith("Hips.position")) continue;
    const v = track.values;
    const x0 = v[0]!;
    const z0 = v[2]!;
    for (let i = 0; i + 2 < v.length; i += 3) {
      v[i] = x0;
      v[i + 2] = z0;
    }
  }
  return out;
}

const loader = new GLTFLoader();
/**
 * The order models load in. The zombies come first, so real zombies appear as early as possible,
 * then the guns, then the scenery. Each stage is reported as it finishes.
 */
export type LoadStage = "zombies" | "guns" | "all";
const STAGES: readonly { stage: LoadStage; keys: readonly ModelKey[] }[] = [
  { stage: "zombies", keys: ["zombie", "brute", "runner", "priest", "soldier"] },
  { stage: "guns", keys: ["pistol", "shotgun", "rifle"] },
  { stage: "all", keys: ["gravestone", "tree", "tree2", "crypt", "mountain"] },
];

const loaded: ModelSet = {};
const finished = new Set<LoadStage>();
const listeners = new Set<(set: ModelSet, stage: LoadStage) => void>();
let cache: Promise<ModelSet> | null = null;

async function loadOne(key: ModelKey): Promise<void> {
  const base = import.meta.env.BASE_URL;
  try {
    const gltf = await loader.loadAsync(`${base}models/${key}.glb`);
    gltf.scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.frustumCulled = false;
    });
    const clips = RIGGED.has(key) ? gltf.animations.map(inPlace) : gltf.animations;
    loaded[key] = { root: normalise(key, gltf.scene), clips };
  } catch {
    // Left out: the scene falls back to simple shapes for this model.
  }
}

/**
 * Loads every model once, stage by stage. `onStage` is told the models loaded so far after each
 * stage, including stages that finished before it was registered. A model that fails to load is
 * left out, and the scene falls back to simple shapes.
 */
export function loadModels(onStage?: (set: ModelSet, stage: LoadStage) => void): Promise<ModelSet> {
  if (onStage) {
    listeners.add(onStage);
    for (const { stage } of STAGES) if (finished.has(stage)) onStage({ ...loaded }, stage);
  }
  cache ??= (async () => {
    for (const { stage, keys } of STAGES) {
      await Promise.all(keys.map(loadOne));
      finished.add(stage);
      for (const l of listeners) l({ ...loaded }, stage);
    }
    return { ...loaded };
  })();
  return cache;
}

/** Stops telling `onStage` about later stages. */
export function stopLoadUpdates(onStage: (set: ModelSet, stage: LoadStage) => void): void {
  listeners.delete(onStage);
}

/** Makes an independent copy (own skeleton and materials) so each zombie can animate and flash on its own. */
export function instantiate(model: LoadedModel): THREE.Object3D {
  const copy = cloneSkinned(model.root);
  copy.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && !Array.isArray(m.material)) m.material = m.material.clone();
  });
  return copy;
}

/** Makes a cheap copy that shares geometry and materials, for static scenery. */
export function instantiateStatic(model: LoadedModel): THREE.Object3D {
  return model.root.clone(true);
}
