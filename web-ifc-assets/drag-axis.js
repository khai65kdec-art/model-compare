// How a mouse drag moves a section handle, for the cut planes and Section Box (Compare / View) and the Clash box.
// The handle always follows the mouse, whatever the zoom and the view angle, and the arrow drawn on it (axisOnScreen
// gives both) shows which way pushes that side outwards.
import * as THREE from 'three';

const HEAD_ON = 0.1;     // the axis points (nearly) at the viewer: its direction on the screen says nothing
const MIN_SPEED = 0.2;   // a strongly foreshortened axis moves at most 5x faster than one seen from the side

const vp = new THREE.Vector3();
const vd = new THREE.Vector3();

/**
 * Screen direction of the world axis `d` (unit vector) at the world point `p`, on a w x h px view.
 * { x, y }: unit vector in px, y down; pxPerUnit: px the mouse travels per metre along `d`;
 * full: the same for an axis seen from the side.
 */
export function axisOnScreen(camera, p, d, w, h) {
  camera.updateMatrixWorld();
  vp.copy(p).applyMatrix4(camera.matrixWorldInverse);
  vd.copy(d).transformDirection(camera.matrixWorldInverse);
  const depth = Math.max(-vp.z, camera.near);
  const e = camera.projectionMatrix.elements;
  const fx = e[0] * w / 2, fy = e[5] * h / 2;
  const full = fy / depth;                                   // px per metre for an axis seen from the side
  const x = fx * (vd.x * depth + vp.x * vd.z) / (depth * depth);
  const y = -fy * (vd.y * depth + vp.y * vd.z) / (depth * depth);
  const len = Math.hypot(x, y);
  if (len > full * HEAD_ON) return { x: x / len, y: y / len, pxPerUnit: Math.max(len, full * MIN_SPEED), full };
  // Head-on. Vertical axis: mouse up = up. Other axes: mouse up = away from the viewer, mouse down = towards the
  // viewer. Both are what a view from slightly above shows, so nothing flips when the model is turned a little.
  const up = Math.abs(d.y) > 0.7 ? d.y > 0 : vd.dot(vp) > 0;
  return { x: 0, y: up ? -1 : 1, pxPerUnit: full, full };
}

/** Metres along the axis for a mouse move of dx, dy px. */
export const dragAlong = (axis, dx, dy) => (dx * axis.x + dy * axis.y) / axis.pxPerUnit;

/**
 * Turning about the vertical axis through `centre` by dragging a knob that stands for the world point `knob`: that
 * point follows the mouse. Returns (dx, dy) in px since the start -> angle in radians. w x h: the view in px.
 */
export function turnByDrag(camera, centre, knob, w, h) {
  camera.updateMatrixWorld();
  const arm = knob.clone().sub(centre).setY(0);
  const view = knob.clone().sub(camera.position).normalize();
  if (Math.abs(view.y) < 0.25) {
    // seen from the side the circle is almost a line: go along the direction in which the knob sets off
    const axis = axisOnScreen(camera, knob, new THREE.Vector3(arm.z, 0, -arm.x).normalize(), w, h);
    const radius = arm.length() * axis.full;               // px; no speed-up, or a small move would run past the edge of the circle
    return (dx, dy) => (dx * axis.x + dy * axis.y) / radius;
  }
  const ray = new THREE.Raycaster();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -knob.y);
  const hit = new THREE.Vector3();
  const at = knob.clone().project(camera);
  let last = Math.atan2(-arm.z, arm.x), sum = 0;
  return (dx, dy) => {
    ray.setFromCamera(new THREE.Vector2(at.x + dx / w * 2, at.y - dy / h * 2), camera);
    if (!ray.ray.intersectPlane(plane, hit)) return sum;   // above the horizon
    const a = Math.atan2(-(hit.z - centre.z), hit.x - centre.x);
    let step = a - last;
    step -= Math.round(step / (2 * Math.PI)) * 2 * Math.PI;
    last = a;
    sum += step;
    return sum;
  };
}
