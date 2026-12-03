/**
 * Camera rig and per-frame driver. Owns OrbitControls and, once per frame, drains the
 * phone input queue, applies it to the store, and moves the camera and the product.
 */
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { MathUtils, Vector3 } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
  DEFAULT_POSE,
  DIST_MAX,
  DIST_MIN,
  POLAR_MAX,
  POLAR_MIN,
  clampPose,
  distanceToZoom,
  stepOrbit,
  tweenPose,
  zoomToDistance,
  type CameraPose,
} from "../core/camera";
import { coalesceFrame } from "../core/coalesce";
import { applyGyro, applyTouchStick, productAngles } from "../core/rotation";
import { routeInput } from "../core/router";
import type { PhoneLink } from "../link/phone-link";
import type { Store } from "../store";
import { registry } from "./registry";

export interface CameraRigProps {
  store: Store;
  link: Pick<PhoneLink, "drainInputs" | "connectedDeviceId">;
}

const TWEEN_S = 0.6;
const IDLE_AFTER_S = 8;
const IDLE_DEG_PER_S = 12;
const DT_MAX = 0.1;
const CONTINUOUS = new Set(["orbit", "rotate", "zoom.level", "sticker.move", "sticker.size", "motion"]);
/** How far a held MOVE stick slides a sticker, as a fraction of the face per second. */
const STICKER_SLIDE_PER_S = 0.45;
const isContinuous = (name: string): boolean => CONTINUOUS.has(name);

const rad = MathUtils.degToRad;
const deg = MathUtils.radToDeg;

function poseOf(position: Vector3, target: Vector3): CameraPose {
  const offset = position.clone().sub(target);
  const distance = offset.length();
  const polar = distance > 0 ? deg(Math.acos(MathUtils.clamp(offset.y / distance, -1, 1))) : DEFAULT_POSE.polar;
  const azimuth = deg(Math.atan2(offset.x, offset.z));
  return { azimuth, polar, distance, target: [target.x, target.y, target.z] };
}

function placeCamera(position: Vector3, target: Vector3, pose: CameraPose): void {
  const p = clampPose(pose);
  target.set(p.target[0], p.target[1], p.target[2]);
  const polar = rad(p.polar);
  const azimuth = rad(p.azimuth);
  position.set(
    target.x + p.distance * Math.sin(polar) * Math.sin(azimuth),
    target.y + p.distance * Math.cos(polar),
    target.z + p.distance * Math.sin(polar) * Math.cos(azimuth),
  );
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
    : false;
}

interface Tween {
  from: CameraPose;
  to: CameraPose;
  t: number;
}

export function CameraRig({ store, link }: CameraRigProps) {
  const camera = useThree((s) => s.camera);
  const dom = useThree((s) => s.gl.domElement);
  const controlsRef = useRef<OrbitControls | null>(null);
  const tweenRef = useRef<Tween | null>(null);
  /** Camera distance the zoom is gliding to, or null when there is none. */
  const zoomGoalRef = useRef<number | null>(null);
  const idleRef = useRef({ sinceInput: 0, idleYaw: 0 });
  const seqRef = useRef({
    camera: store.getState().ui.cameraRequest?.seq ?? 0,
    zoom: store.getState().ui.zoomRequest?.seq ?? 0,
  });
  const gyroRef = useRef<{ device: string | null; lastTs: number | null }>({ device: null, lastTs: null });
  const reducedRef = useRef(prefersReducedMotion());

  useEffect(() => {
    const query =
      typeof window !== "undefined" && typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;
    const onChange = (): void => {
      reducedRef.current = query?.matches ?? false;
    };
    query?.addEventListener("change", onChange);
    return () => query?.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    const controls = new OrbitControls(camera, dom);
    controls.enableDamping = true;
    controls.dampingFactor = 0.12;
    controls.minPolarAngle = rad(POLAR_MIN);
    controls.maxPolarAngle = rad(POLAR_MAX);
    controls.minDistance = DIST_MIN;
    controls.maxDistance = DIST_MAX;
    controls.enablePan = false;
    placeCamera(camera.position, controls.target, DEFAULT_POSE);
    controls.update();
    const onStart = (): void => {
      tweenRef.current = null;
      idleRef.current.sinceInput = 0;
      idleRef.current.idleYaw = 0;
    };
    controls.addEventListener("start", onStart);
    controlsRef.current = controls;
    return () => {
      controls.removeEventListener("start", onStart);
      controls.dispose();
      controlsRef.current = null;
    };
  }, [camera, dom]);

  useFrame((_, rawDt) => {
    const controls = controlsRef.current;
    if (!controls) return;
    const dt = Math.min(Math.max(rawDt, 0), DT_MAX);
    const reduced = reducedRef.current;
    const idle = idleRef.current;
    let hadInput = false;

    // 1. Drain, coalesce, route and dispatch phone input.
    const batch = coalesceFrame(link.drainInputs(), isContinuous);
    if (batch.length > 0) hadInput = true;
    const gyro = gyroRef.current;
    if (gyro.device !== link.connectedDeviceId) {
      gyro.device = link.connectedDeviceId;
      gyro.lastTs = null;
    }
    for (const input of batch) {
      const ui = store.getState().ui;
      // Check against what the phone shows now: a selected sticker adds the size dial, for one.
      const layout = store.activeLayout();
      const results = routeInput(
        { wire: ui.wire, layout, connectedDeviceId: link.connectedDeviceId, state: store.getState().product },
        input,
      );
      for (const routed of results) {
        if (routed.kind === "gyro") {
          const gap =
            routed.timestampMs !== null && gyro.lastTs !== null ? (routed.timestampMs - gyro.lastTs) / 1000 : 0;
          if (routed.timestampMs !== null) gyro.lastTs = routed.timestampMs;
          const s = store.getState().ui;
          store.setRotation(applyGyro(s.rotation, routed, gap, s.motionSensitivity));
          store.noteSample();
        } else {
          store.applyRouted(routed);
        }
      }
    }

    const ui = store.getState().ui;
    const orbitStick = ui.held.orbit;
    const rotateStick = ui.held.rotate;
    const moveStick = ui.held.move;
    if (moveStick.x !== 0 || moveStick.y !== 0) {
      hadInput = true;
      // Pushing the stick up moves the sticker up, and the face's y axis points down.
      store.dispatch({
        type: "moveSticker",
        dx: moveStick.x * STICKER_SLIDE_PER_S * dt,
        dy: -moveStick.y * STICKER_SLIDE_PER_S * dt,
      });
    }
    if (orbitStick.x !== 0 || orbitStick.y !== 0 || rotateStick.x !== 0 || rotateStick.y !== 0) hadInput = true;

    // 2. Camera: held orbit stick, requests, zoom.
    const current = (): CameraPose => poseOf(camera.position, controls.target);

    if (ui.cameraRequest && ui.cameraRequest.seq !== seqRef.current.camera) {
      seqRef.current.camera = ui.cameraRequest.seq;
      const from = current();
      const to = clampPose(DEFAULT_POSE);
      if (to) {
        hadInput = true;
        if (reduced) {
          tweenRef.current = null;
          placeCamera(camera.position, controls.target, to);
        } else {
          tweenRef.current = { from, to, t: 0 };
        }
      }
    }

    if (ui.zoomRequest && ui.zoomRequest.seq !== seqRef.current.zoom) {
      seqRef.current.zoom = ui.zoomRequest.seq;
      tweenRef.current = null;
      if (reduced) {
        placeCamera(camera.position, controls.target, { ...current(), distance: zoomToDistance(ui.zoomRequest.value) });
      } else {
        // Glide to the new distance, so a turning dial zooms continuously instead of in steps.
        zoomGoalRef.current = zoomToDistance(ui.zoomRequest.value);
      }
      hadInput = true;
    }
    if (tweenRef.current !== null) zoomGoalRef.current = null;
    if (zoomGoalRef.current !== null && tweenRef.current === null) {
      const pose = current();
      const gap = zoomGoalRef.current - pose.distance;
      if (Math.abs(gap) < 0.002) {
        placeCamera(camera.position, controls.target, { ...pose, distance: zoomGoalRef.current });
        zoomGoalRef.current = null;
      } else {
        placeCamera(camera.position, controls.target, { ...pose, distance: pose.distance + gap * (1 - Math.exp(-dt * 12)) });
      }
      hadInput = true;
    }

    const tween = tweenRef.current;
    if (tween) {
      tween.t += dt / TWEEN_S;
      placeCamera(camera.position, controls.target, tweenPose(tween.from, tween.to, tween.t));
      if (tween.t >= 1) tweenRef.current = null;
    } else if (orbitStick.x !== 0 || orbitStick.y !== 0) {
      placeCamera(camera.position, controls.target, stepOrbit(current(), orbitStick, dt));
    }

    controls.update();
    store.setZoom(distanceToZoom(camera.position.distanceTo(controls.target)));

    // 3. Rotation accumulators from the touch stick.
    if (rotateStick.x !== 0 || rotateStick.y !== 0) {
      const s = store.getState().ui;
      store.setRotation(applyTouchStick(s.rotation, rotateStick, dt, s.motionSensitivity));
    }

    // 4. Idle rotation.
    if (hadInput) {
      idle.sinceInput = 0;
      idle.idleYaw = 0;
    } else {
      idle.sinceInput += dt;
      if (!reduced && idle.sinceInput > IDLE_AFTER_S) idle.idleYaw = (idle.idleYaw + IDLE_DEG_PER_S * dt) % 360;
    }

    // 5. Product rotation.
    const angles = productAngles(store.getState().ui.rotation);
    const root = registry.root;
    if (root) {
      root.rotation.set(0, -rad(angles.yaw + idle.idleYaw), rad(angles.pitch));
    }
  });

  return null;
}
