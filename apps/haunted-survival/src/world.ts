import * as THREE from "three";
import {
  BANK_EDGE,
  WATER_LEVEL,
  chunkRandom,
  groundColour,
  groundHeight,
  groundNormal,
  inWater,
  riverDistance,
} from "./game/terrain";
import { instantiateStatic, type ModelSet } from "./models";

/** Side of one square piece of the world, in metres. */
export const CHUNK = 64;
/** Pieces of bare terrain kept loaded around the player, in each direction. */
const TERRAIN_R = 3;
/** Pieces that also get grass, trees and gravestones. */
const DETAIL_R = 3;
const SEGMENTS = 24;
const GRASS_PER_CHUNK = 2600;
/** New pieces built per frame, so walking never stalls on a big batch. */
const BUILDS_PER_FRAME = 2;

interface Chunk {
  cx: number;
  cz: number;
  terrain: THREE.Mesh;
  detail: THREE.Group | null;
}

/** Blades of grass on a transparent canvas, used for every tuft. */
function grassTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const g = c.getContext("2d")!;
  const r = chunkRandom(21, 0, 0);
  for (let i = 0; i < 26; i++) {
    const x = 8 + r() * 112;
    const h = 60 + r() * 66;
    const lean = (r() - 0.5) * 34;
    const w = 3 + r() * 4;
    const grad = g.createLinearGradient(0, 128, 0, 128 - h);
    grad.addColorStop(0, "#2c6a18");
    grad.addColorStop(0.55, "#58a52a");
    grad.addColorStop(1, "#a6e05a");
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(x - w, 128);
    g.quadraticCurveTo(x + lean * 0.3, 128 - h * 0.55, x + lean, 128 - h);
    g.quadraticCurveTo(x + lean * 0.3 + w * 0.4, 128 - h * 0.5, x + w, 128);
    g.closePath();
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Two crossed upright quads in one geometry. */
function crossedQuads(): THREE.BufferGeometry {
  const a = new THREE.PlaneGeometry(1, 1);
  a.translate(0, 0.5, 0);
  const b = a.clone();
  b.rotateY(Math.PI / 2);
  const ai = a.toNonIndexed();
  const bi = b.toNonIndexed();
  const out = new THREE.BufferGeometry();
  for (const name of ["position", "normal", "uv"] as const) {
    const x = ai.getAttribute(name) as THREE.BufferAttribute;
    const y = bi.getAttribute(name) as THREE.BufferAttribute;
    const arr = new Float32Array(x.array.length + y.array.length);
    arr.set(x.array as Float32Array, 0);
    arr.set(y.array as Float32Array, x.array.length);
    out.setAttribute(name, new THREE.BufferAttribute(arr, x.itemSize));
  }
  return out;
}

/**
 * Builds and removes the land around the player as they walk, so the world has no edge. Pieces
 * are made from pure functions of position (`game/terrain.ts`), so the same place always looks
 * the same. Add `root` to the scene and call `update` every frame.
 */
export class World {
  readonly root = new THREE.Group();
  private readonly chunks = new Map<string, Chunk>();
  private readonly terrainMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  private readonly grassGeometry = crossedQuads();
  private readonly time = { value: 0 };
  private readonly grassMaterial: THREE.MeshStandardMaterial;
  private models: ModelSet = {};
  private readonly partsCache = new WeakMap<
    object,
    { geometry: THREE.BufferGeometry; material: THREE.Material; base: THREE.Matrix4 }[]
  >();
  private readonly ironMaterial = new THREE.MeshStandardMaterial({ color: "#2b3038", metalness: 0.5, roughness: 0.6 });
  /** A spiked iron post and a flat rail, shared by every fence. */
  private readonly postGeometry = new THREE.BoxGeometry(0.07, 1.4, 0.07);
  private readonly railGeometry = new THREE.BoxGeometry(1.5, 0.05, 0.05);
  private modelsVersion = 0;
  private builtVersion = new Map<string, number>();

  constructor() {
    const mat = new THREE.MeshStandardMaterial({
      map: grassTexture(),
      alphaTest: 0.4,
      side: THREE.DoubleSide,
      roughness: 1,
      color: "#ffffff",
    });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.time;
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nuniform float uTime;")
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          float tip = position.y;
          vec4 wp = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          // Wind: a slow gust rolls across the meadow, bending every blade downwind (+x), while
          // each blade also flutters a little on its own.
          float gust = sin(uTime * 1.2 - wp.x * 0.07 + wp.z * 0.03) * 0.5 + 0.5;
          float flutter = sin(uTime * 2.4 + wp.x * 0.35 + wp.z * 0.27) * 0.1 + sin(uTime * 5.1 + wp.x * 0.9 + wp.z * 0.6) * 0.04;
          float bend = 0.1 + gust * 0.32 + flutter * (0.4 + gust);
          transformed.x += bend * tip * tip;
          transformed.z += flutter * 0.5 * tip * tip;`,
        );
    };
    this.grassMaterial = mat;
  }

  /** Gives the pieces their trees and gravestones once the models have loaded. */
  setModels(models: ModelSet): void {
    this.models = models;
    this.modelsVersion += 1;
  }

  /** Keeps the pieces around (px, pz) built, a few per frame, and removes the far ones. */
  update(px: number, pz: number, dt: number): void {
    this.time.value += dt;
    const ccx = Math.floor(px / CHUNK);
    const ccz = Math.floor(pz / CHUNK);

    for (const [key, ch] of this.chunks) {
      if (Math.max(Math.abs(ch.cx - ccx), Math.abs(ch.cz - ccz)) > TERRAIN_R + 1) this.remove(key, ch);
    }

    // Everything missing or out of date, nearest first.
    const todo: { cx: number; cz: number; d: number }[] = [];
    for (let dx = -TERRAIN_R; dx <= TERRAIN_R; dx++) {
      for (let dz = -TERRAIN_R; dz <= TERRAIN_R; dz++) {
        const cx = ccx + dx;
        const cz = ccz + dz;
        const key = `${cx},${cz}`;
        const ch = this.chunks.get(key);
        const near = Math.max(Math.abs(dx), Math.abs(dz)) <= DETAIL_R;
        const stale = ch !== undefined && near && this.builtVersion.get(key) !== this.modelsVersion;
        if (!ch || (near && !ch.detail) || stale || (!near && ch.detail)) {
          todo.push({ cx, cz, d: dx * dx + dz * dz });
        }
      }
    }
    todo.sort((a, b) => a.d - b.d);
    // The very first pieces all go in at once so the player never starts on bare ground.
    const budget = this.chunks.size === 0 ? todo.length : BUILDS_PER_FRAME;
    for (const t of todo.slice(0, budget)) this.build(t.cx, t.cz, Math.max(Math.abs(t.cx - ccx), Math.abs(t.cz - ccz)) <= DETAIL_R);
  }

  private remove(key: string, ch: Chunk): void {
    this.root.remove(ch.terrain);
    ch.terrain.geometry.dispose();
    this.dropDetail(ch);
    this.chunks.delete(key);
    this.builtVersion.delete(key);
  }

  private dropDetail(ch: Chunk): void {
    if (!ch.detail) return;
    this.root.remove(ch.detail);
    ch.detail.traverse((o) => {
      if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
    });
    ch.detail = null;
  }

  private build(cx: number, cz: number, withDetail: boolean): void {
    const key = `${cx},${cz}`;
    let ch = this.chunks.get(key);
    if (!ch) {
      ch = { cx, cz, terrain: this.buildTerrain(cx, cz), detail: null };
      this.chunks.set(key, ch);
      this.root.add(ch.terrain);
    }
    if (ch.detail) this.dropDetail(ch);
    if (withDetail) {
      ch.detail = this.buildDetail(cx, cz);
      this.root.add(ch.detail);
      this.builtVersion.set(key, this.modelsVersion);
    }
  }

  private buildTerrain(cx: number, cz: number): THREE.Mesh {
    const n = SEGMENTS + 1;
    const pos = new Float32Array(n * n * 3);
    const nor = new Float32Array(n * n * 3);
    const col = new Float32Array(n * n * 3);
    const x0 = cx * CHUNK;
    const z0 = cz * CHUNK;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const x = x0 + (i / SEGMENTS) * CHUNK;
        const z = z0 + (j / SEGMENTS) * CHUNK;
        const h = groundHeight(x, z);
        const k = (i * n + j) * 3;
        pos[k] = x;
        pos[k + 1] = h;
        pos[k + 2] = z;
        const [nx, ny, nz] = groundNormal(x, z);
        nor[k] = nx;
        nor[k + 1] = ny;
        nor[k + 2] = nz;
        const [r, g, b] = groundColour(x, z, h, Math.sqrt(1 - ny * ny));
        col[k] = r;
        col[k + 1] = g;
        col[k + 2] = b;
      }
    }
    const idx: number[] = [];
    for (let i = 0; i < SEGMENTS; i++) {
      for (let j = 0; j < SEGMENTS; j++) {
        const a = i * n + j;
        const b = a + 1;
        const c = a + n;
        const d = c + 1;
        // Counter-clockwise seen from above (+Y).
        idx.push(a, b, c, b, d, c);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    geo.setIndex(idx);
    const mesh = new THREE.Mesh(geo, this.terrainMaterial);
    mesh.frustumCulled = false;
    return mesh;
  }

  /** Grass, trees, crypts and gravestones for one piece. */
  private buildDetail(cx: number, cz: number): THREE.Group {
    const group = new THREE.Group();
    const x0 = cx * CHUNK;
    const z0 = cz * CHUNK;

    // Grass: one instanced mesh per piece.
    const r = chunkRandom(cx, cz, 10);
    const grass = new THREE.InstancedMesh(this.grassGeometry, this.grassMaterial, GRASS_PER_CHUNK);
    grass.frustumCulled = false;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();
    const color = new THREE.Color();
    let count = 0;
    for (let i = 0; i < GRASS_PER_CHUNK; i++) {
      const x = x0 + r() * CHUNK;
      const z = z0 + r() * CHUNK;
      const h = groundHeight(x, z);
      if (h < WATER_LEVEL + 0.35) continue;
      p.set(x, h - 0.03, z);
      e.set((r() - 0.5) * 0.25, r() * Math.PI, (r() - 0.5) * 0.25);
      q.setFromEuler(e);
      const w = 0.5 + r() * 0.6;
      s.set(w, 0.35 + r() * 0.55, w);
      m.compose(p, q, s);
      grass.setMatrixAt(count, m);
      const patch = 0.5 + 0.5 * Math.sin(x * 0.11) * Math.cos(z * 0.13);
      color.setHSL(0.27 + (r() - 0.5) * 0.04 - patch * 0.03, 0.45, 0.62 + patch * 0.1 + r() * 0.1);
      grass.setColorAt(count, color);
      count += 1;
    }
    grass.count = count;
    grass.instanceMatrix.needsUpdate = true;
    if (grass.instanceColor) grass.instanceColor.needsUpdate = true;
    group.add(grass);

    // Things that stand on the ground, collected as placements and drawn instanced, so hundreds
    // of gravestones and trees cost a few draw calls. Nothing near where every run starts.
    const pr = chunkRandom(cx, cz, 20);
    const stones: THREE.Matrix4[] = [];
    const trees: THREE.Matrix4[] = [];
    const q2 = new THREE.Quaternion();
    const e2 = new THREE.Euler();
    const v1 = new THREE.Vector3();
    const v2 = new THREE.Vector3();
    const stand = (list: THREE.Matrix4[], x: number, z: number, scale: number, ry: number, tilt = 0, sink = 0.05): void => {
      if (Math.hypot(x, z) < 7 || inWater(x, z)) return;
      e2.set((pr() - 0.5) * tilt, ry, (pr() - 0.5) * tilt);
      q2.setFromEuler(e2);
      v1.set(x, groundHeight(x, z) - sink, z);
      v2.setScalar(scale);
      list.push(new THREE.Matrix4().compose(v1, q2, v2));
    };
    const dry = (x: number, z: number): boolean => riverDistance(x, z) >= BANK_EDGE * 0.5;

    // A graveyard: a fenced plot of crooked gravestones in rows, with a crypt behind it.
    const plot = pr() < 0.75 ? { x: x0 + 12 + pr() * (CHUNK - 24), z: z0 + 11 + pr() * (CHUNK - 22) } : null;
    const HALF_W = 7.2;
    const HALF_D = 6;
    if (plot && dry(plot.x, plot.z) && Math.hypot(plot.x, plot.z) > 16) {
      for (let row = 0; row < 4; row++) {
        for (let col = 0; col < 5; col++) {
          if (pr() < 0.18) continue; // a missing stone
          const x = plot.x + (col - 2) * 2.5 + (pr() - 0.5) * 0.7;
          const z = plot.z + (row - 1.5) * 2.7 + (pr() - 0.5) * 0.7;
          stand(stones, x, z, (0.7 + pr() * 0.7) / 1.1, (pr() - 0.5) * 0.6, 0.3);
        }
      }
      this.fence(group, plot.x, plot.z, HALF_W, HALF_D);
      if (this.models.crypt && pr() < 0.5) {
        const o = instantiateStatic(this.models.crypt);
        o.position.set(plot.x + (pr() - 0.5) * 4, groundHeight(plot.x, plot.z - HALF_D - 5) - 0.2, plot.z - HALF_D - 5);
        o.rotation.y = pr() < 0.5 ? 0 : Math.PI * 0.08;
        o.scale.setScalar(1.15);
        group.add(o);
      }
    }
    const insidePlot = (x: number, z: number): boolean =>
      plot !== null && Math.abs(x - plot.x) < HALF_W + 1.5 && Math.abs(z - plot.z) < HALF_D + 1.5;

    // Strays: a few more stones lying about, and the trees.
    for (let i = 0; i < 3; i++) {
      const x = x0 + pr() * CHUNK;
      const z = z0 + pr() * CHUNK;
      if (!insidePlot(x, z) && dry(x, z)) stand(stones, x, z, (0.7 + pr() * 0.7) / 1.1, pr() * Math.PI * 2, 0.45);
    }
    for (let i = 0; i < 1; i++) {
      const x = x0 + pr() * CHUNK;
      const z = z0 + pr() * CHUNK;
      if (!insidePlot(x, z) && dry(x, z)) stand(trees, x, z, ((3 + pr() * 3) / 5) * 3.2, pr() * Math.PI * 2, 0.12);
    }
    this.instanced(this.models.gravestone, stones, group);
    this.instanced(this.models.tree, trees, group);
    if (pr() < 0.1 && Math.hypot(x0 + CHUNK / 2, z0 + CHUNK / 2) > 20) {
      const x = x0 + pr() * CHUNK;
      const z = z0 + pr() * CHUNK;
      if (this.models.crypt && !insidePlot(x, z) && dry(x, z) && !inWater(x, z)) {
        const o = instantiateStatic(this.models.crypt);
        o.position.set(x, groundHeight(x, z) - 0.2, z);
        o.rotation.y = pr() * Math.PI * 2;
        group.add(o);
      }
    }
    return group;
  }

  /** Draws one model many times with a handful of instanced meshes, one per mesh in the model. */
  private instanced(model: ModelSet[keyof ModelSet], placements: THREE.Matrix4[], group: THREE.Group): void {
    if (!model || placements.length === 0) return;
    let parts = this.partsCache.get(model);
    if (!parts) {
      model.root.updateMatrixWorld(true);
      parts = [];
      model.root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh && !Array.isArray(mesh.material)) {
          parts!.push({ geometry: mesh.geometry, material: mesh.material, base: mesh.matrixWorld.clone() });
        }
      });
      this.partsCache.set(model, parts);
    }
    const m = new THREE.Matrix4();
    for (const part of parts) {
      const im = new THREE.InstancedMesh(part.geometry, part.material, placements.length);
      im.frustumCulled = false;
      placements.forEach((pm, i) => im.setMatrixAt(i, m.multiplyMatrices(pm, part.base)));
      im.instanceMatrix.needsUpdate = true;
      group.add(im);
    }
  }

  /** An iron fence round a rectangle centred on (cx, cz), with a gap in the south side for a gate. */
  private fence(group: THREE.Group, cx: number, cz: number, halfW: number, halfD: number): void {
    const posts: THREE.Matrix4[] = [];
    const rails: THREE.Matrix4[] = [];
    const q = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    const at = (list: THREE.Matrix4[], x: number, y: number, z: number, ry = 0, sx = 1): void => {
      q.setFromEuler(new THREE.Euler(0, ry, 0));
      list.push(new THREE.Matrix4().compose(new THREE.Vector3(x, groundHeight(x, z) + y, z), q, new THREE.Vector3(sx, 1, 1).multiply(one)));
    };
    const step = 1.5;
    const gate = (x: number, z: number): boolean => z > cz && Math.abs(x - cx) < 1.6;
    for (let x = -halfW; x <= halfW + 0.01; x += step) {
      for (const z of [-halfD, halfD]) {
        if (!gate(cx + x, cz + z)) at(posts, cx + x, 0.7, cz + z);
      }
      for (const z of [-halfD, halfD]) {
        if (x + step <= halfW + 0.01 && !gate(cx + x + step / 2, cz + z)) {
          at(rails, cx + x + step / 2, 0.45, cz + z);
          at(rails, cx + x + step / 2, 1.05, cz + z);
        }
      }
    }
    for (let z = -halfD + step; z < halfD - 0.01; z += step) {
      for (const x of [-halfW, halfW]) at(posts, cx + x, 0.7, cz + z);
    }
    for (let z = -halfD; z < halfD - 0.01; z += step) {
      for (const x of [-halfW, halfW]) {
        at(rails, cx + x, 0.45, cz + z + step / 2, Math.PI / 2);
        at(rails, cx + x, 1.05, cz + z + step / 2, Math.PI / 2);
      }
    }
    const make = (geometry: THREE.BufferGeometry, list: THREE.Matrix4[]): void => {
      const im = new THREE.InstancedMesh(geometry, this.ironMaterial, list.length);
      im.frustumCulled = false;
      list.forEach((m, i) => im.setMatrixAt(i, m));
      im.instanceMatrix.needsUpdate = true;
      group.add(im);
    };
    make(this.postGeometry, posts);
    make(this.railGeometry, rails);
  }

  dispose(): void {
    for (const [key, ch] of this.chunks) this.remove(key, ch);
    this.terrainMaterial.dispose();
    this.grassMaterial.dispose();
    this.grassGeometry.dispose();
    this.ironMaterial.dispose();
    this.postGeometry.dispose();
    this.railGeometry.dispose();
  }
}
