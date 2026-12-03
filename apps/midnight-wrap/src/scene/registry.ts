/**
 * Shared handle to the live package object. The Scene registers the product root group;
 * the CameraRig writes its rotation every frame without going through React state.
 */
import type { Object3D } from "three";

export interface SceneRegistry {
  /** Group that carries the product rotation. */
  root: Object3D | null;
}

export const registry: SceneRegistry = { root: null };

export function registerRoot(root: Object3D | null): void {
  registry.root = root;
}
