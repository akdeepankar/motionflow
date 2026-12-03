/**
 * Backdrop and ground shadow. There is no base under the package: a transparent plane at y = 0
 * shows only the shadow it casts. The backdrop is a large inside-out sphere with a gradient
 * drawn in code.
 */
import { useEffect, useMemo } from "react";
import { BackSide, CanvasTexture, SRGBColorSpace } from "three";

function makeGradient(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 16;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const g = ctx.createLinearGradient(0, 0, 0, canvas.height);
    g.addColorStop(0, "#17181d");
    g.addColorStop(0.55, "#0b0c10");
    g.addColorStop(1, "#050506");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

export function Backdrop() {
  const texture = useMemo(makeGradient, []);
  useEffect(() => () => texture.dispose(), [texture]);

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, 0]} receiveShadow name="ground-shadow">
        <planeGeometry args={[24, 24]} />
        <shadowMaterial transparent opacity={0.38} />
      </mesh>
      <mesh name="backdrop" renderOrder={-1}>
        <sphereGeometry args={[40, 32, 24]} />
        <meshBasicMaterial map={texture} side={BackSide} toneMapped={false} depthWrite={false} />
      </mesh>
    </group>
  );
}
