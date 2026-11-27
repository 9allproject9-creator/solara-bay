// Global game context shared by every system.
export const G = {
  renderer: null,
  scene: null,
  camera: null,
  post: null,

  time: 0,        // real seconds since boot
  simTime: 0,     // simulation seconds (affected by time scale / slow-mo)
  dt: 0,          // simulation delta of the current frame
  rawDt: 0,       // real delta of the current frame
  timeScale: 1,   // user / cheat time scale
  slowmo: 1,      // transient slow motion multiplier (stunts, death)

  mode: 'boot',   // boot | title | play
  paused: false,
  uiOpen: null,   // null | 'phone' | 'map' | 'pause'

  q: null,        // active quality preset object
  settings: {
    quality: 'high',
    sens: 1.0,
    invertY: false,
    fov: 70,
    sfx: 0.8,
    music: 0.55,
    showFps: false,
    blood: true,
    voice: 0.9,
    subtitles: true,
  },
  cheats: {
    god: false,
    infAmmo: false,
    noWanted: false,
    superJump: false,
    explosiveAmmo: false,
    lowGrav: false,
    fastCars: false,
    slowmo: false,
  },

  // systems (filled in at boot)
  atmos: null,
  world: null,
  input: null,
  cam: null,
  fleet: null,
  traffic: null,
  peds: null,
  police: null,
  weapons: null,
  fx: null,
  hud: null,
  audio: null,
  missions: null,
  player: null,

  vehicles: [],   // every live Vehicle
  chars: [],      // every live character controller (player, peds, cops)
};
