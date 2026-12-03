import { useEffect, useRef, useState } from "react";
import { Scene } from "./Scene";
import { FxLayer, GameOverOverlay, PairingOverlay, PauseOverlay, PlayHud, SoundHint } from "./Ui";
import type { GameSession } from "./session";
import { WEAPONS } from "./layouts";

/** Pointer movement under this many pixels counts as a click, not a drag. */
const DRAG_PX = 5;

export function App({ session }: { session: GameSession }) {
  const [hud, setHud] = useState(() => session.snapshot());
  const drag = useRef<{ x: number; y: number; moved: number } | null>(null);

  useEffect(() => {
    const id = setInterval(() => setHud(session.snapshot()), 100);
    return () => clearInterval(id);
  }, [session]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      session.noteInteraction();
      if (e.repeat) return;
      if (e.code === "Space" || e.code === "Enter") {
        e.preventDefault();
        if (e.code === "Enter") {
          session.startRun();
          session.playAgain();
        } else if (session.weapon === "bow") session.startKeyDraw();
        else session.pressFire();
      } else if (e.code === "Escape" || e.code === "KeyP") session.togglePause();
      else if (e.code === "KeyR") session.reloadNow();
      else if (e.code === "KeyC") session.recenter();
      else if (e.code === "KeyQ") session.setWeapon(WEAPONS[(WEAPONS.indexOf(session.weapon) + 1) % WEAPONS.length]!);
      else if (/^Digit[1-4]$/.test(e.code)) session.setWeapon(WEAPONS[Number(e.code.slice(5)) - 1]!);
    };
    // WASD walks. Keys held down are tracked so diagonals and releases work.
    const held = new Set<string>();
    const sendMove = (): void =>
      session.setMove(
        (held.has("KeyD") ? 1 : 0) - (held.has("KeyA") ? 1 : 0),
        (held.has("KeyW") ? 1 : 0) - (held.has("KeyS") ? 1 : 0),
      );
    const onMoveDown = (e: KeyboardEvent) => {
      if (!["KeyW", "KeyA", "KeyS", "KeyD"].includes(e.code)) return;
      held.add(e.code);
      sendMove();
    };
    const onMoveUp = (e: KeyboardEvent) => {
      if (e.code === "Space") session.endKeyDraw();
      if (held.delete(e.code)) sendMove();
    };
    const onBlur = () => {
      held.clear();
      sendMove();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keydown", onMoveDown);
    window.addEventListener("keyup", onMoveUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keydown", onMoveDown);
      window.removeEventListener("keyup", onMoveUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [session]);

  const paused = hud.pause.byPlayer || hud.pause.byPhone;
  const playing = hud.phase === "playing" && !paused;
  // The pairing overlay wins when the phone has gone away, even if the player also paused.
  const showPairing = hud.pause.byPhone || hud.phase === "lobby";
  const showPause = hud.pause.byPlayer && !showPairing;
  const showOver = hud.phase === "over" && !paused;

  return (
    <div
      className="game"
      onPointerDown={(e) => {
        session.noteInteraction();
        if ((e.target as HTMLElement).closest("button, input, summary, details, label")) return;
        drag.current = { x: e.clientX, y: e.clientY, moved: 0 };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const dx = e.clientX - d.x;
        const dy = e.clientY - d.y;
        d.x = e.clientX;
        d.y = e.clientY;
        d.moved += Math.abs(dx) + Math.abs(dy);
        session.lookPixels(dx, dy);
      }}
      onPointerUp={() => {
        const d = drag.current;
        drag.current = null;
        if (d && d.moved < DRAG_PX && playing) session.pressFire();
      }}
    >
      <Scene session={session} />
      <div className="ui">
        {hud.phase !== "lobby" && <FxLayer session={session} />}
        {playing && <PlayHud hud={hud} session={session} />}
        {showPairing && <PairingOverlay hud={hud} session={session} />}
        {showPause && <PauseOverlay hud={hud} session={session} />}
        {showOver && <GameOverOverlay hud={hud} session={session} />}
        <SoundHint hud={hud} />
      </div>
    </div>
  );
}
