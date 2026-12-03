/**
 * The package, built in code: a body and a lid, a ribbon, Halloween wrapping paper painted on
 * the body, and stickers on any of five faces (front, right, back, left and the lid on top).
 * No model or texture files are loaded.
 *
 * `buildPackage` makes the objects once for one box, color and ribbon setup. Stickers live on
 * thin transparent layers just outside each face, above the ribbon, so moving or adding one only
 * repaints those layers (`redraw`) and never rebuilds the box.
 * The outer Group is the product root that the camera rig rotates.
 */
import { useFrame } from "@react-three/fiber";
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import {
  BoxGeometry,
  CanvasTexture,
  CircleGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  RepeatWrapping,
  SRGBColorSpace,
  SphereGeometry,
  TorusGeometry,
  type BufferGeometry,
  type Material,
  type Object3D,
} from "three";
import {
  COLORS,
  DEFAULT_FONT,
  DEFAULT_TEXT_COLOR,
  FACE_PX,
  FONTS,
  PATTERN_GLYPH,
  STICKERS,
  boxAt,
  stickerBasePx,
  structureKey,
  type BoxType,
  type Design,
  type FaceId,
  type PatternId,
  type StickerId,
} from "../core/catalog";

export interface PackageHandle {
  root: Group | null;
}

/** Pixels on a face for one scene unit. */
const PX = FACE_PX;
/** The whole package, bow included, is scaled to fit inside this height. */
const MAX_TOTAL_HEIGHT = 2.2;
const BOW_HEIGHT = 0.45;
/** How far the ribbon stands off the box. */
const PROUD = 0.03;
/** How far the sticker layers stand off the box: just outside the ribbon. */
const STICKER_OFF = PROUD / 2 + 0.008;
const LID_OVERHANG = 0.07;
const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';

type Ctx = CanvasRenderingContext2D;

/** Paints the body color and the wrapping pattern over a whole face. `u` is pixels per scene unit. */
export function drawPattern(ctx: Ctx, w: number, h: number, pattern: PatternId, bg: string, fg: string, u: number): void {
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = fg;
  const cell = u * 0.4;
  switch (pattern) {
    case "plain":
      return;
    case "stripes": {
      const sw = cell * 0.5;
      for (let x = 0; x < w; x += sw * 2) ctx.fillRect(x, 0, sw, h);
      return;
    }
    case "dots": {
      const r = cell * 0.22;
      let row = 0;
      for (let y = cell / 2; y < h + cell; y += cell, row++) {
        for (let x = row % 2 === 0 ? cell / 2 : cell; x < w + cell; x += cell) {
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      return;
    }
    case "checks": {
      const s = cell * 0.7;
      for (let j = 0, y = 0; y < h; y += s, j++) {
        for (let i = 0, x = 0; x < w; x += s, i++) {
          if ((i + j) % 2 === 0) ctx.fillRect(x, y, s, s);
        }
      }
      return;
    }
    default: {
      // A picture pattern: the Halloween picture tiled in offset rows, glowing in the pattern color.
      const glyph = PATTERN_GLYPH[pattern];
      if (glyph === undefined) return;
      const step = cell * 1.25;
      ctx.save();
      ctx.font = `${Math.round(cell * 0.7)}px ${EMOJI_FONT}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.shadowColor = fg;
      ctx.shadowBlur = cell * 0.35;
      let row = 0;
      for (let y = step / 2; y < h + step; y += step * 0.85, row++) {
        for (let x = row % 2 === 0 ? step / 2 : step; x < w + step; x += step) {
          ctx.fillText(glyph, x, y);
        }
      }
      ctx.restore();
    }
  }
}

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.max(16, Math.round(w));
  c.height = Math.max(16, Math.round(h));
  return c;
}

function makeTexture(canvas: HTMLCanvasElement): CanvasTexture {
  const t = new CanvasTexture(canvas);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function paintWrap(canvas: HTMLCanvasElement, d: Design): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  drawPattern(ctx, canvas.width, canvas.height, d.pattern, COLORS[d.body].hex, COLORS[d.patternColor].hex, PX);
}

/**
 * Where a face's stickers go on a layer canvas: the rectangle `[x, y, w, h]` in pixels. On a
 * cylinder all four sides share one canvas wrapped round the tube, so each side is a quarter.
 */
type Region = { x: number; y: number; w: number; h: number; wrap?: number };

function drawStickers(canvas: HTMLCanvasElement, d: Design, regions: Partial<Record<FaceId, Region>>): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const s of d.stickers) {
    const r = regions[s.face];
    if (!r) continue;
    const base = stickerBasePx(r.w, r.h);
    const isText = s.kind === "text";
    const words = isText ? (s.text ?? "") : "";
    if (isText && words === "") continue;
    const face = FONTS[s.font ?? DEFAULT_FONT];
    const textFont = (px: number): string => `${face.style} ${Math.max(8, Math.round(px))}px ${face.family}`;
    let textPx = base * s.size * 0.8;
    if (isText) {
      // Shrink long text so it fits across the face.
      ctx.font = textFont(textPx);
      const wide = ctx.measureText(words).width;
      const room = r.w * 0.92;
      if (wide > room) textPx *= room / wide;
    } else {
      ctx.font = `${Math.round(base * s.size)}px ${EMOJI_FONT}`;
    }
    const px = r.x + s.x * r.w;
    const py = r.y + s.y * r.h;
    const draw = (x: number): void => {
      ctx.save();
      ctx.translate(x, py);
      ctx.rotate((s.rotation * Math.PI) / 180);
      if (isText) {
        ctx.font = textFont(textPx);
        ctx.lineJoin = "round";
        ctx.lineWidth = Math.max(2, textPx * 0.12);
        ctx.strokeStyle = "rgba(10, 6, 16, 0.7)";
        ctx.strokeText(words, 0, 0);
        ctx.fillStyle = COLORS[s.color ?? DEFAULT_TEXT_COLOR].hex;
        ctx.fillText(words, 0, 0);
      } else {
        ctx.fillText(STICKERS[s.kind as StickerId].glyph, 0, 0);
      }
      ctx.restore();
    };
    draw(px);
    // A sticker near the seam of a wrapped canvas shows on both ends.
    if (r.wrap !== undefined) {
      draw(px - r.wrap);
      draw(px + r.wrap);
    }
  }
}

export interface BuiltPackage {
  group: Group;
  /** Repaints the stickers. */
  redraw(design: Design): void;
  dispose(): void;
}

function disposeTree(root: Object3D): void {
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    (mesh.geometry as BufferGeometry).dispose();
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats as Material[]) {
      (m as MeshStandardMaterial).map?.dispose();
      m.dispose();
    }
  });
}

function solid(hex: string, roughness = 0.5, metalness = 0.05): MeshStandardMaterial {
  return new MeshStandardMaterial({ color: hex, roughness, metalness });
}

function shadowed<T extends Mesh>(m: T): T {
  m.castShadow = true;
  m.receiveShadow = true;
  m.frustumCulled = false;
  return m;
}

/** A transparent layer that carries stickers. It casts no shadow and never hides what is behind it. */
function stickerLayer(geometry: BufferGeometry, texture: CanvasTexture): Mesh {
  const m = new Mesh(
    geometry,
    new MeshStandardMaterial({ map: texture, transparent: true, alphaTest: 0.04, roughness: 0.6, depthWrite: false }),
  );
  m.renderOrder = 2;
  m.frustumCulled = false;
  return m;
}

function addRibbon(group: Group, d: Design, type: BoxType, bodyH: number): void {
  if (d.ribbon === "none") return;
  const mat = solid(COLORS[d.ribbonColor].hex, 0.35, 0.2);
  const lidH = type.lidHeight;
  const width = type.width;
  const depth = type.shape === "cylinder" ? type.width : type.depth;
  const band = Math.min(0.3, Math.max(0.18, Math.min(width, depth) * 0.13));
  const lidW = width + LID_OVERHANG * 2 + PROUD;
  const lidD = depth + LID_OVERHANG * 2 + PROUD;
  const add = (g: BufferGeometry, x: number, y: number, z: number): void => {
    const m = shadowed(new Mesh(g, mat));
    m.position.set(x, y, z);
    group.add(m);
  };
  const lidY = bodyH + lidH / 2;
  if (d.ribbon === "band") {
    const h = Math.min(0.3, bodyH * 0.3);
    if (type.shape === "cylinder") {
      add(new CylinderGeometry(width / 2 + PROUD / 2, width / 2 + PROUD / 2, h, 64), 0, bodyH * 0.5, 0);
    } else {
      add(new BoxGeometry(width + PROUD, h, depth + PROUD), 0, bodyH * 0.5, 0);
    }
    return;
  }
  // cross and bow: one strip running front to back and one running left to right, over the lid and down the sides.
  add(new BoxGeometry(band, bodyH, depth + PROUD), 0, bodyH / 2, 0);
  add(new BoxGeometry(width + PROUD, bodyH, band), 0, bodyH / 2, 0);
  add(new BoxGeometry(band, lidH + PROUD, lidD), 0, lidY, 0);
  add(new BoxGeometry(lidW, lidH + PROUD, band), 0, lidY, 0);
  if (d.ribbon === "bow") {
    const top = bodyH + lidH + PROUD / 2;
    const loop = new TorusGeometry(0.25, 0.07, 14, 32);
    for (const side of [-1, 1]) {
      const m = shadowed(new Mesh(loop.clone(), mat));
      m.position.set(side * 0.27, top + 0.2, 0);
      m.rotation.set(0, 0, side * -0.55);
      m.scale.set(1, 1.15, 1);
      group.add(m);
    }
    loop.dispose();
    add(new SphereGeometry(0.12, 20, 16), 0, top + 0.1, 0);
    for (const side of [-1, 1]) {
      const tail = shadowed(new Mesh(new BoxGeometry(0.1, 0.34, 0.03), mat));
      tail.position.set(side * 0.1, top + 0.01, 0.1);
      tail.rotation.z = side * 0.5;
      group.add(tail);
    }
  }
}

/** Builds the objects for a design. The caller adds `group` to the scene and calls `dispose` when done. */
export function buildPackage(d: Design): BuiltPackage {
  const type = boxAt(d.box);
  const group = new Group();
  const round = type.shape === "cylinder";
  const lidH = type.lidHeight;
  const bodyH = type.height - lidH;
  const width = type.width;
  const depth = round ? type.width : type.depth;
  const lidW = width + LID_OVERHANG * 2;
  const lidD = depth + LID_OVERHANG * 2;
  const lidTop = bodyH + lidH + (d.ribbon === "none" ? 0 : PROUD / 2) + 0.006;

  // --- Body, wrapped in the pattern.
  let body: Mesh;
  if (round) {
    const wrap = makeCanvas(Math.PI * width * PX, bodyH * PX);
    paintWrap(wrap, d);
    const t = makeTexture(wrap);
    t.wrapS = RepeatWrapping;
    const side = new MeshStandardMaterial({ map: t, roughness: 0.55, metalness: 0.02 });
    const cap = solid(COLORS[d.body].hex);
    body = new Mesh(new CylinderGeometry(width / 2, width / 2, bodyH, 64), [side, cap, cap]);
  } else {
    const faceMat = (w: number): MeshStandardMaterial => {
      const c = makeCanvas(w * PX, bodyH * PX);
      paintWrap(c, d);
      return new MeshStandardMaterial({ map: makeTexture(c), roughness: 0.55, metalness: 0.02 });
    };
    const plain = solid(COLORS[d.body].hex);
    // BoxGeometry faces: +x, -x, +y, -y, +z (front), -z (back).
    body = new Mesh(new BoxGeometry(width, bodyH, depth), [
      faceMat(depth),
      faceMat(depth),
      plain,
      plain,
      faceMat(width),
      faceMat(width),
    ]);
  }
  body.position.y = bodyH / 2;
  group.add(shadowed(body));

  // --- Lid.
  const lidGeometry = round
    ? new CylinderGeometry(width / 2 + LID_OVERHANG, width / 2 + LID_OVERHANG, lidH, 64)
    : new BoxGeometry(lidW, lidH, lidD);
  const lid = shadowed(new Mesh(lidGeometry, solid(COLORS[d.lid].hex, 0.45, 0.05)));
  lid.position.y = bodyH + lidH / 2;
  group.add(lid);

  addRibbon(group, d, type, bodyH);

  // --- Sticker layers. Each canvas maps onto its layer as seen from outside the box, with
  // the top of the canvas up on the sides and toward the back on the lid.
  const layers: { canvas: HTMLCanvasElement; texture: CanvasTexture; regions: Partial<Record<FaceId, Region>> }[] = [];
  const layer = (canvas: HTMLCanvasElement, regions: Partial<Record<FaceId, Region>>): CanvasTexture => {
    const texture = makeTexture(canvas);
    layers.push({ canvas, texture, regions });
    return texture;
  };

  if (round) {
    // One canvas round the tube. Angle 0 (u = 0) faces the front, and u grows toward the right side.
    const sides = makeCanvas(Math.PI * width * PX, bodyH * PX);
    const W = sides.width;
    const quarter = W / 4;
    const region = (center: number): Region => ({ x: center * W - quarter / 2, y: 0, w: quarter, h: sides.height, wrap: W });
    const t = layer(sides, { front: region(0), right: region(0.25), back: region(0.5), left: region(0.75) });
    t.wrapS = RepeatWrapping;
    const r = width / 2 + STICKER_OFF;
    const m = stickerLayer(new CylinderGeometry(r, r, bodyH, 64, 1, true), t);
    m.position.y = bodyH / 2;
    group.add(m);

    const top = makeCanvas(lidW * PX, lidW * PX);
    const tt = layer(top, { top: { x: 0, y: 0, w: top.width, h: top.height } });
    const disc = stickerLayer(new CircleGeometry(lidW / 2, 64), tt);
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = lidTop;
    group.add(disc);
  } else {
    const plane = (face: FaceId, w: number, h: number, place: (m: Mesh) => void): void => {
      const c = makeCanvas(w * PX, h * PX);
      const t = layer(c, { [face]: { x: 0, y: 0, w: c.width, h: c.height } });
      const m = stickerLayer(new PlaneGeometry(w, h), t);
      place(m);
      group.add(m);
    };
    plane("front", width, bodyH, (m) => m.position.set(0, bodyH / 2, depth / 2 + STICKER_OFF));
    plane("back", width, bodyH, (m) => {
      m.position.set(0, bodyH / 2, -(depth / 2 + STICKER_OFF));
      m.rotation.y = Math.PI;
    });
    plane("right", depth, bodyH, (m) => {
      m.position.set(width / 2 + STICKER_OFF, bodyH / 2, 0);
      m.rotation.y = Math.PI / 2;
    });
    plane("left", depth, bodyH, (m) => {
      m.position.set(-(width / 2 + STICKER_OFF), bodyH / 2, 0);
      m.rotation.y = -Math.PI / 2;
    });
    plane("top", lidW, lidD, (m) => {
      m.position.set(0, lidTop, 0);
      m.rotation.x = -Math.PI / 2;
    });
  }

  const redraw = (next: Design): void => {
    for (const l of layers) {
      drawStickers(l.canvas, next, l.regions);
      l.texture.needsUpdate = true;
    }
  };
  redraw(d);

  const total = type.height + (d.ribbon === "bow" ? BOW_HEIGHT : 0);
  group.scale.setScalar(Math.min(1, MAX_TOTAL_HEIGHT / total));

  return {
    group,
    redraw,
    dispose() {
      disposeTree(group);
      layers.length = 0;
    },
  };
}

export interface PackageModelProps {
  design: Design;
}

export const PackageModel = forwardRef<PackageHandle, PackageModelProps>(function PackageModel({ design }, ref) {
  const rootRef = useRef<Group>(null);
  const holder = useRef<Group>(null);
  const built = useRef<BuiltPackage | null>(null);
  const born = useRef(0);
  useImperativeHandle(ref, () => ({ get root() { return rootRef.current; } }), []);
  const shape = structureKey(design);
  const stickers = JSON.stringify(design.stickers);

  useEffect(() => {
    const place = holder.current;
    if (!place) return;
    const b = buildPackage(design);
    built.current = b;
    place.add(b.group);
    born.current = performance.now();
    return () => {
      place.remove(b.group);
      b.dispose();
      built.current = null;
    };
    // The package is rebuilt only when its shape or colors change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shape]);

  useEffect(() => {
    built.current?.redraw(design);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stickers, shape]);

  // Ease in over a third of a second after each rebuild.
  useFrame(() => {
    const g = holder.current;
    if (!g || born.current === 0) return;
    const t = Math.min(1, (performance.now() - born.current) / 350);
    const e = 1 - Math.pow(1 - t, 3);
    g.scale.setScalar(0.94 + 0.06 * e);
  });

  return (
    <group ref={rootRef}>
      <group ref={holder} />
    </group>
  );
});
