import * as THREE from 'three';

export function createChamferedRectPath(
  halfW: number,
  halfD: number,
  chamfer: number,
): THREE.Path {
  const c = Math.min(chamfer, halfW * 0.4, halfD * 0.4);
  const path = new THREE.Path();
  path.moveTo(-halfW + c, -halfD);
  path.lineTo(halfW - c, -halfD);
  path.lineTo(halfW, -halfD + c);
  path.lineTo(halfW, halfD - c);
  path.lineTo(halfW - c, halfD);
  path.lineTo(-halfW + c, halfD);
  path.lineTo(-halfW, halfD - c);
  path.lineTo(-halfW, -halfD + c);
  path.closePath();
  return path;
}

export function createChamferedSlabGeometry(
  width: number,
  height: number,
  depth: number,
  chamfer: number,
): THREE.ExtrudeGeometry {
  const halfW = width / 2;
  const halfD = depth / 2;
  const c = Math.min(chamfer, halfW * 0.4, halfD * 0.4);

  const shape = new THREE.Shape();
  shape.moveTo(-halfW + c, -halfD);
  shape.lineTo(halfW - c, -halfD);
  shape.lineTo(halfW, -halfD + c);
  shape.lineTo(halfW, halfD - c);
  shape.lineTo(halfW - c, halfD);
  shape.lineTo(-halfW + c, halfD);
  shape.lineTo(-halfW, halfD - c);
  shape.lineTo(-halfW, -halfD + c);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    steps: 1,
    bevelEnabled: false,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -height / 2, 0);
  geo.computeVertexNormals();
  return geo;
}

export function createChamferedRingGeometry(
  outerW: number,
  outerD: number,
  innerW: number,
  innerD: number,
  height: number,
  outerChamfer: number,
  innerChamfer: number,
): THREE.ExtrudeGeometry {
  const halfW = outerW / 2;
  const halfD = outerD / 2;
  const c = Math.min(outerChamfer, halfW * 0.4, halfD * 0.4);

  const shape = new THREE.Shape();
  shape.moveTo(-halfW + c, -halfD);
  shape.lineTo(halfW - c, -halfD);
  shape.lineTo(halfW, -halfD + c);
  shape.lineTo(halfW, halfD - c);
  shape.lineTo(halfW - c, halfD);
  shape.lineTo(-halfW + c, halfD);
  shape.lineTo(-halfW, halfD - c);
  shape.lineTo(-halfW, -halfD + c);
  shape.closePath();

  const hole = createChamferedRectPath(innerW / 2, innerD / 2, innerChamfer);
  shape.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    steps: 1,
    bevelEnabled: false,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -height / 2, 0);
  geo.computeVertexNormals();
  return geo;
}
