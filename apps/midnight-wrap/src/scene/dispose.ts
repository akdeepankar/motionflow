/** Disposes geometries, materials and textures under an Object3D. */
import { Material, Texture, type Object3D } from "three";

function disposeMaterial(material: Material): void {
  for (const value of Object.values(material)) {
    if (value instanceof Texture) value.dispose();
  }
  material.dispose();
}

export function disposeObject(root: Object3D): void {
  root.traverse((obj) => {
    const withGeo = obj as Object3D & { geometry?: { dispose?: () => void } };
    withGeo.geometry?.dispose?.();
    const mat = (obj as Object3D & { material?: Material | Material[] }).material;
    if (Array.isArray(mat)) mat.forEach(disposeMaterial);
    else if (mat) disposeMaterial(mat);
  });
}
