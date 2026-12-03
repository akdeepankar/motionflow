/**
 * The 3D scene: R3F canvas, image-based environment, three-light rig and backdrop,
 * the package and the camera rig. Falls back to a "WebGL is required" message when the
 * renderer cannot be created. The Pairing_Panel is outside this component and stays usable.
 */
import { Canvas, useThree } from "@react-three/fiber";
import { Component, useEffect, useRef, useState, useSyncExternalStore, type ErrorInfo, type ReactNode } from "react";
import { ACESFilmicToneMapping, PCFSoftShadowMap, PMREMGenerator, SRGBColorSpace } from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { PhoneLink } from "../link/phone-link";
import type { Store } from "../store";
import { Backdrop } from "./Backdrop";
import { CameraRig } from "./CameraRig";
import { disposeObject } from "./dispose";
import { registerRoot } from "./registry";
import { PackageModel, type PackageHandle } from "./PackageModel";
import { downloadBlob, snapshotFileName } from "./snapshot";

export const WEBGL_REQUIRED_MESSAGE = "WebGL is required";

export interface SceneProps {
  store: Store;
  link: Pick<PhoneLink, "drainInputs" | "connectedDeviceId">;
}

/** Message shown in place of the canvas when WebGL is unavailable (Requirement 2.10). */
export function WebGLRequired() {
  return (
    <div role="alert" className="webgl-required" style={{ display: "grid", placeItems: "center", height: "100%" }}>
      <p>{WEBGL_REQUIRED_MESSAGE}</p>
    </div>
  );
}

interface BoundaryProps {
  onError: () => void;
  children: ReactNode;
}
/** Catches errors thrown while the canvas renders for the first time. */
class RenderBoundary extends Component<BoundaryProps, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  override componentDidCatch(_error: Error, _info: ErrorInfo): void {
    this.props.onError();
  }
  override render(): ReactNode {
    return this.state.failed ? null : this.props.children;
  }
}

/** Environment from PMREMGenerator + RoomEnvironment, disposed on unmount. */
function Environment() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  useEffect(() => {
    const pmrem = new PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const target = pmrem.fromScene(room, 0.04);
    scene.environment = target.texture;
    return () => {
      if (scene.environment === target.texture) scene.environment = null;
      target.dispose();
      pmrem.dispose();
      disposeObject(room);
    };
  }, [gl, scene]);
  return null;
}

/** Key, fill and rim lights. Fixed: the package is the thing to look at, not the light. */
function Lights() {
  return (
    <>
      <directionalLight
        position={[4, 6.5, 5]}
        intensity={2.3}
        color="#ffffff"
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-left={-4}
        shadow-camera-right={4}
        shadow-camera-top={4}
        shadow-camera-bottom={-4}
        shadow-camera-near={0.5}
        shadow-camera-far={20}
        shadow-bias={-0.0004}
      />
      <pointLight position={[-4, 2, 3]} intensity={0.7} color="#dfe8ff" decay={0} />
      <pointLight position={[0, 3, -5]} intensity={1.1} color="#ffffff" decay={0} />
    </>
  );
}

/** Disposes everything in the scene and the renderer on unmount and on `pagehide`. */
function Cleanup() {
  const scene = useThree((s) => s.scene);
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    const disposeAll = (): void => {
      disposeObject(scene);
      scene.environment = null;
    };
    window.addEventListener("pagehide", disposeAll);
    return () => {
      window.removeEventListener("pagehide", disposeAll);
      disposeAll();
      gl.renderLists.dispose();
    };
  }, [scene, gl]);
  return null;
}

/**
 * Saves a picture of the current view when the store asks for one. The scene is drawn again
 * and copied in the same task, so the copy is never blank, and the file goes to the browser's
 * downloads.
 */
function SnapshotSaver({ store }: { store: Store }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const last = useRef(store.getState().ui.snapshotRequest?.seq ?? 0);
  useEffect(() => {
    return store.subscribe(() => {
      const req = store.getState().ui.snapshotRequest;
      if (!req || req.seq === last.current) return;
      last.current = req.seq;
      try {
        gl.render(scene, camera);
        const name = snapshotFileName(new Date());
        gl.domElement.toBlob((blob) => {
          if (!blob) {
            store.showNotice("Snapshot failed", 3000);
            return;
          }
          downloadBlob(blob, name);
          store.showNotice("Snapshot saved", 2500);
        }, "image/png");
      } catch {
        store.showNotice("Snapshot failed", 3000);
      }
    });
  }, [store, gl, scene, camera]);
  return null;
}

function Contents({ store, link }: SceneProps) {
  const pack = useRef<PackageHandle>(null);
  const design = useSyncExternalStore(
    store.subscribe,
    () => store.getState().product.design,
    () => store.getState().product.design,
  );
  // Hand the package to the registry the CameraRig reads.
  useEffect(() => {
    registerRoot(pack.current?.root ?? null);
    return () => registerRoot(null);
  }, []);
  return (
    <>
      <Environment />
      <Lights />
      <Backdrop />
      <PackageModel ref={pack} design={design} />
      <CameraRig store={store} link={link} />
      <SnapshotSaver store={store} />
      <Cleanup />
    </>
  );
}

export function Scene({ store, link }: SceneProps) {
  const [failed, setFailed] = useState(false);
  const wrapper = useRef<HTMLDivElement>(null);
  const down = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const el = wrapper.current;
    if (!el) return;
    const onFail = (): void => setFailed(true);
    // The event does not bubble, so listen during the capture phase on the wrapper.
    el.addEventListener("webglcontextcreationfailed", onFail, true);
    return () => el.removeEventListener("webglcontextcreationfailed", onFail, true);
  }, [failed]);

  if (failed) return <WebGLRequired />;

  return (
    <div
      ref={wrapper}
      style={{ width: "100%", height: "100%" }}
      onPointerDownCapture={(e) => {
        down.current = { x: e.clientX, y: e.clientY };
      }}
    >
      <RenderBoundary onError={() => setFailed(true)}>
        <Canvas
          shadows={{ type: PCFSoftShadowMap }}
          dpr={[1, 2]}
          camera={{ fov: 35, near: 0.1, far: 100, position: [0, 1.6, 6] }}
          gl={{ antialias: true, toneMapping: ACESFilmicToneMapping, outputColorSpace: SRGBColorSpace }}
        >
          <Contents store={store} link={link} />
        </Canvas>
      </RenderBoundary>
    </div>
  );
}
