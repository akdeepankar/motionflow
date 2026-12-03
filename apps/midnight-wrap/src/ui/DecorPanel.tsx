import {
  BOX_TYPES,
  COLORS,
  COLOR_IDS,
  FACE_IDS,
  FACE_NAMES,
  MAX_STICKERS,
  PATTERN_IDS,
  PATTERN_NAMES,
  RIBBON_IDS,
  RIBBON_NAMES,
  STICKERS,
  STICKER_IDS,
  STICKER_SIZE_MAX,
  STICKER_SIZE_MIN,
  type ColorId,
} from "../core/catalog";
import { TABS, TAB_LABELS, targetSticker, type ProductState } from "../core/state";
import { useStore, useStoreState } from "./store-context";

const NUDGE = 0.05;

function Swatches({ selected, onPick, label }: { selected: ColorId; onPick: (c: ColorId) => void; label: string }) {
  return (
    <div className="swatches" role="group" aria-label={label}>
      {COLOR_IDS.map((id) => (
        <button
          key={id}
          type="button"
          className="swatch"
          style={{ background: COLORS[id].hex }}
          aria-label={COLORS[id].name}
          title={COLORS[id].name}
          aria-pressed={selected === id}
          onClick={() => onPick(id)}
        />
      ))}
    </div>
  );
}

function Chips({ items, selected, onPick, label }: { items: string[]; selected: number; onPick: (i: number) => void; label: string }) {
  return (
    <div className="chips" role="group" aria-label={label}>
      {items.map((name, i) => (
        <button key={name} type="button" aria-pressed={selected === i} onClick={() => onPick(i)}>
          {name}
        </button>
      ))}
    </div>
  );
}

function colorOf(p: ProductState): ColorId {
  if (p.tab === "pattern") return p.design.patternColor;
  if (p.tab === "ribbon") return p.design.ribbonColor;
  return p.colorTarget === "lid" ? p.design.lid : p.design.body;
}

/** The decorating controls on the desktop. They mirror the phone's screen for the current step. */
export function DecorPanel() {
  const store = useStore();
  const { product } = useStoreState();
  const d = product.design;
  const dispatch = store.dispatch;
  const step = TABS.indexOf(product.tab) + 1;
  const newest = targetSticker(product);
  return (
    <section className="decor" aria-label={`Step ${step}: ${TAB_LABELS[product.tab]}`}>
      <h2>
        Step {step} of {TABS.length}: {TAB_LABELS[product.tab]}
      </h2>
      {product.tab === "box" ? (
        <Chips
          label="Box type"
          items={BOX_TYPES.map((b) => b.name)}
          selected={d.box}
          onPick={(index) => dispatch({ type: "setBox", index })}
        />
      ) : null}
      {product.tab === "color" ? (
        <>
          <div className="chips" role="group" aria-label="Part to paint">
            <button type="button" aria-pressed={product.colorTarget === "body"} onClick={() => dispatch({ type: "setColorTarget", target: "body" })}>
              Box
            </button>
            <button type="button" aria-pressed={product.colorTarget === "lid"} onClick={() => dispatch({ type: "setColorTarget", target: "lid" })}>
              Lid
            </button>
          </div>
          <Swatches label="Color" selected={colorOf(product)} onPick={(color) => dispatch({ type: "pickColor", color })} />
        </>
      ) : null}
      {product.tab === "pattern" ? (
        <>
          <Chips
            label="Pattern"
            items={PATTERN_IDS.map((p) => PATTERN_NAMES[p])}
            selected={PATTERN_IDS.indexOf(d.pattern)}
            onPick={(index) => dispatch({ type: "setPattern", index })}
          />
          <p className="decor__label">Pattern color</p>
          <Swatches label="Pattern color" selected={d.patternColor} onPick={(color) => dispatch({ type: "pickColor", color })} />
        </>
      ) : null}
      {product.tab === "sticker" ? (
        <>
          <div className="chips" role="group" aria-label="Face of the box">
            {FACE_IDS.map((face) => (
              <button key={face} type="button" aria-pressed={product.stickerFace === face} onClick={() => dispatch({ type: "setFace", face })}>
                {FACE_NAMES[face]}
              </button>
            ))}
          </div>
          <div className="stickers" role="group" aria-label="Stickers">
            {STICKER_IDS.map((kind) => (
              <button key={kind} type="button" title={STICKERS[kind].name} aria-label={`Add ${STICKERS[kind].name}`} onClick={() => dispatch({ type: "addSticker", kind })}>
                {STICKERS[kind].glyph}
              </button>
            ))}
          </div>
          <p className="decor__label">
            {d.stickers.filter((k) => k.face === product.stickerFace).length} on the {FACE_NAMES[product.stickerFace].toLowerCase()} face, {d.stickers.length} of {MAX_STICKERS} in all. Tap a sticker on the phone pad to pick it; otherwise the newest one is edited.
          </p>
          <div className="chips" role="group" aria-label="Move the newest sticker">
            <button type="button" aria-label="Move left" onClick={() => dispatch({ type: "moveSticker", dx: -NUDGE, dy: 0 })}>
              ←
            </button>
            <button type="button" aria-label="Move up" onClick={() => dispatch({ type: "moveSticker", dx: 0, dy: -NUDGE })}>
              ↑
            </button>
            <button type="button" aria-label="Move down" onClick={() => dispatch({ type: "moveSticker", dx: 0, dy: NUDGE })}>
              ↓
            </button>
            <button type="button" aria-label="Move right" onClick={() => dispatch({ type: "moveSticker", dx: NUDGE, dy: 0 })}>
              →
            </button>
          </div>
          <label className="field">
            <span>Size</span>
            <input
              type="range"
              min={STICKER_SIZE_MIN}
              max={STICKER_SIZE_MAX}
              step={0.1}
              value={newest < 0 ? 1 : d.stickers[newest]!.size}
              disabled={newest < 0}
              onChange={(e) => dispatch({ type: "sizeSticker", size: Number(e.target.value) })}
            />
          </label>
          <div className="chips">
            <button type="button" aria-label="Rotate left" disabled={newest < 0} onClick={() => dispatch({ type: "rotateSticker", dir: -1 })}>
              ⟲
            </button>
            <button type="button" aria-label="Rotate right" disabled={newest < 0} onClick={() => dispatch({ type: "rotateSticker", dir: 1 })}>
              ⟳
            </button>
            <button type="button" disabled={newest < 0} onClick={() => dispatch({ type: "removeSticker" })}>
              Remove
            </button>
            <button type="button" disabled={newest < 0} onClick={() => dispatch({ type: "clearStickers" })}>
              Clear
            </button>
          </div>
        </>
      ) : null}
      {product.tab === "ribbon" ? (
        <>
          <Chips
            label="Ribbon"
            items={RIBBON_IDS.map((r) => RIBBON_NAMES[r])}
            selected={RIBBON_IDS.indexOf(d.ribbon)}
            onPick={(index) => dispatch({ type: "setRibbon", index })}
          />
          <p className="decor__label">Ribbon color</p>
          <Swatches label="Ribbon color" selected={d.ribbonColor} onPick={(color) => dispatch({ type: "pickColor", color })} />
        </>
      ) : null}
      <div className="decor__nav">
        <button
          type="button"
          disabled={step === 1}
          onClick={() => dispatch({ type: "setTab", tab: TABS[step - 2]! })}
        >
          Back
        </button>
        <button type="button" onClick={() => dispatch({ type: "cameraReset" })}>
          Recenter
        </button>
        <button type="button" onClick={() => dispatch({ type: "resetAll" })}>
          Start over
        </button>
        <button
          type="button"
          disabled={step === TABS.length}
          onClick={() => dispatch({ type: "setTab", tab: TABS[step]! })}
        >
          Next
        </button>
      </div>
    </section>
  );
}
