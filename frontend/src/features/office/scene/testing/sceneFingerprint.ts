import * as THREE from 'three';

/** Stable render/resource graph fingerprint, excluding Three.js instance identifiers. */
export async function sceneFingerprint(root: THREE.Object3D): Promise<string> {
  const seen = new WeakSet<object>();
  const encode = (value: unknown): unknown => {
    if (value === null || typeof value !== 'object') {
      return typeof value === 'function' ? undefined : value;
    }
    if (seen.has(value)) return 'shared';
    seen.add(value);
    if (ArrayBuffer.isView(value)) {
      return Array.from(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
    }
    if (Array.isArray(value)) return value.map(encode);
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => !['uuid', 'id', 'parent', '_listeners'].includes(key))
        .map(([key, entry]) => [key, encode(entry)]),
    );
  };
  const nodes: unknown[] = [];
  root.traverse((node) => {
    nodes.push({
      type: node.type,
      name: node.name,
      position: node.position.toArray(),
      quaternion: node.quaternion.toArray(),
      scale: node.scale.toArray(),
      matrixAutoUpdate: node.matrixAutoUpdate,
      visible: node.visible,
      castShadow: node.castShadow,
      receiveShadow: node.receiveShadow,
      renderOrder: node.renderOrder,
      userData: encode(node.userData),
      children: node.children.length,
      geometry: node instanceof THREE.Mesh ? encode(node.geometry) : undefined,
      material: node instanceof THREE.Mesh ? encode(node.material) : undefined,
      light: node instanceof THREE.Light ? encode({
        color: node.color,
        intensity: node.intensity,
        shadow: 'shadow' in node ? node.shadow : undefined,
      }) : undefined,
    });
  });
  const bytes = new TextEncoder().encode(JSON.stringify(nodes));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
