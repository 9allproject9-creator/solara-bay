// Reflection probe: a small cube map of the street around the player (sky, ground, building facades, water),
// so car paint and glass mirror the city instead of only the sky. One cube face is rendered per frame (six
// frames for a full refresh, then the blurred PMREM is rebuilt), only objects on PROBE_LAYER take part, and the
// shadow map from the main render is reused, so it costs a few dozen draw calls per frame.
import * as THREE from 'three';

export const PROBE_LAYER = 3;

export class ReflectionProbe {
  constructor(renderer, scene, size = 128) {
    this.r = renderer;
    this.scene = scene;
    this.rt = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: false });
    this.rt.texture.name = 'reflectionProbe';
    this.cam = new THREE.CubeCamera(0.5, 1200, this.rt);
    this.cam.coordinateSystem = renderer.coordinateSystem;
    this.cam.updateCoordinateSystem();
    for (const c of this.cam.children) c.layers.set(PROBE_LAYER);
    this.face = 0;
    this.ready = false;
    this.users = [];
    // the sky's "environment pass" switch (set by main.js): while a face renders the sky leaves out the stars and
    // dims the sun and moon discs. The sun and moon lights already put their own highlights on the cars, and a
    // disc this small comes out of the cube map as a bright square glowing on curved glass.
    this.envPass = null;
  }

  // objects that show up in reflections
  include(obj) { if (obj) { obj.layers.enable(PROBE_LAYER); (this.members || (this.members = [])).push(obj); } }

  // materials that reflect the probe (switched over once the first full cube exists)
  use(mat, intensity = 1) { this.users.push([mat, intensity]); if (this.ready) this.apply(mat, intensity); }
  apply(mat, intensity) { mat.envMap = this.rt.texture; mat.envMapIntensity = intensity; mat.needsUpdate = true; }

  update(center) {
    const r = this.r, scene = this.scene;
    // a face every other frame (a full refresh every 12 frames, a fifth of a second)
    this.tick = (this.tick || 0) + 1;
    if (this.tick & 1) return;
    if (this.face === 0) { this.cam.position.copy(center); this.cam.updateMatrixWorld(true); }
    // render only the members (plus every light, so the shader variants match the main view) instead of walking
    // the whole scene graph: the children list is swapped for the duration of the face
    if (!this.list || (this.tick % 600) === 0) this.list = [...(this.members || []), ...scene.children.filter((o) => o.isLight)];
    const kids = scene.children;
    const prevRT = r.getRenderTarget(), prevAuto = r.shadowMap.autoUpdate, prevMat = scene.matrixWorldAutoUpdate;
    r.shadowMap.autoUpdate = false;
    scene.matrixWorldAutoUpdate = false;
    scene.children = this.list;
    const ep = this.envPass;
    if (ep) ep.value = 1;
    try {
      r.setRenderTarget(this.rt, this.face);
      r.render(scene, this.cam.children[this.face]);
    } finally {
      if (ep) ep.value = 0;
      scene.children = kids;
      r.setRenderTarget(prevRT);
      r.shadowMap.autoUpdate = prevAuto;
      scene.matrixWorldAutoUpdate = prevMat;
    }
    this.face = (this.face + 1) % 6;
    if (this.face === 0) {
      this.rt.texture.needsPMREMUpdate = true;
      if (!this.ready) { this.ready = true; for (const [m, k] of this.users) this.apply(m, k); }
    }
  }
}
