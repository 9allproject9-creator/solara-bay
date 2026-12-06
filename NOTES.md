# Solara Bay — dev notes

Original open-world action sandbox (all original names/art). Three.js r170, bundled by `node build.mjs`
(src/main.js -> dist/index.html with jsDelivr import map; dist/dev.html uses local node_modules;
docs/index.html = copy of dist/index.html for GitHub Pages).
Dev server: `npm run dev` (node server.mjs, port 5173, "/" -> dist/dev.html).

## Layout
- core/: state.js (global G), math.js, config.js (quality presets, controls list)
- engine/: renderer.js (composer: MSAA HDR -> bloom -> grade -> output -> fxaa), atmosphere.js (time, sky shader,
  sun/moon, PMREM env, weather, rain, lightning), shaderlib.js (ATMO shared uniforms, fog chunk override, noise,
  street light pools, signal phase GLSL), input.js, camera.js (CameraRig)
- world/: layout.js (grid constants CELL=100, N=7, roads at k*100, groundHeight, signals, districts, block plan),
  ground.js (roads/slabs/beach/ocean shaders), buildings.js (procedural facade shader, GeoAcc, chunked merge),
  props.js (instanced lamps, signals, trees, palms, benches, hydrants, signs, billboards; breakables),
  collision.js (StaticWorld grid: boxes + cylinders, raycast, resolveCircle), textures.js, world.js
- vehicles/: specs.js (VTYPES), models.js (extruded bodies), vehicle.js (physics + collisions), fleet.js
  (instanced rendering per type, wheels, beams, blobs, headlights), heli.js
- actors/: humanoid.js (skinned procedural human + animator), actor.js (physics base), player.js
- ai/: traffic.js (lanes, Driver), peds.js (Ped, Peds), police.js (heat, PoliceDriver, Cop, roadPath)
- combat/weapons.js, fx/fx.js, ui/hud.js, ui/phone.js, audio/audio.js + radio.js, game/missions.js

## Conventions
- heading h: forward = (sin h, cos h); right = (-cos h, sin h); left-positive yaw; car local +X = left side.
- Vehicle.local(lx, lz): lx = left offset, lz = forward offset.
- All materials go through atmoMat(mat, key, patch) so the shared fog/time uniforms exist.

## Round 2 tasks (user request 2026-11-27)
1. wanted stars instead of diamonds; blood fx (particles, decals, pools; toggle in settings)
2. English NPC voice lines (speechSynthesis) + Korean subtitles; dialogue triggers everywhere
3. car door animation + carjack (open door, pull driver out, throw, get in, close); visible drivers, interiors
4. better humans (male/female variants, clothes, hair, faces) + better animations
5. buildings: interior-mapped windows, balconies, awnings, details
6. enterable shops (store w/ robbery, gun shop, clothes, diner, safehouse save/sleep) + shop menu UI
7. test, optimize, republish

## Round 2 status (done)
- HUD wanted stars (SVG) + pop animation; blood fx (fx.blood / bloodPool, settings.blood toggle)
- audio/speech.js (Web Speech API English voices, mumble fallback) + game/dialogue.js (Korean subtitles); hooks in
  peds (hitByCar, nearMiss, bump, panic, ambient/phone, jacked), traffic (honk, crashed), police (freeze, pursuit
  loudspeaker, shoot, lost radio, arrest), player (playerJack, playerRob), taxi, shop staff greetings/robbery
- humanoid.js rewritten: lofted smooth-skinned bodies (tube()/capFan), variants (sex, hair, top, bottom, shoes,
  beard, glasses, bag, heavy), flat-varying clothing ids, idle styles, talk/angry gestures, actions
  (reach, yank, pulled, enter, handsup), new sit pose
- car doors: models.buildDoorParts (door panel, door glass, dark opening, interior hull, seat, doorPoint), fleet
  door instancing (hinge rotation via v.doorL/v.doorTarget), NPC driver busts, semi-transparent glass
- player enter/exit sequences (walk around car -> open -> pull driver (peds.jackStart / updateJacked) -> get in ->
  close; exit: open -> climb out -> close), player visible in the driver seat (carPoint)
- facade shader: interior mapping (roomColor) for all windows + shop fronts
- world/interiors.js: 8 enterable shops (SHOPS in layout.js), sliding doors, staff (peds.spawnStaff), robbery flow,
  ui/shop.js menus + saveGame/loadGame (localStorage 'solara.save'), E key interaction
- debug: window.__frame(), window.__shot(name) -> POST /__shot (server.mjs saves shots/*.jpg), G.__fixedDt

## Round 3 (user request 2026-11-27, continuing)
Asked: loot bodies; almost every shop/building enterable with real interiors; NPC lines too repetitive; NPC
walking / car entry awkward; many more cars + people, friends walking together, street fights; NPC talks
back when stared at ("왜 시비야? 뭘 쳐다봐? 나랑 싸울래?"); real car interior when opening the door; city
too repetitive (add variety, GTA6-like); 6-star wanted with more police, helicopters, military.
### Done
- dialogue.js rewritten (~450 lines, shuffle bags in speech.js, gender filter g:'f'|'m', opts.line, returns duration),
  CONVOS (two-person conversations), stare*, argue/fight/crowd, mugging, vendor, radio2..6, soldierShout, shop greets
- peds.js rewritten: lanes (LANE_C 39.4 +- 0.72 by dir), signal-aware crossing (redLeft on G.simTime), groups
  (leader + 'follow' slots), activities (window/phone/smoke/drink/bench via props.nearBench), stare escalation
  (onStared: notice -> angry -> threat/scared -> fight), aim reactions (handsup + flee), soft avoidance, loot
  (makeLoot / lootable / witnessLoot), car door sequences startCar(v,'L'|'R','enter'|'exit') + 'riding' state,
  sim-time punches (hitAt), LOD (half-rate animation beyond 55 m, G.frame)
- scenes.js: Brawl (argue -> fight -> KO, crowd film/cheer), Mugging (hero reward), DropOff / PickUp (curb,
  passenger door 'R'), Vendors (carts near parks/plazas/promenade)
- humanoid poses: kneel, cheer, film, guard, smoke/drink, wave, dance, browse, type, workout, lean, point;
  Pm.look (head turn), Pm.bench (hands on thighs), Pm.drunk
- player: E = search body (state 'loot', takeLoot gives cash/ammo/heal/ticket), hud.actionPrompt
- police.js rewritten: 6 stars (LEVELS 6), units [0,2,3,5,6,8,8], helis 1 at 3*, 2 at 5*, army heli at 6*;
  5* held 55 s -> 6* (army jeeps 'army' with Soldiers, 'tank' with TankDriver firing TANK_GUN shells);
  cops exit through doors (deploy), walk back + board (crewBoarded) after heat clears
- specs: army, tank; models: buildTankModel (+turret instanced in fleet, v.turretYaw); heli army variant
- taxi passengers walk to the passenger door and get in / out; config counts raised (ultra 66 peds / 50 cars)
### Next
- car interiors (seats, dash, wheel, console) + right door instancing (v.doorRTarget) + better drivers
- enterable ground-floor units in almost all buildings (facade discard + streamed interiors), roofs
- city variety (residential houses, gas stations, construction crane, Ferris wheel pier, rooftop details)
- car interiors done (models.buildDoorParts: cabin/glow/wheel/doorIn + mirrored R door parts, ap rect; body deck over
  the cabin removed with dropTris; fleet: per-type apertureMat cuts the door hole while open (aDoor attr), DriverPool
  = skinned drivers in the 12 nearest NPC cars, cockpit camera (cam.mode 2, near 0.06), tank turret/cannon for player)
- police fixes: wrecked units don't count, nav = lane Driver with goal-directed turns + siren (runs reds, lane -1
  overtakes), curbside stop for on-foot suspects, boxes-only LOS (collision.los(..., true)), unstuck relocate
- traffic: abandoned cars cleaned up out of view (v.abT), fewer crash bail-outs, gentler hold
- published v3 (intermediate) to the same artifact URL
- enterable ground floors (world/units.js + unitkinds.js): buildings.js allocates 1-2 units per building on the longest
  street face (u.F frame, uw x ud, doorA), facade shader discards the storefront of active units (aCut/aCutId + UNITS_U),
  collision = lowest tier minus unit holes + storefront with door gap; roofs are walkable (statics.addFloor/floorAt,
  parapet boxes); 22 kinds with per-kind furniture (Kit), patterned surfaces shader, merged layers (solid/glow/glass/
  metal) + instanced sliding doors; staff + patrons ('patron' state), menus (shop.js menu ids), robbery (bank = bankrob),
  lobbies: elevator <-> roof hut (Units.ride); static neon signs atlas, awnings, roof huts
- city variety (world/landmarks.js): BT.HOUSES suburbs (STYLE.HOUSE walls, gable roofs, garages, driveways, pools,
  driveway parking spots), BT.GAS stations (canopy/pumps/pylon; store = unit kind 'store'), BT.SITE construction site
  (walkable concrete frame + stairs, animated tower crane), BT.STADIUM, pier with rotating Ferris wheel at x~121 z 716-828
- drinks set P.tipsy (camera sway); controls text updated

## Round 4 (user request): stutter fix, story mode + free mode, much more detailed / realistic map
### Done
- stutter: humanoid geometry shared per variant (VARIANT_POOL of 110 + GEO_CACHE), skeleton.dispose() on ped removal
  (bone-texture + geometry leak was growing GPU memory every spawn), frame() wrapped in try/catch (an exception used to
  stop setAnimationLoop forever = "game suddenly stops"), webglcontextlost/restored handling, units use per-interior
  meshes (no full re-merge/upload). Result: median 6.7 ms, no >28 ms frames while moving.
### Plan (map)
- facade material variety (brick / stone / stucco / concrete panels / metal), ribbon windows; details mesh per chunk:
  cornices, balconies, deco fins (+neon), fire escapes, window ACs, water towers, rooftop pools / helipads / crowns
- composite forms (L / twin towers / pyramid crowns), landmark observation tower downtown
- district archetypes: old town brick, art district murals, marina balconies, beach deco hotels with porches
- new areas: container port + gantry cranes + cargo ship, marina docks + yachts, lighthouse, central park lake
- street detail: bus shelters, street-name signs, planters, newspaper boxes, dumpsters in alleys
### Plan (story)
- title: 스토리 모드 / 자유 모드; Story class with chapters (talk / goto / rob / lose heat / kill / collect / escort),
  hostile Thug peds, mission HUD, fail/retry, localStorage progress
### Done (round 4, continued)
- buildings: wall materials via aMat attr (vMat.x 1 brick / 2 limestone / 3 precast / 4 ribbed metal / 5 stucco / 6 mural;
  vMat.y 1 ribbon / 2 tall classic / 3 blank industrial), district archetypes (old town brick + fire escapes + water towers,
  art district brick/lofts + murals, heights luxury glass balconies + rooftop pools, marina white balconies, downtown
  classic/modern/glass + lit crowns, pyramid caps, helipads, twin towers + sky bridge, midtown L-slabs on podiums),
  DetAcc detail meshes per chunk (cornices, ACs aligned to windows, balconies, deco fins with neon)
- NaN fix: mission marker pow(1-vUv.y) went negative under MSAA -> bloom blacked out half the screen; SanitizeShader pass
  before bloom scrubs NaN/Inf
- carjack fix: Vehicle.parkBrake (held / driverless cars never turn brake into reverse); Driver.hold, police deploy /
  standoff, exit sequence, jackStart set it; grab limited to < 11 m/s and the walk stage waits 1.6 s before giving up
- crash damage (fleet.js): aDentA/B/C + aDmg instanced attrs on paint/glass/trim/doors; vertex crumple toward the centre,
  facet normals, scraped paint, voronoi shattered glass (holes), bumpers sag then drop off (trim region), broken lights,
  Debris instanced pieces (paint chips, plastic, glass shards, whole bumper); severity = closing speed by mass
- world/harbor.js: container port (quay pad over the south beach, 900 instanced containers, 3 animated STS cranes,
  warehouses, port office + gatehouse), cargo ship SOLARA STAR (walkable deck, gangway ramp {walk:true}, bridge lift),
  marina (boardwalk + 4 piers + finger piers, bobbing yachts), Lighthouse Point (rotating night beam), Sky Tower
  (pavilion, 274 m shaft, glass deck at 280 m with elevator lift), Sunrise Park lake (fountain, swan boats), beach life;
  layout.js pads[] (padHeight in groundHeight), BT.PORT / BT.TOWER, zone constants + districtName zones; per-zone meshes
- world/streetdetail.js: bus shelters (185, list in street.shelters), street-name blades (NS_NAMES / EW_NAMES,
  streetNameAt), dumpsters + bags, utility poles + wires (houses / outer), planters, newspaper boxes, parking meters,
  Art District string lights, scaffolds, manholes; map shows zones + district labels
- story mode (game/story.js): 7 chapters, Thug (armed, calm/hostile, victim), StoryNPC, steps (talk, cut, npc, spawncar,
  getcar, enter, stop, goto, thugs, kill, alarm, vanish, pickup, chase, race, photo, heat, lose, defend, reward, ending),
  cutscene camera (G.cutCam in main.js) + letterbox + hidden HUD widgets, R = retry, progress in localStorage
  'solara.story'; title screen: story / free buttons + chapter select chips

## Round 5 (user request): slower NPCs that fight back / flee, realistic gun + human sounds, full-auto guns, cinematic loader, camera-turn stutter
### Done
- stutter (camera turns): root causes were first-sight geometry/texture uploads + program compiles, and helicopter
  SpotLights being added/removed (three.js recompiles EVERY program when the light count changes, up to 6.5 s).
  main.js warmUp(): after R.r.compile, render the whole scene once into a 320x180 RT with frustumCulled off, hidden
  objects visible and empty InstancedMeshes count=1 (police + army helis and 4 dummy materials are spawned for it, then
  removed). heli.js SPOT_POOL: 2 permanent SpotLights, released = intensity 0. units.js: no interior builds while
  driving > 12 m/s, people spawned one per 0.12 s. High quality shadow map 2048 / 90 m.
  Result: fast camera spin max 32-50 ms (was 150-190), 4-star chase 46 ms, driving max 66 ms, 0 frames > 100 ms.
- NPCs: walk 1.15 m/s, slower gait cadence; Peds.onPunched(by) -> fight back / flee / cower by personality,
  groupMates() join in (startFight(by, ally)), KO handling (koDecided), alarm adds screams.
- audio/bank.js: offline-rendered sample bank. Guns = noise blast + dark tail + noise boom + short kick + N-wave crack
  + mechanism, normalize BEFORE saturate (no square clipping). Vocals = Rosenberg glottal pulse + jitter + breath
  through 3 formants (pain / painBig / scream / effort / death, m+f, 3 variants). urbanIR = convolution reverb.
  audio.gunshot() is sample based (old synth kept as gunshotSynth), audio.vocal(kind, female, x, y, z) rate-limited
  (4 per 0.6 s, 75 m). speech.js ranks voices (natural/neural > online > google) and uses the top tier only.
- weapons: lmg (key 9), minigun (key 0, 0.5 s spin-up, spinning barrel mesh gun.userData.spin, motor whine
  audio.minigunSpin), autoshot (wheel only); sustained-fire spread bloom (player.bloomS); per-weapon reload time;
  shop (6000 / 9000 / 25000) + world pickups.
- loader: ui/loader.js + #loader CSS in index.template.html. 4 procedural canvas key-art scenes (beach / neon street /
  container port / Sky Tower chase) painted one per frame, Ken Burns + light leak + SVG film grain + letterbox, logo,
  rotating tips, progress bar; "press any key" = audio unlock gesture, starts audio/theme.js (96 BPM A minor synthwave:
  pads, bass, arp, drums, lead; Web Audio lookahead scheduler); theme fades out when a mode starts.

## Round 6 (user request): story race too long, move the game to GitHub
- story.js chapter 3 race: 12 checkpoints / ~1.25 km -> one clockwise lap of the Art District block, 6 checkpoints /
  ~655 m (Diego's line updated). Keep race routes clockwise (right turns).
- racer AI (updateRace): aims at the checkpoint after next once within 85 m of its target, so the turn at that junction
  is planned and braked for early (re-planning 38 m before the corner at 25 m/s made it overshoot and wreck itself);
  rival checkpoint radius 20 m (finish 12 m). Rival alone (rubber-banded to 17 m/s) laps in ~41 s with no contact.
- traffic.js Driver: real pure pursuit (lookahead point on the planned polyline, lastWp = segment start) instead of
  steering at the next waypoint (often the lane end 70+ m away -> lazy arcs, cars drifted across after fast corners);
  speed cap from the pursuit arc radius (sqrt(6 * R), min 6 m/s) so cars don't floor it while still pointing off-line.
  Traffic check: mean lane offset 0.06 m over 1002 samples, 0 wrong-side samples.

## Round 7 (user request): realistic people with natural animation, ghost-like hit sounds
- Safety audit before use (all passed): github.com/microsoft/Microsoft-Rocketbox is in the verified `microsoft` org,
  not a fork, linked from the Microsoft Research blog on microsoft.com, archived (read-only) since 2022; LICENSE.md is
  MIT since 2020-11-17 (was research-only before; GitHub-verified commit by the Microsoft Research maintainer); the
  whole tree (3203 files, 24 GB) is data (tga/fbx/max/png) plus 6 editor import scripts we never fetch or run; no
  security advisories. Every downloaded file (186 + 26 = 212 files, ~844 MB, kept in _rocketbox_raw/, gitignored) was
  checked: byte size + git blob SHA-1 equal to the official tree entry, and a valid FBX / TGA / PNG / JPEG signature.
- tools/convert.html + tools/rbconvert.js (dev server): FBX -> GLB (welded, one group per material, uint8 skin data,
  root node scale 0.01 = cm), TGA colour maps -> WebP (1024 body, 512 head / hair / gear), 42 clips -> clips.bin
  (53 body bones, int16 quaternions + root height; horizontal root travel dropped). Output docs/assets/people (13 MB,
  18 avatars). server.mjs: POST /__save (docs/assets only), /assets/* served from docs/assets.
- src/actors/realbody.js: PEOPLE loader (boot step 0.69-0.72; falls back to procedural humans if files missing),
  pickAvatar (pools civ_m/civ_f/cop/swat/army/player/thug_*, avoids the last 4 picks so groups aren't twins),
  RealBody per character (SkeletonUtils clone; the per-material pieces share one skeleton; proxies haR/haL/head with
  inverse calibration offsets + 100x scale so guns / head reads behave like the procedural bones).
  Calibration: the avatar A-pose is swung to the procedural rest pose (spine up, limbs down); because procedural rest
  rotations are identity, each avatar bone's matched root-space rotation is its retarget offset (T = Pw * off).
  Per frame: procedural pose (humanoid.js animate, still the state machine) -> retargeted locals; motion-capture
  layer sampled by hand (gait phase locked to ground speed using each clip's measured planted-foot speed "eff" and
  heel-strike offset "off" from analyzeLoco; stand idles cycle through a Deck with cross-fades; talk / angry talk /
  texting / drunk / filming / dancing clips when standing); lower and upper body blend separately (aim / punch keep
  mocap legs); grip curls fingers on gun / wheel; look + hit jolt added on top; root height from clips or procedural
  hips; height correction from planted feet only (runs keep their flight phase); foot locking = 2-bone IK on each leg,
  heel or toe pivot, ground position only, released when the leg would over-stretch or > 45 cm off; skipped > 40 m.
  Measured planted-foot speed (median): standing 0.01, walking 0.01-0.14, running 4.5-6.5 m/s 0.06-0.16 m/s.
  Cost: ~0.05 ms per character, ~2 ms render; 62 people median frame 15.8 ms vs 13.8 with the old bodies.
- humanoid.js: pb/pmesh (procedural rig = animation source, hidden mesh), attachReal / setLook / dispose; looks via
  variant.look (COP/COP_F -> cop, SOLDIER -> army, SWAT_VARIANT from 4 stars, PLAYER -> m_adult12, story LOOKS).
  Clothing store / barber / wardrobe use REAL_MENUS when PEOPLE.ready (a look = a whole avatar).
- Ghost sounds: bank.js vocals are now 0.1-0.3 s gritty grunts (5 formants, jitter / shimmer / vocal fry) + a plain
  broadband exhale; death = choked grunt + breath (was a 0.6-0.85 s falling "aah-ooh" moan), scream = short yelp;
  vocal reverb send 0.18 -> 0.05; one yelp per crowd alarm. Sustained tonal part per sound 0.03-0.22 s (was 0.3-1.3 s).

## Round 8 (user request): better graphics, NPC pushing / wall clipping, real boxing, natural animations, bug hunt, radio DJ, mission-complete screen, phone missions, carjack motion, gun quality, fast mouse turns, blinding police lights, AI lobby art
### Done
- Boxing (humanoid.js GUARD / PUNCH jab-cross-hook, punchCurve, overlap of the previous punch, clavicle shoulder roll,
  tight fist); hit reaction = damped spring per channel (hrP back / hrY round, impulse in hitReact, replaced not
  doubled when damage() reacts first), flinch (hands to the face a beat later), stagger (Actor.stagger: jab 0.1 m,
  cross 0.3 m, hook sideways; momentum dies with exp(-6.5 t)); player soft lock + timed step-in (lungeV), punch input
  buffer 0.3 s, rate 3.1/s, range 1.55, knockdown only when worn down; hit-stop and camera shake.
- Legs follow the direction of travel (moveYaw -> legYaw on the pelvis, upper spine turned back; reverse gait when
  backing off) for aiming / squaring up / staggering.
- Carjack: yank = reach / haul with a step back / fling to the rear; victim starts seated, legs swing out of the door,
  stands up as it clears the sill, hands on the attacker's wrists, then thrown (knock 2.6 m/s).
- Guns: new rounded multi-material models (weapons.js gunDesign; slide / mag / pump / spin as moving parts; NPC copies
  baked = fewer draw calls); realbody.solveGun: wanted gun pose (shouldered aim / pistol at eye level / low ready /
  reload in front of the chest, canted) -> right-hand transform -> right-arm IK; left hand IK to the support point or
  along the reload choreography (humanoid RL: magwell / belt / rack, shotgun shells + pump, RPG rocket); recoil spring
  (kick), slide lock on empty, spent cases (fx.shell, ring on landing), dropped magazines (weapons.dropMag).
- Get-up: from the back sit up -> crouch -> stand, face down hands and knees -> one knee -> stand (actor.beginGetUp,
  getupPitch / getupHipHeight; syncMesh places the body by its hips); the fall folds at the knees; cancelled cleanly
  if knocked again or killed mid get-up.
- Graphics: depth-only SSAO pass (half-res, 16 spiral samples, depth-aware blur, fades by 75 m), shadow map 4096 on
  high, anisotropy 12; dynamic resolution; police light / heli searchlight no longer blinding.
- Radio: DJs per station (radiodj.js: station IDs, chatter, time of day, weather, chase / army reactions), invented
  ads, jingles; song -> fade -> jingle -> talk over the next song with the music ducked; DJ cut off on exit / retune.
- Mission complete screen (hud.missionComplete: slow motion 0.3 easing back, warm flash, banner, reward count-up,
  stats) for story chapters, races, deliveries and phone jobs; missionSting.
- Phone missions (calls.js): calls every few minutes when free (T answers, missed-call toast), contacts in the jobs
  app; new jobs: car order (Maya, pay by condition) and hit (Han, target + 2 guards in a group).
- Loading-screen scenes are GPT-image pictures (docs/assets/loader/scene1-4.jpg, upscaled to 2048 px with an unsharp mask);
  the procedural paintings remain as the fallback. (A GPT lobby background was tried and dropped: the user prefers the
  live 3D city behind the start menu.)
- Bugs fixed: punches doubling the reaction, peds turning to face their stagger, held magazine visible in cars,
  calls ringing over the mission screen, get-up stuck after a second knockdown.

## Round 9 (user request): street props made with Hyper3D Rodin from GPT pictures
- Pipeline: GPT image (game-art skill, transparent background, art/rodin-refs/) -> Rodin web app, Image to 3D, Gen-2.5,
  Medium tier (free preview; redo free) -> "모델 확인" with mesh = 클린 토폴로지, Tri, 6K faces, 노멀 맵 베이크
  (0.5 credit each on the Creator plan; 3 credits for the six) -> 재질 생성 / 재질 확인 (free) -> export GLB, 기본 모델,
  PBR only (Shaded off), 2K -> _rodin_raw/ (git-ignored) -> tools/glbopt.html through the dev server re-encodes the
  three 2048 PNGs as WebP (EXT_texture_webp: albedo / normal 1024, metal-rough 512) -> docs/assets/props/ (~0.3-0.6 MB
  each, 2.7 MB for all six instead of 65 MB). Rodin exports stand on y = 0, face +z, largest side ~1.9 units.
- Pictures go into Rodin without the Windows file window: the page fetches them from raw.githubusercontent.com and a
  DataTransfer sets the image input. Never fetch from localhost on an outside site (Local Network Access prompt).
- propmodels.js: PROP_SPEC (height, collision radius), planNewProps (vending at the shop fronts, payphones between
  the street tree at 22.5 and the lamp at 30, newspaper-box pairs; each spot must be clear of non-building colliders),
  PropModels (instanced per 200 m chunk, drawn within 190 m, shadows within 75 m). Benches / hydrants swap the
  procedural meshes; breaking a hydrant hides its Rodin instance and throws the Rodin model as debris. The hot dog cart
  is not placed on its own: the street-food vendors (scenes.js Vendors, 38 spots in parks / plazas / promenade, with a
  seller) take PropModels.cartModel('hotdog'), the box cart only as the fallback. Counts: 317 benches, 196 hydrants,
  198 vending, 120 payphones, 192 newspaper boxes.
  Frame time with / without the props at the densest block: same within noise.
- server.mjs now refuses cross-site POSTs to /__shot and /__save and listens on loopback only.

## Round 10 (user request 2026-12-01): "make it more GTA6, on your own, for 3 hours"
- Look: K table (atmosphere.js) warmer day sun / deeper sky / warmer ground bounce, night moon + city-glow
  hemisphere + exposure 1.3 (night was nearly black); scene.environmentIntensity 0.6 by day (the sky probe tinted
  shade blue); warm AmbientLight `bounce` while the sun is up. GradeShader split toning (uShTint / uHiTint, set per
  night factor in main.js), sat 1.16, contrast 1.1.
- Night streets: lampTerm (shaderlib GLSL_LAMPS) = bright pool under each lamp + dark between; road / pavement sheen
  = min(streetLight, 2)^2 * (1 - rough) * 0.06 (a linear or unclamped term washed wet roads orange); Rocketbox
  people get streetLight too (realbody lampPatch); headlight ground beams brighter / longer.
- Streets fuller: quality presets traffic/peds (high 48/60, ultra 60/76, medium 36/44); shop clerks / patrons no
  longer count against the ped budget (hard cap 1.3x); traffic spawns 55-200 m and despawns past 250 m.
  Frame cost at a dense downtown block ~22 ms (was ~18) on the dev machine; dynamic resolution absorbs it.
- Weapon wheel (ui/wheel.js): hold Tab, mouse picks a segment (time x0.25, camera frozen), release equips;
  G.wheelOpen blocks player weapon input. CSS #wheel in index.template.html.
- tools/tour.js: fixed photo tour through the real camera (window.TOUR stops) for before/after sheets.
- Known: car door panels shade a little lighter than the body side; storefront unit interiors read flat white by day.
- Later in round 10: car doors take the body's shadow; shop fronts got real interiors (buildings.js shopRoom: grocery
  shelves, clothes rails, cafe, electronics, shutters); neon bands / corner tubes on ~42% of buildings at night;
  speed blur in the grade pass (after the chromatic split, or it fringes); Rodin props drawn in 100 m chunks to 110 m
  (they were a million triangles of specks at 190 m); death pose arms fall asymmetrically.
- Minimap is a rounded rectangle (268x172, 180x116 on small screens) with the player mark at 60% height;
  worldToRadar(x, z, px, pz, zoom, rot, hw, up, down) pins edge blips to the rectangle.
- Cars at night: shaderlib withLamps(mat, kd, ks) wraps any lit (also instanced) material with the street-lamp pools
  plus a sheen on upward faces; used on paint / doors / trim / glass / rims (they were black shapes on lit roads).
- Pedestrians spawn 28-100 m away, 70% of the time in the blocks ~40 m ahead of the camera, never in view closer than
  62 m; out-of-view walkers past 115 m are recycled (about 9-10 in view within 50 m on a downtown street).
- Trees: crown blobs shrunk and darkened, covered by ~107 alpha-tested leaf cards (textures.makeLeafTexture) with
  normals bent to the crown sphere; cards cast the shadow, the core doesn't.
- Pavement slabs darker (0.285) with grime along kerb / shop line, hairline cracks, gum spots; kerb and stadium
  paving toned down.
- Camera pushed against a wall (curDist < 1.6 on foot): near plane 0.08 instead of 0.3 (the jacket was sliced open).
- Rain at night: shaderlib GLSL_WET wetReflect() mirrors the lamp heads on wet road / pavement as long streaks
  toward the viewer (reflected ray reaches lamp height D = h * dist / camera height beyond the point), broken by
  moving ripples; headlight beams 60% longer when wet; tail lights cast thin red streaks aimed at the camera
  (brighter when braking). Beams carry per-instance colour now.
- Frame time at a downtown street, day, 1440x860: ~12 ms; no errors / NaN in a 1200-frame drive.

## Round 11 (user request 2026-12-01): "finish what's left, then keep making it more GTA6 on your own"
- Car glass: double-sided, opacity 0.87 (pickup / SUV side windows looked open: the far pane was culled and the
  cabin glowed at 0.5 by day; cabin emissive now 0.2 day / 0.08 night). tools/lab.js carLab() renders cars from
  set angles for checks like this.
- Shop interiors (units.js surfaceMaterial) emissive 0.085 by day (was 0.17).
- Race / job markers (missions.js markerMaterial): see-through column, bright at the rim, faint through the middle,
  ground ring, slow rising bands, 0.75x by day / 1.7x at night (by day it bloomed into a solid glowing box).
- Sun shafts (renderer.js SunShaftPass): quarter-res, 24 depth-tested samples toward the sun's screen spot, added
  in sun colour by the grade pass; strength from main.js (low sun in front, clear weather, not underwater). Placed
  right after the RenderPass with needsSwap = false so the AO pass still gets the depth. AO qualities only.
- Birds (fx/birds.js): 36 gulls circling over the nearest shore (re-anchored near the camera), pigeon flocks on 96
  spots (park lawns + one pavement spot on ~45% of building blocks) that peck about and take off from the player,
  fast cars or peds.alarm() (shots, explosions); wings flap in the vertex shader (aFlap = phase, amount).
- Shore water: surf as thin crests parallel to the shore with lace noise plus a narrow swash line; sky reflection
  cut to 30% in shallow water so the sand shows (the shallows were a white glare at noon).
- People get a night rim light (cool from above, warm from below) in realbody lampPatch.
- Grass (world/grass.js): crossed-quad tufts with a canvas blade texture on park lawns within 46 m (6 m cells,
  rebuilt on crossing a cell, ~3 ms), skipping paths / lake / colliders, swaying, shrinking toward the edge.
  High / ultra only (~2.5 ms GPU in a park).
- Road wear (ground.js roadSurface): repair patches per 14 m lane segment, tar-sealed cracks, manhole covers, oil
  drips in lane centres before the stop lines.
- Invincible (G.cheats.god): Player.knock ignores shots / rockets / blasts (a 6-star gunship kept the player
  flying and helpless); jumping out of a moving car still tumbles (this.bailing). Explosions only nudge the
  player's own car under god mode (no damage, 15% push, no lift).
- Cloud shadows (shaderlib): lights_pars_begin gains cloudShade() (2-octave noise at 1/250 m on vFogWorldPos,
  drifting by ATMO.uCloudOff), lights_fragment_begin multiplies each directional light by it. Coverage =
  weather cloud x sun height (atmosphere.js). Only fogged lit materials inside atmoMat get the uniform.
- Rain: lens raindrops in the grade pass (renderer.js lensDrops: two cell layers, a drop per ~quarter of cells that
  beads up, slides and dries, flipped / magnified inside; no chromatic split inside drops), strength from
  main.js = rain x 1.2, off indoors / underwater / cockpit. Rocketbox people darken 26% and lose 58% roughness
  with uWet (realbody lampPatch). Cars on wet roads kick up spray behind the rear wheels (fx.spray, < 70 m).
- Turn signals: traffic waypoints carry `side` (+1 left, -1 right; local +x is the car's left); TrafficAI.signal
  = side of a turn within 35 m, 2 (hazards) while stunned after a crash; lights shader reads aLight.z (now vec3)
  and blinks the outer ends (|x| > 0.62) of the lamps amber, phase offset per car.
- Umbrellas: peds.js sets human.umbrella (0..1, damped) for ~65% of people (umbSeed) while rain > 0.25 and they
  walk / wait / idle below 2.6 m/s (folded to run, sit, phone, when down or a cop). realbody.solveUmbrella: FK of
  the arm chain, right arm IK to a point 0.25 m in front of / 0.15 m inside the shoulder, fingers gripped; a shared
  umbrella (8-panel cone canopy in 7 colours, shaft, hook) parented to the avatar space at the hand, tilted back
  over the head, canopy scaling open with the weight.

## Round 12 (user request 2026-12-02): "hours on your own: realistic graphics, GTA6 features, then fix everything"
- Car bodies are lofted (models.js loftBody): ~60 sections along z, each a rounded rectangle (shoulder radius 9.5 cm,
  sill 5 cm, 3.5% tumblehome, 3 cm crown) between the bodyShape silhouette's top and bottom at that z (arches
  included), plan taper, ends rounded off; creased normals at 0.62 rad. bodyHalfX(s, y, z) gives the surface for door
  skins / door cards / jambs. Lamps, grille, plates, valance and exhaust sit on the curved ends via surfaceZ /
  onEnd. About 4k triangles per body. Watch: side quads must wind outward (the flip test once flipped the caps).
- Reflection probe (engine/probe.js): 128 px cube of sky + ground + facades + water at the player, one face every
  other frame with only the member objects in scene.children (and all lights, so shader variants match), main
  shadow map reused; car paint / glass / trim use it (envMap) once the first cube exists. ~free.
- Brake lights need a driver (parked cars glowed red); daytime brake intensity 3.6 (night 9).
- Pedestrians: 65% of spawns on the street being looked down; when fewer than 12 walkers are on it, an off-street
  out-of-view walker past 40 m is retired every 0.5 s so the street in view fills.
- Bystanders film incidents (peds 'film' state from alarm(): 12 m+ away, up to 5): right-arm IK holds a phone at
  eye height (realbody solveFilm, makePhone), flee if the player walks up. The feed gets a "video" post.
- Photo mode (ui/photo.js, P): pause, HUD hidden, free camera within 30 m, FOV / roll, 5 grade filters, [ ] time,
  Enter saves a PNG (after the frame is drawn).
- Social feed "솔라라 라이브" (game/feed.js + phone app): posts on gunfire / explosions / wanted level / videos and
  ambient life every 70-130 s; posts about the player toast.
- Lamp light cones (props.js lampConeGeo / lampConeMaterial): additive, view-facing, fade with height and distance,
  0.075 + 0.3 x wet. GLSL: clamp before pow (pow of a hair below zero gave +inf -> white screen through bloom).
- Night shop fronts toned down (interiors light 4.5 at night, unit emissive 0.14, ground-floor rooms 0.48, facade
  street-light spill capped at 1.2 x 0.32).
- Cockpit: car glass seen from inside (corrected face normal vs camera) keeps 30% of its opacity.
- Grocery shelves in shop-front windows at real pack size; yard trees use the leaf-card tree kit (props.addTrees);
  bark furrows; rounded cabin furniture; sunset row 18.7 desaturated a little; plaza granite rougher / darker.
- main.frame() returns until the player / fleet / peds exist.

## Round 13 (user request 2026-12-02): textured car models instead of the procedural near cars
- Source: 7 of Daniel Zhabotinsky's "Low poly model" cars (CC BY 4.0, picked by the user from a candidate list, download
  approved first). compact ace11, sedan kiri86, taxi + police fair80, muscle phoenix71, van shvan92, suv urban10,
  sports gallo99; super / pickup / army / tank stay procedural. Credits: phone -> 설정 (bottom) and README.
- Converter (tools/cars.html + tools/carconvert.js, `await CC.convertAll()` on the dev server): glTF -> SBC1 .bin
  (quantized pos / normal / uv, aux u8x4 = AO, door-cut flag, bumper 1 front / 2 rear, lamp kind 1 head / 2 tail /
  3 reverse / 4 indicator) + WebP textures + cars.json (dims, side profile for the procedural LOD, wheels, steering
  column, seat, credit). Model +X forward -> game +z (rotateY -PI/2). AO is voxel-baked; glass darkens a ray once
  (x0.8). Seat z is clamped 0.44-0.56 m behind the wheel pivot, seat y to roofY - 0.92 (heads went through roofs).
- Game (vehicles/carmodels.js): one ModelTier per type = instanced meshes, CAP 40 cars. fleet.sync draws a car with
  its model when within 15 m, or within q.carLod (38 / 60 / 85 / 120 m) and on screen; its procedural instances go to
  ZERO. A full tier leaves the procedural body (it used to drop the car). Doors: the door region is discarded from
  the body and drawn as swinging copies. Lamps: aLight (head, tail / brake, signal, reverse) -> flat varyings.
  Crash damage (dents, bumpers, glass, burnt) uses the same attributes as the procedural bodies.
- Lighting: shaderlib softGlints() floors roughness for direct lights only (ATMO.uGlint 0.12 by day -> 0.40 at
  night): sharp GGX highlights of street lights on glossy paint / glass were white blobs. Cabins: CAB fill (a share of
  the cabin's own colour, day 7 / night 0.15, capped at albedo 0.08 so mirrors don't glow), INT_GAIN 2.6 on the
  near-black source interiors (diffuse only, clamped), cockpit eye adaptation (grade uExposure x G.adapt -> 1.6 by
  day). The reflection probe sets uEnvPass while it renders (moon dimmed in reflections).
- The model steering wheel was never drawn (end() missed fin(steer)). Taxi roof sign toned down; fallen bumpers
  are body-coloured.
- Cost (1280x720, high, this PC ~26 ms/frame): normal traffic +14 draw calls / +49k triangles, no measurable time;
  a jam of 33 model cars +87 calls / +1M triangles / ~+4 ms.
- Weak spots: doors are cut from the shell with no edge thickness; brake calipers and the body MR map were dropped;
  past carLod the car switches to the procedural body (visible pop); the police two-tone band ignores panel seams;
  night gauges are unlit; hands only roughly on the rim; a fallen bumper is a box.

## Round 14 (user request 2026-12-03): "fix the weak spots you reported" (car models, round 13)
- Glow on the sports car's dash: the sun's direct highlight on chrome / clear coat stayed at radiance ~1000 and the
  bloom made a lamp of it. softGlints caps direct specular at ATMO.uSpecMax 12 (glass: glint floor halved, cap a
  sixth); level gloss-black plastic (the cowl) is satin, chrome keeps its shine.
- Night gauges (carmodels DASH, uDash with the headlights): the clusters painted in the interior atlas glow where they
  are light (per-model uv rectangle and luminance window); plain faces get two drawn dials, revs and speed, with live
  needles (aGauge).
- Door jambs (jambGeos): the door outline as the shaders cut it, traced at 1 cm (marching squares on its distance
  field), strips from the outer skin in to the door card in the paint colour: on the body facing into the opening, on
  the door facing out and swinging with it; only where the cut goes through skin.
- Fallen bumpers: the model's own bumper (the triangles flagged aux.z 1 front / 2 rear), drawn with the body's
  materials, tumbles, bounces, settles on its face, back or ends and sinks away (ModelTier.dropBumper / updateBits);
  procedural bodies keep the black bar.
- LOD cross-fade: a car changing between its model and its procedural body draws both for 1/3 s in the two halves of
  a screen-door pattern (interleaved gradient noise fixed to the screen, aFade per instance; every pixel shows one of
  the two). Hysteresis: a model stays one to carLod x 1.17. It snaps off screen, when coming on screen, on a camera
  jump > 8 m or with fleet.lodSnap. Every far-body material (paint, glass, trim, lights, cabin, glow, doors, wheels)
  has its own 'F' program key; a missing aFade attribute must never be relied on.
- Hands on the steering wheel (realbody.solveWheel, 30 m): both hands on the rim at a quarter to three, turned with the
  wheel (clamped +-1.2 rad), two-bone IK with the wrist a palm short of the grip. Rim (centre, column axis, tube
  radius) from the model's steering geometry, or the procedural wheel (r 0.175).
- Police paint: the white covers the whole roof, pillars included (uCab = the greenhouse's run along z), hood and boot
  stay black.
- Brakes (brakeGeo): a disc inboard of the hub face and a caliper over its rear edge fill the black gaps behind the
  spokes; red caliper on the sports car, cast iron elsewhere; they steer with the front wheels but don't spin.
- Van interior: the source atlas has its baked shadows painted on as smudges (read as dirt in the sun); INT_TINT 0.55
  dims them into the range INT_GAIN lifts back, so the dash is an even mid grey by day.
- Checked, not a bug: a lab shot with the cockpit camera behind the body was the lab pinning a van onto a static the
  physics pushed it out of each frame (camera and body read different positions); in play the eye sits 0.1 m behind
  the seat point as meant.
- Weak spots: phoenix71's front bumper isn't flagged by the converter (falls back to the black bar); its gauges' chrome
  rings still glow a little; jambs cast no shadow; the procedural far bodies have no brakes; the hands' orientation
  follows the FK wrist (approximate); a few smudges remain in the lightest parts of the van's dash.

## Round 15 (user request 2026-12-03): "keep fixing" (the weak spots left after round 14)
- phoenix71 front bumper: the source has no separate bumper, so the converter cuts one (cutBumper, cfg.bumperCut.front
  [depth, top]): paint / trim triangles in the front slab (centroid z > L2 - depth, y < top) get aux.z 1, vertices
  shared with the rest are copied so both sides stay closed; lamp / glass pieces inside the slab go with it; a dark
  beam quad (the trim's uv) fills the hole behind it. 1077 tris, beam 1.80 x 0.26 m. convertAll(ids) keeps the other
  cars' entries of cars.json.
- Night gauge chrome rings (DASH .c, third value): the rings are painted as bright as the faces, but the faces are dead
  neutral and the rings a touch warm, so lit texels with saturation above 0.04 (smoothstep to 0.16) are dimmed.
- Jambs cast shadows (an open door's shadow has its thickness).
- Procedural wheels (models.wheelGeometries): open five-spoke rims (torus, hub, spokes) with a brake behind them
  (backing plate, disc, hub cap, caliper in vertex colours; fleet.brakes): they steer with the wheel but don't spin,
  and the right side's is turned about z (_ZF) so its caliper stays at the rear.
- Hands on the wheel (realbody.solveWheel, gripAx): each hand's grip frame (fingers, palm normal from the thumb) is
  read once from the bind pose; the target frame wraps the fingers round the rim (along its tangent, palm on the rim
  facing the column) and solveArm slerps the hand to it; the grip point sits a palm and 2.8 cm off the rim.
- Van dash smudges, the real cause: the model maps its dash top (and ~130 cabin triangles) onto a steering-wheel
  picture in the interior atlas, magnified ~10x; their UVs start in the plain grain tile above it. Shadows, the MR map
  and env reflections were each switched off without a change; map off made it even. The converter copies the grain
  over the picture (cfg.texPatch; a patched image's name gets a 'p', so a car sharing the source keeps the plain one).
  INT_TINT stays (the van's atlas is lighter than the others); round 14's "baked shadows" was wrong, and the mip-blur
  try (INT_SMOOTH) did nothing and is gone.
- Lab: a screen pixel's uv comes from a ray against the model's own triangles (Moller-Trumbore over the instance's
  geometry in the page; window.THREE isn't exposed, vectors come from cam.position.constructor).
- Weak spots: the bumper's cut edge follows whole triangles (a little jagged once it falls); some neutral bits of the
  phoenix rings still light up at night; its gauge faces are low-res in the atlas (mottled when lit); the van's dash
  grain is magnified (soft noise); the jamb shadow is subtle.

## Round 16 (user request 2026-12-03): "keep fixing" (the weak spots left after round 15)
- phoenix71 gauges drawn whole (carmodels DASH .g / .gz, gaugeFace): the painted cluster has ~20 texels per gauge
  (blotchy when lit, chrome rings as bright as the faces), so its five round gauges are drawn over it inside the
  outer edge of each ring: cream face (darker under the bezel), ticks, 3x5-pixel numbers (revs 0-8, speed 0-240 km/h
  by 30), a red band 6000-8000 on the rev counter, a tapering needle (dark red by day, lit orange at night) on the
  live revs / speed, the small gauges at fixed readings; chrome ring (metal 1, rough 0.22) with a dark gap inside and
  an outline. At night only the face (0.45, markings dark) and the needle glow; the painted-glow path (uv/t/c) is off
  for it. Centres and radii were measured on an orthographic render of the cluster texture in local space (2000 px/m;
  the cluster is one plane, q.z 0.219, facing -z).
- The interior gain (min(c * 2.6, max(c, 0.3))) turns any channel between 0.115 and 0.3 into 0.3: a colour that must
  keep its hue needs its channels outside that band (the cream face's blue is 0.104, which comes out 0.27).
- phoenix71 bumper cut is exact (cutBumper.splitAlong): paint / trim triangles crossing z = z0 below `top` or y = top
  ahead of z0 are clipped (Sutherland-Hodgman, winding kept; new corners interpolated along the edge they cut, the
  aux flag channels from the nearer end; each side gets its own corners, shared along an edge within the side).
  156 split, 1220 triangles in the bumper; the hole and the piece have straight edges.
- Van dash top: texPatch flat (the grain tile's mean colour, file suffix 'f'): magnified ~10x the grain was soft noise.
- Jamb shadows left as they are: a door's edge is a few cm thick, so its shadow is a thin strip, as a real one is.
- Lab: the seed tab is the user's (a reload there was refused); the lab runs in its own tab at http://localhost:5173/.
- Weak spots: the van's passenger-side dash top shows grey streaks (other pictures of the atlas stretched over a
  sloped surface); the phoenix gauge numbers are 4-5 px tall at 1600 px wide (they read as numbers, not legible).

## Round 17 (user request 2026-12-03): punches looked cutesy; make fighting natural and GTA6-like (guard: my call)
- GTA6 (out Nov 2026) melee, from guides (no video could be watched): lock-on, punch or kick by distance, timed dodge,
  hold to block, counters, directional grapples, sprint strike, disarm up close; rumour: Jason brawls, Lucia kickboxes.
  Stance, punch shapes and hit reactions here come from boxing mechanics, not from footage.
- New fighting data in humanoid.js (STANCE / FEET / MOVES / BLOW, live-tunable as Humanoid.FIGHT): a relaxed stance
  instead of the raised "cute" guard - chin down (the realistic head looks ~0.3 rad up at headX 0), torso leaning in,
  fists off the face at cheek height, hips bladed (hipYr -0.42), knees bent, feet planted with the rear heel up, a
  slow weight drift and no bounce.
- Each punch is a list of offset keys from the stance ([t, value, ease]) through a kinetic chain: the hips start,
  chest and shoulder follow, the arm lands last; the pivoting foot turns with the hips and its heel lifts. Legs are
  solved by IK (legSolve) so the feet stay planted while the hips go forward / down / round. The move before fades out
  underneath the next (s.pp) and the free hand comes back to the chin.
- In-between keys solved against the real avatar's hand and elbow (Bip01_*_Forearm, not the procedural bones): the
  cross fist runs on a straight line from the chin (it used to loop up over the head, then pull out), the hook comes
  up to head height early and sweeps across level (it used to dip and scoop up), the uppercut drops to the chest, not
  the belt (it dropped 28 cm), then comes up through the middle.
- BLOW: per punch head-turn side, pow, damage, hit-stop, shake, KO chance, push and reach. pow raised (jab 0.9, cross
  1.4, hook 1.45, uppercut 1.6) so heads visibly snap back / round.
- Step-in: the player's lunge closes to each punch's reach; NPCs (fight and brawl) now step in too (Ped.lunge) and
  close to 1.2 m before punching inside 1.32 m - they used to punch the air from 1.4-1.55 m.
- realbody: NPCs circling in guard keep the mocap gait (the guard pose isn't a procedural full-body pose).
- Lab: fightSeq (foe, each, lookZ); arm keys were solved live in the page (__armT / __solveT), then copied in.
- Weak spots: no block / dodge / grapple / kick yet (GTA6 has them); the cross forearm stays steep until ~0.11 s (the
  shoulder comes forward with the body turn first); a hook at close range can clip the other's guard; NPC combos are
  mostly jab-cross (their punch cooldown often outlasts the 1.1 s combo window); a hit is a head / neck spring plus a
  push, not a full-body stagger animation.

## Round 18 (user request 2026-12-03): block, dodge, counter (yes to my offer) + falls that vary and hit the ground
- Block: hold the right button with fists (with fists it no longer aims: no shoulder zoom, no crosshair). BLOCK pose
  solved against the real skeleton: wrists level with the jaw either side of the face (fists at the cheekbones),
  forearms near upright, elbows in over the ribs, chin down. A blow on it costs 1.5 health and knocks the arms back
  into the face (bhP spring). Raised within 0.25 s of the blow = parry: the attacker is rocked back and a counter
  opens (re-raising within 0.3 s of dropping it doesn't count, so spamming the button gives no parries).
- Dodge: Space in the fight stance (fightW > 0.5, otherwise it's still a jump). Pushing left / right of the way the
  body faces slips that way (slipL / slipR), no push (or back) sways back; head moves ~22-27 cm. The punch goes past
  while dodge.t is 0.02-0.34 s; a small step goes with it (sway 16 cm back, slips 10 cm aside); cooldown dur + 0.12 s;
  no dodging in the middle of your own punch.
- Counter: for 0.8 s after a slip / sway or a parry the next click is the counter (sway or slipL -> cross, slipR ->
  hook, parry -> uppercut): x2.3 damage, can't be read, drops anyone under 80 % health (45 % otherwise), longer
  hit-stop and shake. The world slows for it: G.fightSlow / G.fightSlowK in main.js (real seconds; 0.35x for 0.3 s
  on the slip / parry, 0.55x while the counter flies). G.slowmo can't be used: missions.updateStunt resets it every
  frame on foot.
- NPCs (peds in 'fight'): Ped.onIncoming at the start of each player punch - block 20 % (jab) / 32 %, slip 13 % when
  the punch takes > 0.12 s, all x1.4 for tough guys; nothing while throwing their own punch; while reeling only after
  two landed blows in a row (they cover up, 45 % x1.4). A blocked punch does 12 % damage; after a block or a slip they
  fire back at once. Measured against a punch every 0.6 s: a tough guy defends ~18 % (half the time he's punching).
  Their punches on the player now resolve: slipped -> counter window, out of reach -> miss, guard facing it -> block.
- Falls: each fall has a kind (hit / ko / spin / air / limp) and picks its own lying pose (LIE_BACK x4, LIE_FACE x3,
  mirrored half the time, jittered). On the way down: a topple tucks the chin and throws the arms forward, going over
  forwards the hands reach out, a knockout buckles at the knees (the hips drop with the folded legs, so the feet stay
  on the ground), thrown bodies flail, a spun one has its arms out wide. actor.js: the fall angle speeds up with
  gravity about the feet, the body lands with a thud (impact sound, camera shake for the player), bounces back up a
  few degrees (e 0.2-0.35) and once more smaller; the head and limbs carry on into the ground and spring back
  (lp / ap springs: head ~0.3 rad, arms ~0.44 rad, settled in ~0.5 s). Out cold (ko / limp) it goes over at once
  instead of standing there (a shot body used to stay upright ~0.6 s).
- Kinds at the callers: punches (koFall: hook -> spin 2.2-3.8 rad/s or ko, uppercut -> ko 55 %, others ko 25 %), NPC
  knockouts (ko 35 %, hooks spin), cars (air when fast, spun by a sideswipe), fatal shots (limp 60 %), blasts (air).
- HUD: "우클릭 막기 / Space 피하기" while squared up until each has been used twice; "클릭 반격!" in the counter
  window. CONTROLS updated.
- Lab shots: r18_block_dodge3, r18_falls2, r18_getup, r18_showcase, r18_npc_slip (BLOCK was solved live with a
  coordinate search on wrist / elbow targets, shoulders bounded).
- Weak spots: no grapples or kicks yet; the dodge step slides the planted feet a little (no footwork); NPC slips are
  picked at random, not aimed away from the punch; the guard stops anything from the front (no guard break); falls
  are a rigid rotation about the feet plus poses, not physics (a body can't fold over a kerb or roll down steps).

## Round 19 (user request 2026-12-04): the artifact never showed the new models (fix first), then grapples (yes to my offer)
- Cause: the artifact's frame (d768d7b4-....frame.claudeusercontent.com/_f/<version>/) has a content security policy
  of connect-src 'self' blob: (+ Google Fonts) and img-src 'self' data: blob:, so the loaders' second place, the
  GitHub Pages copy, is blocked there; and 'assets/...' next to the page answered 403 because the artifact had only
  ever been published with index.html and the four loading-screen pictures. The game took the procedural people,
  cars and props there without a word (a missing model is a normal case for the loaders).
- The artifact host also refuses .glb / .bin at publish (it serves web types only: html, css, js, json, md, txt,
  images, fonts, media, pdf). So tools/artifact-files.mjs lists dist/index.html + docs/assets/** for publish_files and
  writes each .glb / .bin as base64 text to dist/packed/<path>.b64.txt (32 files; 123 in all, 27 MiB, checked by
  magic bytes and a base64 round trip). src/core/fetchasset.js fetchBinary(url): the file itself, else - for a url
  next to the page only - url + '.b64.txt' decoded (Uint8Array.fromBase64, atob loop as fallback). realbody.js
  (clips.bin, avatars through GLTFLoader.parseAsync), carmodels.js (fetchMesh) and propmodels.js use it.
- The host gzips the text (a person model's 407 KB of base64 comes over as 204 KB, less than the 305 KB .glb), so the
  artifact loads no slower than Pages. Dev / Pages fetch the binaries directly (no .b64 requests).
- Checked: the frame host serves the .b64.txt files (200 text/plain) and 403s the binaries; on the artifact the player
  is the Rocketbox model again; the fallback decoded byte-identical files in the browser (both decoders); dev loads
  18 avatars, 6 props, 8 textured car types with the new code.
- Publishing from now on: after asset changes, `npm run build && node tools/artifact-files.mjs > files.json` and
  publish every entry (patch mode); after code-only changes publishing index.html alone is enough (patch mode keeps
  the asset files).
- Grapples (src/combat/grapple.js). Q with fists reaches for whoever is in front (1.45 m, within ~63 deg of the body
  or the camera, in sight) and takes the collar: the hands go through a guard (that's what a grab is for), but a
  pedestrian can slip it (16 %, x1.4 tough) and a punch landing while the hands are out stops it. From the hold:
  click = knee (15, folds them over; the third - or any under 30 health - knocks them out), Space = shove (a
  stumble back or, 35-60 %, down), Q = throw - swung round the shorter way and let go ~45 deg past the line, the way
  WASD points or, with no keys, to the side with more room (two raycasts). Presses during a move wait 0.35 s.
- Held: a pedestrian tears free after ~1.5-3.7 s (sooner if tough / already fighting; each knee adds 0.45 s); the
  player mashes Space or click (4 presses, 6 out of a tough guy's grip, the count decays 1.1/s). Torn off, the holder is
  rocked back and the counter (click) opens. A pedestrian in a fist fight grabs at 0.12/s - 1.3/s while the player
  holds a block, so turtling gets punished (x1.5 tough) - then knees at 0.5 and 1.3 s and throws (60 %) or shoves.
- Not grabbable: police, people kept in place by a mission or a scene (keep), anyone down, seated, in a car, a shop
  or a scripted moment; the player only on foot. State lives on the actors (a.grab {v, ph, t...}, v.heldBy, v.held):
  the holder's update runs stepGrab, the held one's stepHeld follows the hold point with its own physics (walls stop
  it), the crowd push-apart skips a pair, knock / death / removal / bust / respawn end it on both sides.
- Bodies: HOLD / HELD poses and GRAB_MOVES (reach, miss, knee, shove, throw and held_throw - written to the right and
  mirrored -, broken, tear) in humanoid.js, the winded fold as a spring (gutHit); realbody.js solveGrip puts both
  hands on the other body by two-bone IK (the holder's on the collar, the held one's on the holder's forearms).
- Lab: tools/lab.js grabSeq(name, { keys: {frame: 'KeyQ'|'Space'|'click'}, held: {KeyD: [from, to]}, npcGrab, foe,
  caps, views }) presses keys through G.input on fixed frames (no wanted level meanwhile) and logs every change of
  state. Measured and fixed there: the reach went for the belt (wrists 0.30-0.42 m under the other one's neck, the IK
  only catching up as it landed) -> HOLD upper arms -0.9 -> -1.15, hips squarer, reach keys level, the reach's IK
  weight follows it at once -> wrists 0.09 m under the neck from a third of the way. The held one stared at the sky
  (head bone 20 deg behind its idle angle: the realistic head sits tipped back at procedural zero) -> HELD spine
  -0.1 -> -0.04, chest -0.05 -> 0, head 0.12 -> 0.3: eyes on the holder. The escape dots flickered (floor of a
  decaying count) -> rounded, the last never lit.
- Weak spots: one throw (only its angle changes), one knee, one shove; no grapples between two pedestrians; the held
  body is carried to the hold point rather than stepping, so fast turns slide its feet a little; a shove sends them
  only ~0.9 m; a missed grab leaves the arms out ~0.8 s; no sound of its own for taking the collar.

## Round 20 (user request 2026-12-04): more varied grapples ("응, 다양하게", to my offer)
- Blows from the hold (click; grapple.js pickStrike / STRIKE): the first is always a knee (it folds them over), then a
  knee (45 %), a short uppercut with the free right hand (35 %) or a headbutt (20 %), never the same twice running.
  Clicked again while a knee still has them folded (gutP > 0.15: within ~0.15 s of the knee ending, or queued during
  it) the head is pulled down onto a knee to the face (22 dmg) - that ends it, snapped up and over backwards. The
  fourth blow, or any once a pedestrian is under 30 health, still knocks them out. Damage knee 15 / uppercut 11 /
  headbutt 13 / face 22 (pedestrians about half).
- Space slams instead of shoving when a wall or a car is right behind them (wallBehind: two statics rays at 0.6 / 1.2 m
  up to 1.5 m, and a point walk through nearby cars' boxes; the prompt says 처박기 then): the holder is carried in
  behind them so their back hits it, the hold stays, a second slam (or one when hurt) and they crumple forward off it
  face down, turning away along it, while the holder steps back.
- Q puts them down the way WASD points relative to the holder: ahead = a leg reaped (onto the back, fast), to a side =
  the old swing throw, back = pulled past the holder's side and down on the face. No keys: something there is room
  for (rays ahead of them, to the sides, behind the holder), not the last one this holder used if another fits.
- Pedestrians use all of it: two or three blows on their plan, a slam first (60 %) if the player has a wall or a car
  right behind, a knee followed straight into the face 30 % of the time, then a put-down (75 %, any kind) or a shove.
- Bodies: new GRAB_MOVES punch, headbutt, kneeHead, slam, trip, yank (sided) and what the one held does in them
  (held_headbutt, held_kneeHead, held_slam, held_trip, held_yank); the knee to the face (thigh -2.25) and the reap
  (the right leg through outside theirs, then back hard) are posed after the planted-feet solve. A move the held one
  was in when let go keeps playing under the fall (s.gm) instead of snapping off. On a realistic body the uppercut's
  fist is carried by the grip IK: collar -> a load in front of the belly -> the chin (kept where it was at the hit, so
  the head snaps away from it) -> back; the held one's left hand lets go of that forearm meanwhile (per-hand IK weights
  wL / wR in solveGrip), and both hands come off when they're reaped, pulled past or pulled down onto the knee.
  actor.knock takes opt.lie (-1 face down / 1 on the back) so the pull-down and the slam crumple fall the right way.
- Lab (grabSeq; it now clears presses left over from the last run, which had thrown a punch instead of the grab):
  uppercut - the wrist reaches 0.07 m from the chin at the hit; headbutt - head to head 0.54 -> 0.27 m, then off it
  again by 0.3 s (it had rested on the face and read as a kiss: now it bounces back and the held head snaps back);
  knee to the face - the knee came up 0.34 m under an upright head (the fold from the first knee had worn off) ->
  the held one folds right over (0.85), the feet kept 0.25 m back so the head comes down in front of the knee: knee
  to head 0.21 m, the face on the knee. Slams tested into a shop window and the side of a parked car. No errors.
- Weak spots: the reap is quick and its swing past their leg barely shows (it reads as a push-and-reap); the knee to
  the face slides the held one's feet back 0.25 m to make room; a body crumpled against a car can lie with its feet
  under the car's edge (lying bodies are fitted around walls, not cars) and goes down close to the holder's legs; the
  headbutt and the slam have no effect of their own (no blood, no glass, the car doesn't rock); still no grapples
  between two pedestrians, and size / weight differences are ignored.

## Round 21 (user request 2026-12-04): slams that really hit, then "1인칭 일 때 내 팔 모습이랑 그런 게 보여야 해"
- Slam effects (95e023a): slammed into shop glass, a radial crack decal spreads from the hit point with a glass ping
  (textures.js makeCrackTexture, fx.crack(x, y, z, nx, nz, size)); into a car, the body rocks away from the hit on a
  spring (vehicle.js struck(x, z, s) / stepRock(dt): rockR / rockP join the render euler as (pitch + visPitch + rockP,
  heading, -visRoll - rockR), order YXZ) and dents at the spot (addDamage); a parked car's alarm sounds 7-10 s with the
  hazards flashing (audio.carAlarm, fleet signal 2) until someone gets in. Lab: crack where hit, the car tilts ~2 deg
  and settles, one dent, alarm 9.8 s, no errors.
- First person, before (tools/lab.js fpLab, shots/fp_before.jpg): no arms for punches or the guard, nothing of the
  body looking down, the pistol at aim a black bar across the middle, the grab cut a hole in the other one's face.
  Causes: (1) near plane 0.3 (camera.curDist stayed at its third-person 4.3) -> 0.05 in first person; (2) the camera
  hung in the air ahead of the head joint -> now between the eye bones (Bip01_LEye / REye); (3) the realistic body's
  culling sphere was written as (0, 95, 0) r 150 in the mesh's own frame, which is Z-up in centimetres - it sat on the
  ground 0.95 m behind the body. Third person (camera behind) never showed it; from the body's own eyes the whole body
  was culled unless looking down. The hips' place is now worked out through the mesh's matrix (realbody.js), which
  also stops pedestrians being culled wrongly in close shots; (4) the high guard holds the fists beside the face, out
  of a camera's narrower view, and the stance's lean puts the eyes ahead of them.
- Camera: the eyes, with only the animated offset from the feet smoothed (30/s); aim FOV -12, a scope x0.42; knocked
  down, getting up or dead it stays third person. The body turns with the view and strafes (moveYaw); a grapple or a
  punch going in turns the view with the body instead.
- Guns (realbody.solveGun, gunPose fp / ads): aimed, each gun's sight line goes on the line of sight - weapons.js
  SIGHTS gives the point looked through (rear sight / optic / over the carry handle) and how far ahead of the eye it
  sits; hip fire is pointed where the view looks, low right; held, the gun is low right at the bottom of the view and
  follows it (down to -0.5 rad); reloading it comes up under the eyes; a handgun is held in both hands in front too.
  The rifle's optic is an open tube (LatheGeometry) with a faint lens and a red dot, the RPG's likewise (it was a
  solid block right in front of the eye). Sniper: the HUD scope picture (#scope) and the gun hidden; aimed down the
  sights the crosshair shrinks to a dot. The minigun keeps its hip pose.
- Fists: FP_GUARD / FP_BLOCK (humanoid.js) on top of STANCE / BLOCK, found by a coordinate-descent solver in the lab
  that aimed the knuckles at points ahead of the eyes (lead fist 30 cm ahead, 13 cm down, 10 cm left; rear 24 / 15 /
  12 cm right; blocking, the forearms stand up in front of the face with a gap). Punches play on top unchanged.
- Looking down: the neck, head and upper back bend with the view (s.fpLook; on top of motion capture through a new
  ADD channel `fp`), 0.35 x the view pitch - at 0.6 the eyes went out past the chest.
- The head is no longer shrunk: its mesh gets a copy of its material with colour and depth writes off, so it is out of
  the picture but still casts its shadow (shrinking pulled the neck skin into a funnel in view and took the head off
  the shadow).
- Getting out of a car the view follows the eyes (left at the seat it watched the back of your own jacket climb out);
  cutscenes and photo mode turn first person off and show the head (before, a cutscene started in first person had a
  headless player).
- Lab: sight at screen centre for pistol / smg / shotgun / rifle / lmg / rpg / autoshot (NDC within 0.002); hands seen
  for punch, guard, block, pistol, rifle and the grab; looking down shows shoes, thighs and the shirt hem; no hole in
  the grabbed face; cockpit (sedan / sports / suv) hands on the wheel; swimming, getting in and out of a car and a
  cutscene checked; no errors.
- Weak spots: looking down shows the legs and feet but not the chest (the eyes sit ahead of it); the fists are posed
  from the stance angles, so a hook's arc can cross the middle of the view; at aim the shotgun's stock fills the
  bottom of the view (the eye is 3 cm above the comb); sprinting shows no arms; near plane 0.05 costs depth precision
  far away (distant z-fighting possible, not seen in the shots); in first person the head is invisible to every camera
  (a reflection would show the body without it).

## Round 22 (user request 2026-12-04/05): the map - "건물 전부 갈아엎기, 맵 확장, 밤·비·네온 풍경" ("하루 걸려도 되고 사용량 다 써도 되니까 제대로 만들어"), the lens drops, "거리에 왜이렇게 네온이 많냐", then "자동차 A나D로 옆으로 꺾을 때 너무 드리프트 돼서 운전이 어려워"
Built on branch map-overhaul (one commit per verified piece), merged into main when playable.
- Lens drops (ae3a8c3): a drop flipped the view and magnified far-away things, so on a wet night it showed the black
  sky as a black disc. Now a small convex lens: what is right behind it, slightly enlarged and blurred, a glint on
  top, a bright lower rim, no dark ring; fewer and smaller, only near the screen edges. Strongest in the chase view,
  weak on foot, almost none in first person; none in the cockpit view, indoors, underwater or under a roof.
- Window depth (2ea965c): every facade's glass sits 6-32 cm behind the wall (parallax in the shader), with reveals,
  sills, lintels / keystones on stone, mullions and transoms by building kind, sun shadows in the reveal; the glass
  reflects a skyline of the other buildings (lit windows at night). The depth fades out with distance (no shimmer).
- Buildings by district (60407b4): rounded art-deco hotels on the beach front (eave bands round the corners, wrapped
  corner windows, neon at night), Mediterranean houses with hipped terracotta roofs, shutters and balconies, row
  houses, striped awnings; brick walk-ups with fire escapes in the old town; steel-window lofts with murals in the arts
  district; chamfered glass towers, rounded towers and a four-step stone art-deco skyscraper downtown. Window grids are
  centred per wall, floors are whole storeys. Rounded corners collide as 3 boxes + 4 cylinders (checked on 40
  buildings). Small details (balconies, awnings, fire escapes, AC units) only within 430 m.
- Skyline (9ced31e): glass panes tilted a little each so reflections break up; glass crowns or louvred penthouses
  (walkable) on downtown towers.
- Shop interiors (80c0e64, 265ca5a): real lights per shop computed in the shader (up to 12, near ones merged) with a
  bounce term from wall / floor / ceiling colours; fixtures by shop kind (panels, downlights, pendants, sconces, a
  chandelier, bar LED strips, a pool-table lamp); the club has moving colour spots on a glossy LED floor; people inside
  take the shop's light. Decor: electronics (TV wall, glowing devices), clothes (hanging garments, fitting rooms,
  mirrors), arcade cabinets, hotel lobby (marble columns, sofas, flowers), office lobby security gates.
- Fewer neons (dab019a): no more neon tubes round whole ground floors; signs by shop kind - neon only for bars, clubs,
  arcades, tattoo, diners and hotels, light boxes for shops, pharmacies, banks..., plain letters for cafes,
  restaurants, clothes...; sign text is the shop's Korean name; extra wall signs cut from 2/3 to 3/10; beach hotels:
  half have no neon; tower LED outlines on 30% of towers.
- Shop light on the street (64adc5f): shopstrip.js bakes, per street, a 1 m-step "shop light map" along the shopfront
  line (window colour / brightness, signs, vertical neon). At night pavements get the window light spilling out; on
  wet nights the road reflects windows, signs and neon at their real place and height (streaked by rain, only when
  the shop faces the viewer). Ground-floor windows read the same map, so a lit pavement always has a lit window.
  GPU (978x897): downtown night rain 7.3 ms / clear day 6.7 ms.
- Luna Island and two bridges (adc0d9a): 21 blocks (7x3) across the strait north of downtown, a night-life strip
  round a central plaza (bars, clubs, arcades, diners), pastel art-deco, white marina buildings, metal-panel modern;
  promenade, beach, palms, volleyball. Two cable-stayed bridges (bridges.js: arched decks on box girders and piers,
  stay cables from an A-frame pylon, lit at night: warm gold west, cool white east). Ground is now
  y-aware - layout.baseGround / groundHeight(x, z, y): a point more than UNDER_DECK (1 m) below a deck is under it,
  so swimmers, boats, debris and the camera under a bridge are no longer snapped onto the deck; every caller passes
  its height. Piers and pylons collide (pylon legs in 3 m slices so the walkway beside them stays open).
- Ferris wheel (1b878c5, world/wheel.js): white double-ring truss, staggered spokes, A-frame legs with bracing,
  16 pastel octagonal gondolas that stay level and sway, one turn per 4 min; LEDs on the rims / spokes / hub only at
  night, four patterns; a lit sign. (The old one had neon boxes lit all day.)
- Moon Fountain (5c6e756, world/fountain.js): 24 m travertine basin in Luna's plaza, a ~14 m crescent moon on a
  column with a turning star hung from its upper horn, 12 arching jets that breathe in turn and 6 small bubblers;
  wind ripples, foam where the jets land, rain rings; underwater lights at night, the moon glows softly (brighter at
  the edges). 8 benches facing it (people sit there); the basin is a low wall you walk round.
- Car handling (d1b9e10): holding A or D at speed spun every car. Cause: the stability assist pulled the yaw rate
  towards the kinematic rate (vF / L) tan(delta), which at speed with full digital lock is ~4x what the tyres can hold
  (mu g / v), so the assist itself rotated the car into a spin. Now its target is capped at 0.75 mu g / v (the
  handbrake keeps the free target), and the rear tyres get 1.15x grip off the handbrake so a quick flick straightens
  itself (with equal grip front and rear, both axles slid and nothing damped the yaw). tools/drivetest.mjs runs the
  real Vehicle code on flat ground with scripted keys: body slip holding A at 72 km/h 69-86 deg (spin) -> 3-4,
  108 km/h 82-89 -> 4-7, lift-off mid-corner 85-88 -> 5-6, left-right flick 22-66 -> 5-8, wet <= 9; how far the car
  turns in 1 s unchanged (24-36 deg); handbrake drifts 71-87 deg as before. In game (bridge deck): sedan 62.6 -> 3.9,
  muscle 78.9 -> 4.0.
- Lab: camLab (free-camera shots on a grid, per-frame tick hook), gpuLab (GPU timer query per shot). Every piece
  checked in shots with no errors.
- Weak spots: Luna Island is plain by day (the night strip is the point); the night sea shows no reflections of the
  city lights; the handling numbers come from the flat-ground bench and one in-game run, not from long play.

## Round 23 (user request 2026-12-05): "건물 안 완전 퀄리티 좋고 실제처럼 더 개선시켜줘. 뭐 더 꾸며도 되고 너 알아서 해" (left running overnight), then "한국어로 좀 작업해라"
Built on branch interior-overhaul (one commit per verified piece), merged into main when playable.
- Foundation (91773ed): one interior art atlas (a canvas, height-sorted packing) for posters, menus, TV and arcade
  screens, signs, product labels; decal faces lit by the shop (decal) or lit from inside (glowTex); soft contact
  shadows under furniture and darkening into the corners as a multiply layer (ABuf); oriented boxes, lathes (bottles,
  cups) and tubes. Sun through the glass only: three.js draws shadow casters' back faces, so inside a shell every
  point read as sunlit (odd diagonal bands across floors); the interior shaders now find, per vertex, where the ray to
  the sun crosses the storefront plane, take sun only where that point is in the glass (not the kick plates, header,
  mullions or door frame) and look the shadow up there. The old shops' global point light (it followed under new
  shops' ceilings as a white blob) is on for them only. Room shells by kind (tile grid / open ceiling with ducts,
  sprinkler mains and cable trays / plaster / cove light), skirting, cornices, new floor and wall patterns (porcelain,
  terrazzo, hex tiles, parquet, vinyl, rubber, plaster, striped paper, wood boards), fixtures (grid panels,
  downlights, LED bars, track spots) and fittings (cassette AC, sprinklers, smoke detectors, CCTV dome, exit sign,
  extinguisher, switches, door mat, OPEN neon, hours sticker). tools/lab.js interiorLab (shots of a unit's room).
- Shop fixtures (623ae98, shopfit.js): stock as printed packs (an atlas product face on a box of its colour, 1-4
  facings, sold-out gaps); gondolas, end caps, wall shelves, glass-door coolers (LED strips, wire shelves, cans two
  high, PET, soju, beer, stock behind), cigarette wall, ice-cream freezer, window counter and stools, microwave corner,
  POS counter, steamer, gum rack, ATM, staff door. New convenience store, liquor store and pharmacy layouts.
- Furniture and clothes (2c93db3, furnish.js): cafe chairs, bar stools, tables (napkin holder, condiments, vase or
  number), booths, sofas, potted plants (atlas leaf cards, fig trees), tablecloths, place settings, candles; garments
  on hangers (T-shirts, shirts, dresses, coats, trousers) thick enough to touch, in colour runs; boutique layout
  (feature wall, rails and folded shelves, four-way racks, folded-clothes table, dress forms under spots, fitting
  rooms).
- Interiors by kind (5e3f717, fitout.js, funfit.js): cafe, diner, pizza, bar, barber, laundromat, gym, bank, tattoo,
  arcade, surf shop, lobbies (apartment, office, hotel). Outline-cut plates (surfboards, decks, cabinet sides).
- The old free-standing shops (6021a3b): the 8 old shops (2 stores, 2 diners, 2 gun shops, clothes, safehouse) had
  box interiors. interiors.js keeps the building (walls, pillars, header, roof, glass, door leaves, collision, sign)
  and hands the room to Units (addLegacy): built when near, dropped when far, clerk and customers like the units'.
  Store / diner / clothes use the unit layouts; new ones for the gun shop (gunfit.js: glass cases with handguns on
  felt, counter and POS, partition with a gate, long-gun wall, ammo shelves and gondolas, camo racks, vests, safes,
  gear wall, range door and targets) and the safehouse (homefit.js: a loft - living room, bedroom, kitchen with an
  island, dining table, sideboard, split AC, desk with a heist board, curtains). A stand-in room (one vertex-colour
  mesh: floor, walls, ceiling, blocks of the fittings) shows until the real one is built. The door side comes from
  seed bit 3 (seed parity put 6 of 7 doors on one side; now 3 and 4). Checked: all 8 build, clerk labels, customers,
  counter prompts, the door is open and the glass beside it blocks.
- Build performance (e9bc865): a whole shop was built in one frame - liquor store 132 ms, large store 93-126 ms, gun
  shop 29 ms; 95% of it in lathes and cylinders (bottles, cans). Now (1) the stock (shelf fills, cooler drink rows,
  gun displays) is deferred (Kit.defer) and made 4 ms a frame (Units.stock), each piece with its own random stream so
  the result does not depend on the slicing; (2) lathes and smooth cylinders share one ring of vertices per profile
  point (184 -> 57 vertices a bottle), trig tables, no temporary arrays; (3) the buffers are growing Float32Array /
  Uint32Array (half the memory, and the 50-70 ms GC pauses after a big shop are gone); (4) hex colours are parsed
  once. Medians now: liquor 4.0 ms, store 4.4-5.8, gun shop 5.9, pharmacy 2.5, laundromat 4.8, arcade 6.7; stock
  slices 4-7 ms; all 1188 units build without errors (average 6.1 ms). Inside a shop: 5.5-10 ms a frame, 1.3-2.1M
  triangles (1024x768). Cylinders of 8+ sides now shade round (they were faceted).
- Glossy surfaces (pattern 10: bottles, lacquer, porcelain, machines) mirror the lit room with a Fresnel term (uAmb),
  so dark glass reads as glass rather than black plastic.
- Atlas height 3072 -> 3328 (the ammo and price-strip cells did not fit, and then every room build threw).
- Weak spots: the gun shop's open black ceiling keeps it dim; dark bottles still get few lamp highlights (no real
  reflections); the stock appears a few frames after the room (built ~62 m away, so normally unseen); a big shop's
  build can still meet a GC pause now and then (seen in stress loops, 60-95 ms); the clothes-shop clash (a four-way
  rack 3 cm from the till) was found by a collision probe, so other layouts may hide similar ones.

## Round 24 (user request 2026-12-05): fix Round 23's five weak spots (furniture clashes and blocked aisles, the dark gun shop, dark bottles with few highlights, stock appearing after the room, hitches when a big shop is built), "하다가 더 실제처럼 좋아 보이는 게 있으면 더 꾸며도 돼. 말로만 하지 말고 진짜 빡세게 해 줘."
Built on branch interior-polish (one commit per verified piece), merged into main when playable. Every fix was shot
with interiorLab first and again from the same cameras after (shots/r24_*, not in git). Timings come from the lab's
fixed-dt frame stepping in a hidden browser pane that shares the GPU with another tab, so single frames are noisy.
- Layout check (7437b01): tools/lab.js layoutCheck / roomScan / layoutMap build every unit's room (all 1188 units,
  and again with other random layouts: alt) and report furniture in furniture, furniture through a wall, a blocked
  door, a counter whose front cannot be reached, customer and staff spots inside furniture, gaps other than the door
  that let a person in, and floor nobody can walk to (a person of radius 0.33 m on a 10 cm floor grid); layoutMap
  draws the room from above. 1255 findings -> 0. The biggest group (861): rounded and chamfered buildings' corner
  column collision reached into their ground-floor shops as an invisible round wall - now clipped by the shop's
  footprint. Also: a bus stop's back glass 0.9 m in front of two liquor stores' doors (moved to another spot on that
  side), vending machines in front of 16 doors (moved aside), the arcade's prize counter collision added twice and a
  dance machine 0.6 m from it trapping a customer spot, a gym treadmill blocking the front desk (and runners pushed
  off the belt by its collision box - now held on it like a seated patron), a workout spot inside the bench press,
  the electronics shop's counter and displays (counter moved opposite the door), clothes browsers standing inside
  four-way racks, a hotel lobby pillar in a sofa, the bar's pool table in a booth (room for the cue), the tattoo
  sofa in the counter aisle; the gun shop's staff area is marked as closed on purpose. The empty unit was redone (it
  had six overlapping boxes and a big box you could walk through): taped parcels stacked in a corner, flattened
  boxes against a wall, a ladder with paint cans, wires hanging where a light was taken down, a roller tray on a
  drop cloth, filled patches, the outline and screw holes of removed shelving, the old counter's mark on the floor,
  a broom, mail piled behind the door, a tripod work light washing a wall; the to-let notice moved to the glass away
  from the door.
- Open ceilings (b3c752f): real structure - corrugated deck ribs every 0.3 m and steel I-beams about every 3 m that
  skip the lights and rails, with the ducts, sprinkler mains and cable trays hung below the beams. Linear pendants
  send part of their light up (a new up-and-down lamp mode in the interior shader), so the ceiling gets pools of
  light. Down-facing surfaces get a bounce term of their own (uAmbC): the lamps' real light on the floor and walls is
  sampled on a grid and the first bounce off the floor (albedo 0.55) and the walls (0.35) is added. Gun shop: light
  grey ducts and deck, the long-gun wall lights higher and wider (up to the sign above it); cafe: light ceiling paint
  (it has track lights only, so grey read black); arcade: the neon strips hang on wires below the beams, which no
  longer cut them. Same cameras, mean / top-third brightness (0-255): gun shop ceiling 15.8 / 0.8 -> 54.8 / 75.3,
  long-gun wall 22.5 / 3.4 -> 36.9 / 35.1, cafe ceiling 31.5 / 4.0 -> 42.8 / 27.2, gym ceiling 35.9 / 18.0 -> 55.7 /
  64.0, surf shop top third 68.4 -> 108; store, pharmacy, liquor, clothes and safehouse within 7 (top third).
- Bottle reflections (ad8bf4e): glossy things (pattern 10: bottles, lacquer, porcelain, machines) mirror each lamp
  as a 0.3 m disc with a faint halo, and the storefront glass with its mullions (by day the street is several times
  brighter than the shop: road and cars below, sky and the buildings opposite above; dark at night), so near bottles
  get a vertical streak down the body and a glint on the shoulder. The reflection is blurred by its screen footprint
  (fwidth of the reflected direction), so thin bottles do not sparkle from frame to frame. Front-row wine bottles 8
  -> 12 sides, soju and beer 11, PET 10 (octagonal outlines showed up close). Same spots, mean brightness 63.2 ->
  69.5 by day and 63.1 -> 66.1 at night; frame time (R24.perf, minimum per camera) 12.8-18.0 ms before, 13.0-17.3 ms
  after: no difference within the noise.
- Stock with the room (6c3878b): when the player is inside a unit or at its door (out to about 2 m beyond the glass)
  and it is not built yet, it is built at once (the farthest active unit is dropped if the pool is full) and its
  remaining stock is made in that same frame (a teleport, a respawn, a save loaded inside). Walking or driving up
  changes nothing (units are built 62 m out). Sliced stock is now made nearest unit first; unitAt(x, z, pad) gives
  the unit containing a point, or else the nearest within pad (not a neighbour). arriveLab, frames of empty shelves
  after a teleport: liquor store inside 5 -> 0, convenience store door 4 -> 0, gun shop door 3 -> 0, pharmacy door
  2 -> 0, safehouse 0 -> 0; longest frame liquor 149 -> 102-117 ms (room and stock in one go), store 56, gun shop
  37, pharmacy 26 ms.
- Build hitches (505977c): the room and stock buffers (Grow) are no longer new for every unit - two sets take turns
  (takeLayers / giveLayers), so the typed arrays dropped at every doubling are gone. The per-unit materials
  (surface, metal and decal with their own lamp uniforms, glowTex, AO) are made once at start and parked in the scene
  on empty meshes, so they compile behind the loading screen (approaching the first unit used to compile 4 shaders
  on the spot: a 0.2-0.9 s freeze). DBG.bytes counts the interior typed-array allocation and DBG.noPool brings the
  old way back for A/B; buildStress reports MB per build, hopStress the GCs inside frames and frames over 33 ms. A/B
  on one page (buildStress 3 rounds x 15 units, twice each): allocation per build 37.5 / 37.5 -> 10.7 / 9.7 MB,
  build median 7.5 / 6.9 -> 5.9 / 5.7 ms, max 15.7 / 23.5 -> 8.5 / 8.0 ms, frames over 33 ms 2 / 0 -> 0 / 0.
  hopStress (16 teleports): the unit system's own max 18.7 -> 12.7 ms (p99 7.4 -> 5.8 ms). First unit entered: 4-12
  new shaders -> 0, first frame 124-911 -> 55 ms. The big frames left (100 ms - 2.4 s) spend 0-2 ms in the unit
  system: the measuring setup's shared GPU, not this code.
- Safehouse and mirrors (0b7a78f): the loft got a pool table under its lamp in the middle, a floor-to-ceiling wood
  slat partition between the bedroom and a home gym (the bedroom is entered between the partition and the TV wall),
  and the gym itself - brick wall, rubber floor, mirror, dumbbell rack, kettlebells, bench press with a towel and a
  water bottle, punching bag, pull-up bar, plyo box, a track of four spots (their light joins the nearest ceiling
  group, so it takes no lamp slot) - plus a throw and cushions on the sofa, a pizza box, beer bottles and a gamepad
  on the coffee table, a duffel on the safe, an open one spilling cash, a big plant. Mirrors (new pattern 23: gym,
  barber, safehouse) are near-black glass in themselves and show the room by reflected direction: the floor, wall
  and ceiling radiance from the lamps and the bounce (uMir, from packLights), the ceiling's round downlights where
  they really are (the can grid, uCan / uCanN: the reflected ray is run to the ceiling plane) and the windows and
  door. A home's front is glass only in its two windows and its door (uWin): sun and reflections no longer come
  through the solid wall. Pool tables: the felt and the frame were at one height (flickering, the bar's too) and one
  rail was drawn reversed. Checks: layoutCheck 0 over all 1188 units (the safehouse also with 4 other seeds); 9
  other shops within 3 of their mean brightness, the safehouse 71.5 -> 64.9 (the new dark furniture); safehouse build
  2.9-5.5 ms, 1.7 MB; free mode, 120 frames inside the safehouse without errors.
- Merged with main's street chat (ec0ba9f, made in another chat on branch npc-chat) in d01452f: only peds.js (other
  lines) and docs/index.html were touched by both; the page was rebuilt from the merged sources, not text-merged.
  On the merged build: arriveLab 0 frames of empty shelves (liquor, store, gun shop, safehouse), hopStress (8 shops)
  unit system max 14.7 ms, no errors.
- Weak spots: mirrors show no furniture or people (no planar reflection) - up close they read as a tinted panel with
  bright window and door shapes, the downlight dots come only from round can fixtures (not the gym's linear lights),
  the window is a plain gradient and barber mirrors are bright grey-white bands by day; the safehouse uses all 12
  lamp slots, so its table, floor and desk lamps add no light and the home-gym corner is still fairly dim; the home
  sun mask (uWin) is not checked by eye (no sun patch showed at 9, 13 or 17 h); the tattoo shop's ceiling is still
  dark; bottle highlights are softer at night; a build still copies about 10 MB into exact-size geometry arrays; a
  teleport into a big shop is one long frame (100+ ms) on purpose, so the shelves are never empty; the lab's frame
  stepping logs AudioSys non-finite errors (older than this round).

## Round 25 (사용자 요청 2026-12-05): "최대한 모든 의자가 그런 곳에 앉거나 상호작용 할 수 있게 해줘. c가 앉기야. 버스 차 좋은 퀄리티로 추가하고 버스 정류장에서 버스 탈 수 있게해줘. 맵에서 지역 더 추가해줘", 이어서 "게임에 순간이동 할 수 있는 맵이 있어야 해. 그 맵은 그냥 겁나 긴 고속도로야. 멀리서 그 마을 보는 감성? 그리고 차로 빨리 달리는 그 쾌감 ... 완전 멋져야 해 야경이랑 아침에 보는거랑"
브랜치 seats-bus-districts에서 작업했고, 확인을 마친 조각마다 커밋 하나씩. 사진은 shots/hw_*(git에 없음). 시간 수치는 숨겨진 브라우저
창에서 lab의 고정 dt 프레임 진행으로 잰 것이라 한 프레임씩 보면 들쭉날쭉하다.
- 앉기(79b21be): world/seats.js가 앉을 자리 목록이다(격자 검색, 누가 어디 앉았는지 기록, 자리를 가진 가게가 지워지면 같이 지움). 길거리
  벤치, 정류장 벤치, 스카이 타워 전망대, 모든 가게 가구 빌더가 자리를 등록한다. C를 누르면 걸어가서 돌아 앉고, C / F / Space / 이동 키로
  일어난다(레이싱 게임기는 A/D로 조향).
- 시내버스(e24b1f6): vehicles/busmodel.js, 12m 저상버스(문 두 개, 좌석 27석, 손잡이 기둥, LED 행선지, 뒤 2중 바퀴, 밤에 밝은 실내).
- 버스 노선(86351bf): ai/buses.js, world/busroutes.js. 4개 노선 양방향, 정류장 간격 최대 300m(228곳), E로 탑승($2), 빈 자리로 걸어가
  앉음, E/F로 하차 벨, 다음 정류장에서 내림. 사람들이 정류장 벤치에서 기다리다 실제로 탄다. 정류장 안내판에 도착 정보, 지도에 노선·정류장·
  버스 표시.
- 팜 코브(8ed4ccc): world/cove.js, 남서쪽 해협 건너 6x3 블록 섬. 다리 2개(코브 브리지, 선셋 코즈웨이), 타일 분수가 있는 34m 종탑 광장,
  리조트, 빌라, 해변. 5번 버스가 간다. 섬·다리 코드가 이제 루나 섬 하나만 있다고 가정하지 않는다.
- 솔라라 오버시 하이웨이(62318a0): 마을 전체를 바다 위로 한 바퀴 도는 16.3km 순환 도로. 폰의 새 '하이웨이' 앱으로 간다(구간 4곳, 걸어서
  갈 때 탈 차 고르기, 분위기 4가지: 일출 05:54, 아침, 골든 아워, 야경, 그리고 시간 멈추기. "마을로 돌아가기"는 차까지 그대로 떠난 자리로
  돌려놓는다).
  - world/highway.js: 경로(제어점 20개를 지나는 centripetal Catmull-Rom, 약 2m마다 다시 샘플, 높이 다듬기. s는 도로 방향, u는 가로 방향이며
    s가 커지는 방향의 오른쪽이 +. 우측통행이고 순환로는 시계 방향), project()용 10m 최근접 샘플 격자, 플레이어·보행자·차를 위한 노면 높이와
    벽(±1500m 바깥에서 layout.js hooks.deck / hooks.name, collision.js statics.extra, fleet.js collideVehicle), 구역 이름, 레이더와 지도
    그리기, 순간이동 지점 4곳과 화면 전환. 마을에서 멀어지면 안개가 옅어져(fogK) 바다 건너 마을이 보인다.
  - world/hwbuild.js: 노면(아스팔트, 차선, 럼블 스트립, 이음매, 가로등 빛 웅덩이를 자체 셰이더로), 파란 테두리선과 난간이 있는 방호벽,
    중앙분리대, 거더와 교각, 약 50m마다 중앙 가로등(shaderlib hwLight가 360x360 float 도로 지도로 모든 재질을 비춤), 반사판, 노스 스카이
    브리지(156m 역Y자 주탑 2개, 밤에 파랗게 빛나는 사장 케이블 88개, 빨간 항공 장애등), 실제 거리가 적힌 표지판 갠트리 7개, 서쪽 둑길 시내
    쪽의 선라이즈 뷰포인트 휴게소(주차칸, 앉을 수 있는 벤치, 망원경, 가로등, 이름석), 나트륨등의 이스트 아일랜드 터널(0.9km, 4m마다 조명,
    제트팬, 비상구 표시, 이름판 달린 갱문), 날개가 돌고 경고등이 깜박이는 풍력 단지 2곳.
  - ai/hwtraffic.js: 차선마다 1차원으로 서로 따라가는 슬롯 약 550대. 플레이어 620m 안에서는 실제 차가 되고(한 프레임 3대, 순간이동 직후엔
    더 많이) HwDriver가 몬다(pure pursuit, 차간 거리 유지, 차선 변경, 사고 상태). 800m 밖에서는 다시 슬롯이 된다. 먼 슬롯은 인스턴스 대역
    상자로, 모든 슬롯의 전조등·후미등은 빛 점으로 그린다(340m 안의 대역 상자는 숨김).
  - world/islands.js: 바깥 섬 6개는 6km 밖에서 보라고 만든 각진 정이십면체(면 하나가 200m)였다. 고속도로가 그중 3개 옆을 160–340m 거리로
    지나가고 하나는 뚫고 지나가서, 이제 높이 함수 하나를 12m 격자로 샘플한다(먼 두 개는 20m): 울퉁불퉁한 해안, 완만한 해안의 모래턱과
    다른 쪽의 절벽, 능선과 골짜기, 칠한 덤불·숲·바위·마른 꼭대기, 그 위에 셰이더 노이즈. 고속도로는 같은 함수로 터널 위치를 찾고(레이캐스트
    없음) 갱문 근처의 땅을 터널 단면 밖으로 깎아 낸다. 삼각형 9만 6천 개.
  - 카메라: 약 170km/h를 넘으면 시야각이 계속 넓어지고(최대 +7도) 차체에 잔떨림이 들어간다.
  - 사진을 보고 고친 것: 콘크리트 반사율이 선형 0.79라 밤에 가로등 받은 벽이 하얗게 탔다 → 시내 다리처럼 0.5. hwLight가 가로등보다 위에
    있는 건 높이와 상관없이 다 비췄다(사장 케이블이 통째로 하얗게 빛남) → 가로등 머리 위는 비추지 않음. 뷰포인트에 세운 차가 3m 앞 벤치에
    전조등을 쏘았다 → 출발할 때까지 전조등을 꺼 둠(v.lightsParked). 지도가 고속도로에서 확대된 채 열렸다 → 순환로 전체가 보이게 열고
    0.07까지 축소 가능. 터널 길이 글자가 고정값이었다 → 실제 길이로 계산.
  - 확인한 것: 순환로 16.3km, 최소 반지름 490m, 마을에서 가장 가까운 지점 1806m. 슈퍼카가 정지에서 15초에 약 190km/h, 노면 위 최고 약
    217km/h(노면을 벗어난 적 없음). 방호벽 쪽으로 핸들을 꺾으면 차체가 벽에서 멈춤(중심 u 13.76, 벽 14.8), 중앙분리대 쪽은 1.44(분리대
    0.42). 차들 사이로 추월하는 자동 주행이 11km(s 2400 → 13360, 터널 통과, 빠른 낮밤 한 바퀴)를 평균 150–216km/h로 달렸고 충돌 0, 오류 0,
    주변 실제 차 43–49대, 사고 차 0, 형상 수와 힙 변화 없음. 걸어서(차 생성), 뷰포인트 벤치에 앉아서, 별 3개 수배 중(수배 풀림)에 순간이동하면
    모두 차에 앉은 채 도착. 돌아가면 차가 원래 자리로 가고 안개와 교통이 시내 값으로 돌아옴. 고속도로 프레임 시간 중간값 14–19ms(1024x768,
    GPU 동기화). 시내는 고속도로와 섬을 그릴 때와 안 그릴 때가 같음(A/B 차이가 오차 안).
- 약점: 섬에 나무가 없고(숲은 색칠뿐) 밤 쪽은 거의 검다. 터널 갱문 윗벽이 밋밋한 밝은 상자다. 새벽과 해 진 직후의 파란 시간에 가로등 빛
  웅덩이가 아스팔트에 아직 밝게 보인다. 자동 주행은 내가 만든 것이라 실제 플레이어는 차에 더 자주 부딪힐 것이다(180km/h 추돌이면 체력 약
  490 감소). 플레이어 최고 속도는 차가 정한다(슈퍼카 약 220km/h). 고속도로 전용 부스트는 없다. 먼 차의 대역 상자는 망원경으로 보면 조잡하다.
  화면 전환의 CSS transition은 탭이 그려지는 동안만 돈다(플레이할 땐 괜찮고 숨겨진 시험 창에서만 이상함). 라디오 자막이 레이더 위에 겹칠 수
  있다.

## Round 26 (사용자 요청 2026-12-06): "네가 이 게임 알아서 더 GTA6같게 해줘. 그래픽도"
방향은 내가 정했다. 다른 게임의 이름·인물·지도·로고는 쓰지 않고, 그 장르의 느낌(햇살 강한 해안 도시의 공기, 하늘, 물놀이)만 솔라라
베이식으로 넣었다. 브랜치 gta6-look, 확인한 조각마다 커밋 하나. 사진은 shots/g6_*(git에 없음), 실험 도구는 tools/g6.js. 시간 수치는 숨겨진
브라우저 창에서 lab의 고정 dt 프레임으로 잰 것(1024x768 근처, GPU 동기화)이라 한 프레임씩 보면 들쭉날쭉하다.
- 입체 뭉게구름(b0664f1): engine/clouds.js. 하늘 360도를 2048x512 파노라마에 광선 추적(세로는 sqrt(고도) 매핑)하고, 프레임마다 1/16 띠만
  새로 그려 지난 결과에 섞는다(시간 누적). 곡면 지구의 구름층, GPU로 만든 128^3 3D 노이즈, Beer 법칙, 앞뒤 두 갈래 위상함수, 다중 산란
  근사, powder 효과, 구름에 닿으면 촘촘해지는 걸음. 구름 분포와 땅의 구름 그림자가 같은 2D 필드(shaderlib GLSL_CLOUDCOV)라 하늘의 구름
  밑에 그림자가 진다. 밤엔 도시 불빛이 구름 밑면을 주황으로 물들인다. 품질별 해상도: 낮음 없음, 중간 1024, 높음·최상 2048. 400m 넘게
  움직이거나 시간·날씨를 바꾸면 전체를 다시 그린다.
- 색감과 공기감(344fc22): 해 반대쪽 안개·수평선을 차갑게 하는 대기 원근(uFogShade/uHorShade, 모르는 재질은 예전 안개 그대로), 시간대 색
  표 손질(16.6시·18.7시), 모래 색. GPU 전용 눈 적응: 로그 휘도를 64x64 밉맵으로 평균, 1x1 float 두 장을 번갈아 천천히 따라감(밝아질 때
  2.2, 어두워질 때 1.1 log2/초), 노출에 0.72–1.5배로 곱함(main.js AE: 세기 0.4, 기준 낮 -2.1 · 밤 -5.1). 렌즈 플레어: 해 원반 16점이 보이는
  정도를 GPU에서 재서 고스트 6개, 고리, 가로 줄기.
- 밤바다(397e6fe): 바다가 하늘만 비추던 것을 차·유리와 같은 반사 프로브(도시가 담긴 128px 큐브)로 바꿔 밤에 불빛이 물에 담긴다. 얕은
  물가의 간접 정반사를 줄여 골든 아워 바다가 하얗게 뜨던 것이 사라졌고, 밤 정반사 상한을 낮춰 해 진 직후의 흰 덩어리가 반짝이는 길이 됐다.
- 제트스키(15225a8): vehicles/jetski.js. 윤곽을 돌출해 뱃머리를 들고 바닥을 V자로 만든 선체, 아래 띠 색(선체 좌표의 셰이더로 선명하게),
  고무 테두리, 좌석·카울·앞유리·손잡이. 물 위 운전은 앞뒤·옆 속도를 따로 다룬다(옆은 용골이 잡아 줌, 지난 방향으로 되돌려서 꺾을 때
  미끄러짐), 제트라 스로틀을 열어야 잘 꺾이고, 회전할 때 안쪽으로 기울고, 플레이닝하면 뱃머리가 든다. 최고 약 75km/h, 부스트 95km/h,
  Space 점프. 모래·부두·벽(groundHeight가 선체보다 높은 곳)과 시설물(statics)에 막히고, 세게 부딪히면 라이더가 튕겨 나간다. 노즐 물보라
  (35%는 물방울 모양), 뱃머리 물보라(밤엔 어둡게), 끝마다 제 나이로 퍼지고 사라지는 흰 항적(CPU로 갱신하는 리본, 정점 알파).
  - 플레이어: 다리를 벌려 올라탄 자세(humanoid straddle), 운전대 IK(realbody.solveWheel)를 손잡이에 돌려써서 두 손이 손잡이를 잡고 같이
    돈다. 부두에서 타고 내리기(내릴 자리 17곳을 보고 마른 곳 우선), 바다에서 내리면 수영, 물에서 다시 타기. 1인칭은 라이더 눈 위치.
  - 서쪽 해변 물가(시작 지점 근처) 3대, 동쪽 마리나 부두 끝 4대. 폰 차량 소환의 '웨이브러너 제트스키'는 90m 안의 가장 가까운 물가로
    배달(배달분은 4대까지). 미니맵에 하늘색 점. 미션 차·스토리의 '차 구하기'·하이웨이에서는 제외. 부서지면 가라앉고 정박분은 제자리에
    다시 생긴다.
  - 사진을 보고 고친 것: 라이더가 고속에서 손잡이 뒤로 40cm 떨어져 있었다 → 플레이어가 제트스키보다 먼저 갱신돼 한 프레임 전 자리에 앉음.
    제트스키를 먼저 갱신. 1인칭 카메라가 머리 뒤에 있어 자기 옷깃이 보임 → 눈을 앞으로. 물보라가 동그란 연기 덩어리 같았음 → 작고 많게,
    일부는 물방울. 한 대가 부품 15개였음 → 재질별로 합쳐 10개, 80m 밖에서는 잔부품 숨김.
- 확인한 것: 오류 0. 낮·오후·골든 아워·해질녘·밤·비 오는 밤과 구름 세트, 밤바다 세트 사진. 제트스키: 해변 3대·마리나 2대에서 타기,
  가속·회전·부스트·점프·1인칭·옆모습, 부두에서 내리면 부두 위(y 0.55), 바다에서 내리면 수영 후 다시 타기. 프레임 시간 중간값(기본 세트)
  9.7–12.5ms, 제트스키가 보이는 장면 10.5–11.3ms. 구름이 프레임에 더하는 비용은 약 1–2ms.
- 약점: 바다 면이 평평하고(물결은 법선뿐) 제트스키 출렁임은 작은 계산 파도라서, 큰 파도를 타고 나는 점프는 없다(Space 점프로 대신).
  선체가 물에 잠긴 부분을 물이 가리지 않아 조금 물 위에 얹힌 느낌이다. 제트스키는 총에 맞지 않고(G.vehicles 밖), 정박한 보트와는 부딪히지
  않고 통과하며, 모래 위로 완전히 올라가면 빠져나올 수 없다(폰으로 새로 부르기). 다른 사람이 타는 제트스키는 없다. 경찰차가 바다로
  못 따라와서 제트스키로 수배를 피하기 쉽다. 렌즈 플레어는 사진에서 해가 구름에 가려 가로 줄기만 확인했다. 해 정면 골든 아워 바다는 좋아
  졌지만 반짝임 덩어리가 크다(빛 번짐). 다리 주탑 야간 조명이 가까이서 하얗게 탄다(예전부터). 구름은 400m 넘게 움직이면 한 번에 다시
  그려서 그 프레임이 무겁다.

## Round 27 (사용자 요청 2026-12-06): "약점들도 고쳐줘" + "구름이 위로 긴 느낌, 비현실적이야"
Round 26에서 적은 약점을 고쳤다. 작업 중에 사용자가 보낸 스크린샷(해질녘 하늘)을 보고 구름 모양부터 다시 잡았다. 브랜치 gta6-look,
사진은 shots/r27_*(git에 없음), 실험 도구는 tools/g6.js(fix·cl2·cloudBig·swell 세트, g6surf, g6npc).
- 구름 모양(engine/clouds.js): 사용자가 지적한 세 가지를 고쳤다. ① 세로 기둥: 구름 높이가 덮임 필드와 거의 상관없이 최대 2.2km까지 솟아서,
  작은 덩어리도 판 위에 세운 탑이 됐다. 이제 덩어리 가운데(core: 덮임 필드가 문턱을 얼마나 넘었나)에서 가장 높고 가장자리로 갈수록 낮다.
  위로 갈수록 노이즈가 더 커야 구름으로 남게 해서 옆면이 안으로 둥글게 말려 돔(콜리플라워 머리)이 된다. 발치도 조금 들어가서 우산 같은
  치마가 사라졌다. 최고 높이 약 1.8km(구름층 두께의 0.8, 큰 덩어리만). ② 톱니 가장자리: 파노라마 화소마다 광선 방향이 고정이라 가장자리가
  화소 계단으로 보였다. 그릴 때마다 화소 안에서 광선을 R2 수열로 흔들고, 기존의 시간 누적으로 섞어서 부드러워졌다(uTexel). ③ 지평선의
  납작한 판·버섯: ①로 함께 사라졌다. 사진(r27_cl_before → a1 팬케이크 → a2 → a3)을 보고 세 번 맞췄다.
- 구름 끊김: 400m 넘게 움직이면 하늘 전체를 두 번씩 한 프레임에 다시 그리던 것을, 프레임마다 띠 4개씩 따라잡게 바꿨다(catchUp). 시간·날씨를
  한 번에 바꿀 때만 예전처럼 한꺼번에 그린다.
- 해 반짝임: 직접 정반사 상한을 낮(40)에서 13으로 줄이고, 잔물결 노이즈로 쪼개서 빛 번짐 덩어리 대신 반짝이는 길이 됐다. 렌즈 플레어는 구름을
  치우고 해를 정면에 둔 사진(sunAim)으로 고스트·고리·가로 줄기를 확인했다.
- 다리 주탑 야간 조명: 다리 위쪽 띠 0.85 → 0.4, 위로 갈수록 0.24·0.12, 머리 0.13. 가까이서도 하얗게 타지 않는다.
- 진짜 너울(world/swell.js 새 파일): 남서쪽에서 오는 긴 너울(높이 0.42m, 파장 35m)과 비스듬한 짧은 너울(0.2m, 19m), 깊은 물 분산
  w = sqrt(gk). 같은 식을 CPU(swellHeight)와 GLSL(GLSL_SWELL)로 만들어서 보이는 물과 떠 있는 것이 맞는다. 얕은 물(깊이 1→7m)과 마리나
  안에서는 잦아들고, 비가 오면 1.8배까지 커진다.
  - 카메라를 따라다니는 480m 격자(2m 칸, 칸에 맞춰 움직여 정점이 흐르지 않음)를 너울만큼 올리고 내린다. 가장자리 60%→94%에서 평평해져서
    먼 바다와 이음매가 없다. 평평한 바다는 격자 자리를 discard하고, 격자는 평평한 바다가 원래 없던 섬 사각형(742m)을 비운다. 170m보다 높이
    올라가거나 격자가 섬 안에만 있으면 끈다. 바다 법선은 어디서나 너울 기울기를 쓴다(얕은 곳은 35%). 반사 프로브에도 격자를 넣었다.
  - 제트스키는 그 너울 위에 뜬다(작은 잔물결 추가). 물은 선체를 밀어 올리기만 하고 당기지 못하게(아래로는 중력까지만) 바꿔서, 빠르게
    너울 꼭대기를 넘으면 저절로 뜬다(g6surf: 12초 주행에 7번, 가장 길게 0.4초). 항적과 물보라도 너울 높이에 놓이고, 수영하는 사람도 출렁인다.
- 제트스키:
  - 총에 맞는다: 총알 판정에 G.jetskis.list를 넣었다. 좌석보다 위에 맞으면 라이더가 맞는다(플레이어든 NPC든). 폭발에도 부서지고 날아간다.
  - 정박 보트: 요트가 길이 13m인데 가운데 반지름 2.2m 기둥 하나뿐이라 뱃머리·꼬리를 뚫고 지나갔다. 배 길이를 따라 기둥을 여러 개(끝으로
    갈수록 가늘게) 세웠다.
  - 모래에 올라가도 빠져나온다: 완전히 마른 곳에서는 라이더가 발로 밀듯 천천히(1.4m/s) 앞뒤로 움직이고 조금 꺾인다.
  - 물 거품 고리: 선체 윤곽 바로 안쪽에서 바깥 0.55m까지 흰 띠, 너울 기울기를 따라 기울고 빠를수록 넓고 하얗다. 선체가 물 위에 얹혀 보이던
    것이 줄었다.
- 다른 사람이 타는 제트스키: 서쪽 해변 앞바다와 마리나 앞바다에 도는 길(깊이 4.9m 이상인 점들)을 한 대씩 돈다(플레이어가 1km 안에 있을
  때, 시속 55–80km). 라이더는 플레이어와 같은 올라탄 자세와 손잡이 그립. 쏘거나 세게 부딪히면 물에 떨어지고 제트스키는 비어서 탈 수 있다.
  1분 뒤 새 라이더가 돈다.
- 경찰 제트스키: 수배 중에 바다에 있으면(제트스키 또는 수영) 150–190m 떨어진 깊은 물에서 나온다(별 1–3개 한 대, 4개부터 두 대). 앞질러
  겨냥해 쫓고, 별 3개부터 들이받고, 별 2개부터 50m 안에서 권총을 쏜다(명중률은 거리와 서로의 속도 차이로). 보이는 동안 경찰이 플레이어를
  놓치지 않는다(spotted). 빨강·파랑 경광등이 깜박인다. 수배가 풀리면 떠나고 400m 밖에서 사라진다. 제트스키끼리 부딪히면 밀려나고 피해를
  나눠 받으며, 세게 받히면 플레이어도 튕겨 나간다.
- 확인한 것: 오류 0. 구름 사진(옆·아래·해 쪽·높은 곳·흐림, 1280x720 확대), 해 정면·다리 탑 사진, 너울 사진(낮은 눈높이·옆·해변 쪽·격자
  이음매·마리나·밤), 제트스키 정박·주행 사진. g6surf: 시속 86–89km, 너울 ±0.6m, 꼭대기에서 저절로 7번 뜸. g6board: 부두 타고 내리기·바다
  에서 내려 수영·물에서 다시 타기 그대로. g6npc: NPC가 깊이 5m 이상 물에서 시속 59–76km로 돎. 경찰 제트스키가 나와서 시속 96–108km로
  165m→30m까지 따라붙고 쏨. 성능: 같은 시각에 바꾸기 전 빌드(e0bd7c4)와 번갈아 재니 기본 세트 중간값이 이전 13.7–27.1ms, 지금 15.1–19.5ms로
  흔들림 안이다. 구름이나 너울 격자, NPC를 꺼도 차이가 없었다. Round 26 때(9.7–12.5ms)보다 둘 다 느린 건 그 시각 컴퓨터 상태 차이다.
- 약점: 경찰 라이더는 쏠 때 총을 든 팔이 보이지 않는다(차에서 쏘는 플레이어와 같은 방식). NPC·경찰 제트스키 엔진 소리가 없다. 해안을 따라
  얕은 물로 도망치면 경찰이 깊은 물로 돌아가느라 뒤처진다. 가까이 낮은 눈높이에서 보면 항적 띠의 곧은 가장자리가 드러난다. 너울은 바다
  전체가 같은 방향이라, 섬 뒤에서 너울이 꺾이거나 부서지는 모습은 없다. 구름은 먼 구름이 아직 조금 둥근 콩 모양이고, 큰 덩어리의 콜리
  플라워 결은 가까이서만 보인다.
