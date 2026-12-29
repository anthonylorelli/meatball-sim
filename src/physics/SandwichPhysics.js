/**
 * Coupled 3D Meatball Sandwich Bite Physics Engine
 *
 * Models the biomechanics and fluid-structure interaction of biting into a
 * meatball sub at 120 Hz fixed substeps:
 *  - Upper & lower hoagie roll halves as 17-node viscoelastic Euler-Bernoulli beams
 *  - 4 squishable viscoelastic meatballs with Poisson bulging, rotational inertia,
 *    Hertzian inter-meatball contact, and Coulomb static/kinetic stick-slip friction
 *  - Wedge-angle force decomposition: F_normal, F_squeeze = F_N * sin(theta), F_friction
 *  - Squeeze-film marinara hydrostatic pressure field + 280 fluid droplets & board splatters
 *  - 44 Kelvin-Voigt viscoelastic melted mozzarella adhesion tethers (stretch & snap)
 *  - Upper/lower anatomical jaw closure with localized incisor indentation & shear
 *  - Optional rear hand pinch grip creating a real counter-wedge containment force
 *
 * Units:
 *  - Positions in centimeters (1 world unit = 1 cm)
 *  - Forces in Newtons (N), Pressures in kPa, Angles in degrees/radians
 */

export const PRESETS = {
  blowout: {
    name: 'Classic Blowout',
    subtitle: 'Saucy roll, crispy crust, no rear grip — textbook ejection',
    biteForce: 115,
    sauceLubrication: 0.82,
    crustStiffness: 0.78,
    cheeseAdhesion: 0.25,
    biteX: -7.4,
    rearGrip: false,
    timeScale: 0.45,
  },
  proGrip: {
    name: 'Pro Pinch Grip',
    subtitle: 'Same saucy sub, rear pinch creates counter-wedge containment',
    biteForce: 115,
    sauceLubrication: 0.82,
    crustStiffness: 0.78,
    cheeseAdhesion: 0.25,
    biteX: -7.4,
    rearGrip: true,
    timeScale: 0.45,
  },
  cheeseLock: {
    name: 'Mozzarella Lock',
    subtitle: 'Heavy melted cheese tethers resist wedge squeeze-out',
    biteForce: 110,
    sauceLubrication: 0.65,
    crustStiffness: 0.62,
    cheeseAdhesion: 0.95,
    biteX: -7.4,
    rearGrip: false,
    timeScale: 0.45,
  },
  directChomp: {
    name: 'Direct Meatball Chomp',
    subtitle: 'Incisors strike meatball #1 directly — peak compression & shear',
    biteForce: 145,
    sauceLubrication: 0.55,
    crustStiffness: 0.50,
    cheeseAdhesion: 0.60,
    biteX: -5.8,
    rearGrip: false,
    timeScale: 0.35,
  },
};

const ROLL_LENGTH = 20.0; // x from -10 to +10 cm
const ROLL_HALF_LEN = ROLL_LENGTH * 0.5;
const NUM_NODES = 17;
const NODE_DX = ROLL_LENGTH / (NUM_NODES - 1); // 1.25 cm
const MEATBALL_RADIUS = 1.98;
const MEATBALL_MASS_KG = 0.055; // 55 grams
const GRAVITY_CM = 981.0; // cm/s^2
const BOARD_Y = 0.0;
const NUM_SAUCE_PARTICLES = 280;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

// Deterministic pseudo-random generator for reproducible resets
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class SandwichPhysics {
  constructor() {
    this.params = { ...PRESETS.blowout };
    this.time = 0;
    this.substepDt = 1 / 120;
    this.accumulator = 0;
    this.paused = false;

    // Jaw / bite control state
    this.biteMode = 'idle'; // 'idle' | 'biting' | 'holding' | 'releasing' | 'manual'
    this.biteAnimTime = 0;
    this.biteClosure = 0; // 0 = wide open, 1 = fully closed
    this.targetClosure = 0;
    this.upperJawY = 10.6;
    this.lowerJawY = -2.2;
    this.appliedBiteForceN = 0;
    this.appliedShearForceN = 0;
    this.crustFractured = false;

    // Roll beam nodes
    this.numNodes = NUM_NODES;
    this.rollHalfLen = ROLL_HALF_LEN;
    this.topNodes = [];
    this.botNodes = [];
    this.pressureField = new Float32Array(NUM_NODES); // kPa along roll

    // Meatballs, cheese tethers, sauce droplets
    this.meatballs = [];
    this.cheeseStrands = [];
    this.sauceParticles = [];
    this.splatters = [];

    // Aggregate telemetry for HUD & charts
    this.telemetry = {
      time: 0,
      biteForceN: 0,
      normalForceN: 0,
      squeezeForceN: 0,
      frictionForceN: 0,
      cheeseForceN: 0,
      pressureForceN: 0,
      gripForceN: 0,
      shearStressKpa: 0,
      peakPressureKpa: 0,
      wedgeAngleDeg: 0,
      muStatic: 0.12,
      muKinetic: 0.07,
      criticalRatio: 0, // F_squeeze / (F_f_max + F_cheese)
      status: 'READY', // READY | STABLE | CRITICAL | SLIPPING | EJECTED
      ejectedCount: 0,
      snappedStrands: 0,
      maxExitSpeedCmS: 0,
    };

    // Active 3D force vectors for renderer
    this.forceVectors = [];

    this.reset();
  }

  setParam(key, value) {
    this.params[key] = value;
    if (key === 'sauceLubrication') {
      this._updateFrictionCoeffs();
    }
  }

  applyPreset(presetKey) {
    const preset = PRESETS[presetKey];
    if (!preset) return;
    this.params = { ...preset };
    this.reset();
  }

  triggerBite() {
    if (this.biteMode === 'biting') return;
    // If meatballs already ejected or roll crushed, reset cleanly before a new bite
    if (this.telemetry.ejectedCount > 0 || this.biteClosure > 0.7) {
      this.reset();
    }
    this.paused = false;
    this.biteMode = 'biting';
    this.biteAnimTime = 0;
  }

  setManualClosure(value) {
    this.biteMode = 'manual';
    this.targetClosure = clamp(value, 0, 1);
  }

  _updateFrictionCoeffs() {
    const s = clamp(this.params.sauceLubrication, 0, 1);
    // Dry crusty bread: mu_s = 0.68, mu_k = 0.52
    // Heavy marinara film: mu_s = 0.055, mu_k = 0.032
    const curve = Math.pow(s, 0.85);
    this.telemetry.muStatic = lerp(0.68, 0.055, curve);
    this.telemetry.muKinetic = lerp(0.52, 0.032, curve);
  }

  reset() {
    const rand = mulberry32(421337);
    this.time = 0;
    this.accumulator = 0;
    this.biteMode = 'idle';
    this.biteAnimTime = 0;
    this.biteClosure = 0;
    this.targetClosure = 0;
    this.upperJawY = 10.6;
    this.lowerJawY = -2.0;
    this.appliedBiteForceN = 0;
    this.appliedShearForceN = 0;
    this.crustFractured = false;
    this.telemetry.maxExitSpeedCmS = 0;

    this._updateFrictionCoeffs();

    // Initialize 17 lengthwise nodes for top and bottom roll halves
    this.topNodes = [];
    this.botNodes = [];
    for (let i = 0; i < NUM_NODES; i++) {
      const u = i / (NUM_NODES - 1);
      const x = -ROLL_HALF_LEN + u * ROLL_LENGTH;
      // Slight natural taper at front and rear ends of the hoagie roll
      const endTaper = 1.0 - 0.14 * Math.pow(2 * u - 1, 4);
      const topInnerY0 = 5.95 * endTaper + 0.35 * (1 - endTaper) * 4.0;
      const botInnerY0 = 1.75 + 0.18 * Math.pow(2 * u - 1, 4);

      this.topNodes.push({
        i,
        x,
        y: topInnerY0,
        y0: topInnerY0,
        vy: 0,
        indent: 0,
        prevY: topInnerY0,
        slope: 0,
        strain: 0,
      });

      this.botNodes.push({
        i,
        x,
        y: botInnerY0,
        y0: botInnerY0,
        vy: 0,
        indent: 0,
        prevY: botInnerY0,
        slope: 0,
        strain: 0,
      });
      this.pressureField[i] = 0;
    }

    // Initialize 4 viscoelastic meatballs along the sub
    const mbXs = [-6.35, -2.15, 2.05, 6.25];
    this.meatballs = mbXs.map((mx, idx) => ({
      id: idx,
      label: `M${idx + 1}`,
      x: mx,
      y: 3.85,
      z: (idx % 2 === 0 ? 1 : -1) * 0.14,
      vx: 0,
      vy: 0,
      vz: 0,
      rx: rand() * Math.PI,
      ry: rand() * Math.PI,
      rz: rand() * Math.PI,
      wx: 0,
      wy: 0,
      wz: 0,
      radius: MEATBALL_RADIUS,
      mass: MEATBALL_MASS_KG,
      squashY: 1.0,
      squashVel: 0,
      bulgeXZ: 1.0,
      inBun: true,
      slipping: false,
      ejected: false,
      hitBoard: false,
      // Per-step force breakdown (in Newtons)
      forces: {
        normalTop: { x: 0, y: 0, z: 0 },
        normalBot: { x: 0, y: 0, z: 0 },
        squeeze: { x: 0, y: 0, z: 0 },
        friction: { x: 0, y: 0, z: 0 },
        cheese: { x: 0, y: 0, z: 0 },
        pressure: { x: 0, y: 0, z: 0 },
        contact: { x: 0, y: 0, z: 0 },
        grip: { x: 0, y: 0, z: 0 },
        tooth: { x: 0, y: 0, z: 0 },
        total: { x: 0, y: 0, z: 0 },
      },
      normalMag: 0,
      wedgeAngleRad: 0,
    }));

    // Initialize 43 melted mozzarella viscoelastic tether strands (zero pre-tension at rest)
    this.cheeseStrands = [];
    for (let m = 0; m < this.meatballs.length; m++) {
      const mb = this.meatballs[m];
      for (let k = 0; k < 10; k++) {
        const isTop = k < 7;
        const angle = (k / (isTop ? 7 : 3)) * Math.PI * 2 + m * 0.7;
        const localX = Math.cos(angle) * 1.15;
        const localZ = Math.sin(angle) * 1.35;
        const localY = isTop ? 1.45 : -1.45;
        const bunX = clamp(mb.x + localX * 0.85, -ROLL_HALF_LEN + 1.0, ROLL_HALF_LEN - 1.0);
        const bunZ = clamp(localZ * 1.05, -2.5, 2.5);
        const nodes = isTop ? this.topNodes : this.botNodes;
        const sample = this.sampleBun(nodes, bunX);
        const ax = bunX;
        const ay = sample.y + (isTop ? -0.08 : 0.08);
        const az = bunZ;
        const bx = mb.x + localX;
        const by = mb.y + localY;
        const bz = mb.z + localZ;
        const initDist = Math.hypot(ax - bx, ay - by, az - bz) + 0.08;

        this.cheeseStrands.push({
          type: isTop ? 'top' : 'bot',
          mbIndex: m,
          localOffset: { x: localX, y: localY, z: localZ },
          bunX,
          bunZ,
          restLen: initDist,
          maxStretch: 2.6 + rand() * 2.2,
          stiffness: 0.9 + rand() * 0.4,
          thickness: 0.14 + rand() * 0.11,
          snapped: false,
          stretchRatio: 1.0,
          tensionN: 0,
          ax,
          ay,
          az,
          bx,
          by,
          bz,
        });
      }
      // Inter-meatball melted cheese bridges
      if (m < this.meatballs.length - 1) {
        const nextMb = this.meatballs[m + 1];
        const zOff = (rand() - 0.5) * 1.6;
        const yOff = 0.7 + rand() * 0.7;
        const ax = mb.x + 1.4;
        const ay = mb.y + yOff;
        const az = mb.z + zOff;
        const bx = nextMb.x - 1.4;
        const by = nextMb.y + yOff;
        const bz = nextMb.z + zOff;
        const initDist = Math.hypot(ax - bx, ay - by, az - bz) + 0.1;

        this.cheeseStrands.push({
          type: 'bridge',
          mbIndex: m,
          mbIndexB: m + 1,
          localOffset: { x: 1.4, y: yOff, z: zOff },
          localOffsetB: { x: -1.4, y: yOff, z: zOff },
          restLen: initDist,
          maxStretch: 3.4 + rand() * 1.8,
          stiffness: 1.1,
          thickness: 0.18 + rand() * 0.08,
          snapped: false,
          stretchRatio: 1.0,
          tensionN: 0,
          ax,
          ay,
          az,
          bx,
          by,
          bz,
        });
      }
    }

    // Initialize 280 marinara sauce particles coated around meatballs & bun cavity
    this.sauceParticles = [];
    this.splatters = [];
    for (let i = 0; i < NUM_SAUCE_PARTICLES; i++) {
      const mIdx = i % this.meatballs.length;
      const mb = this.meatballs[mIdx];
      const theta = rand() * Math.PI * 2;
      const phi = Math.acos(2 * rand() - 1);
      const r = MEATBALL_RADIUS * (0.96 + rand() * 0.34);
      const px = clamp(mb.x + r * Math.sin(phi) * Math.cos(theta) * 1.15, -ROLL_HALF_LEN + 0.6, ROLL_HALF_LEN - 0.5);
      const py = clamp(mb.y + r * Math.cos(phi) * 0.85, 2.0, 5.75);
      const pz = clamp(mb.z + r * Math.sin(phi) * Math.sin(theta) * 1.05, -2.9, 2.9);

      this.sauceParticles.push({
        x: px,
        y: py,
        z: pz,
        vx: 0,
        vy: 0,
        vz: 0,
        radius: 0.16 + rand() * 0.18,
        inBun: true,
        splattered: false,
        attachedMb: mIdx,
        isBasil: i % 19 === 0, // occasional green basil fleck!
      });
    }

    this._computeTelemetryAndVectors();
  }

  // Sample top or bottom bun inner height and slope at any X
  sampleBun(nodes, x) {
    const u = (x + ROLL_HALF_LEN) / NODE_DX;
    const idx = clamp(Math.floor(u), 0, NUM_NODES - 2);
    const frac = clamp(u - idx, 0, 1);
    const n0 = nodes[idx];
    const n1 = nodes[idx + 1];
    const y = lerp(n0.y, n1.y, frac);
    const slope = (n1.y - n0.y) / NODE_DX;
    const vy = lerp(n0.vy, n1.vy, frac);
    const indent = lerp(n0.indent, n1.indent, frac);
    return { y, slope, vy, indent, idx, frac };
  }

  step(frameDt) {
    if (this.paused) return;
    const clampedDt = Math.min(frameDt, 0.05);
    const scaledDt = clampedDt * this.params.timeScale;
    this.accumulator += scaledDt;

    let steps = 0;
    while (this.accumulator >= this.substepDt && steps < 8) {
      this._fixedStep(this.substepDt);
      this.accumulator -= this.substepDt;
      steps++;
    }
    this._computeTelemetryAndVectors();
  }

  stepOnce() {
    this._fixedStep(this.substepDt * 2);
    this._computeTelemetryAndVectors();
  }

  _fixedStep(dt) {
    this.time += dt;
    this._updateFrictionCoeffs();

    // 1. Update Jaw Kinematics
    this._updateJaw(dt);

    // 2. Reset per-step forces on meatballs
    for (const mb of this.meatballs) {
      const f = mb.forces;
      f.normalTop.x = f.normalTop.y = f.normalTop.z = 0;
      f.normalBot.x = f.normalBot.y = f.normalBot.z = 0;
      f.squeeze.x = f.squeeze.y = f.squeeze.z = 0;
      f.friction.x = f.friction.y = f.friction.z = 0;
      f.cheese.x = f.cheese.y = f.cheese.z = 0;
      f.pressure.x = f.pressure.y = f.pressure.z = 0;
      f.contact.x = f.contact.y = f.contact.z = 0;
      f.grip.x = f.grip.y = f.grip.z = 0;
      f.tooth.x = f.tooth.y = f.tooth.z = 0;
      f.total.x = f.total.y = f.total.z = 0;
      mb.normalMag = 0;
      mb.wedgeAngleRad = 0;
    }

    // 3. Solve Bread Roll Beam Dynamics (Jaw bite + Rear Pinch Grip + Bending Stiffness)
    this._solveBreadBeams(dt);

    // 4. Solve Hydrostatic Squeeze-Film Pressure Field along the cavity
    this._solvePressureField(dt);

    // 5. Solve Viscoelastic Cheese Tethers
    this._solveCheeseStrands();

    // 6. Solve Meatball Contact, Wedge Decomposition, Stick-Slip Friction & Dynamics
    this._solveMeatballs(dt);

    // 7. Solve Marinara Fluid Particles & Splatters
    this._solveSauceParticles(dt);
  }

  _updateJaw(dt) {
    if (this.biteMode === 'biting') {
      this.biteAnimTime += dt;
      // Smooth S-curve bite closing over 0.72s, hold for 0.45s, slight open/pull
      if (this.biteAnimTime < 0.72) {
        const t = this.biteAnimTime / 0.72;
        // Ease-in-out cubic with crisp acceleration into contact
        this.targetClosure = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      } else if (this.biteAnimTime < 1.25) {
        this.targetClosure = 1.0;
      } else if (this.biteAnimTime < 1.95) {
        const t = (this.biteAnimTime - 1.25) / 0.7;
        this.targetClosure = lerp(1.0, 0.32, smoothstep(0, 1, t));
      } else {
        this.targetClosure = 0.32;
        this.biteMode = 'holding';
      }
    }

    // Smoothly approach targetClosure
    const rate = this.biteMode === 'manual' ? 18.0 : 14.0;
    this.biteClosure += (this.targetClosure - this.biteClosure) * Math.min(1, dt * rate);

    // Map closure [0..1] + biteForce to jaw incisor tip positions
    // Max closure depends slightly on biteForce (weak nibble can't close fully through crusty roll)
    const forceFactor = clamp((this.params.biteForce - 15) / 115, 0.38, 1.05);
    const effectiveClosure = clamp(this.biteClosure * forceFactor, 0, 1.0);

    // Upper incisors descend from Y=10.6 down to Y=3.85; lower incisors ascend from Y=-2.0 up to Y=3.35
    // Note: outer top crust is ~2.1 cm above topInnerY; outer bottom crust is ~1.5 cm below botInnerY
    this.upperJawY = lerp(10.6, 3.95, effectiveClosure);
    this.lowerJawY = lerp(-2.0, 3.25, effectiveClosure);
  }

  _solveBreadBeams(dt) {
    const stiff = clamp(this.params.crustStiffness, 0.1, 1.0);
    // Bending stiffness EI controls how much the roll acts as a stiff wedge lever vs locally dimpling
    const kBend = lerp(140, 1150, stiff * stiff);
    const kStretch = lerp(220, 680, stiff);
    const kRestore = lerp(26, 62, stiff);
    const damping = lerp(10.0, 15.5, stiff);

    const biteX = this.params.biteX;
    const biteMaxForce = this.params.biteForce;
    let totalBiteTopN = 0;
    let totalBiteBotN = 0;
    let maxShearKpa = 0;

    // Accumulate forces on each bread node
    const topAcc = new Float32Array(NUM_NODES);
    const botAcc = new Float32Array(NUM_NODES);

    for (let i = 0; i < NUM_NODES; i++) {
      const tn = this.topNodes[i];
      const bn = this.botNodes[i];
      tn.prevY = tn.y;
      bn.prevY = bn.y;

      // Elastic crumb restoration toward resting arch
      topAcc[i] += -kRestore * (tn.y - tn.y0) - damping * tn.vy;
      botAcc[i] += -kRestore * (bn.y - bn.y0) - damping * bn.vy;

      // First-order shear coupling (neighbor height continuity)
      if (i > 0) {
        topAcc[i] += kStretch * (this.topNodes[i - 1].y - tn.y - (this.topNodes[i - 1].y0 - tn.y0)) * 0.25;
        botAcc[i] += kStretch * (this.botNodes[i - 1].y - bn.y - (this.botNodes[i - 1].y0 - bn.y0)) * 0.25;
      }
      if (i < NUM_NODES - 1) {
        topAcc[i] += kStretch * (this.topNodes[i + 1].y - tn.y - (this.topNodes[i + 1].y0 - tn.y0)) * 0.25;
        botAcc[i] += kStretch * (this.botNodes[i + 1].y - bn.y - (this.botNodes[i + 1].y0 - bn.y0)) * 0.25;
      }

      // Second-order Euler-Bernoulli beam bending stiffness (creates the wedge tilt!)
      if (i > 0 && i < NUM_NODES - 1) {
        const curvTop = this.topNodes[i - 1].y - 2 * tn.y + this.topNodes[i + 1].y;
        const curvTop0 = this.topNodes[i - 1].y0 - 2 * tn.y0 + this.topNodes[i + 1].y0;
        const dCurvTop = curvTop - curvTop0;
        topAcc[i] += kBend * dCurvTop * 0.45;
        topAcc[i - 1] -= kBend * dCurvTop * 0.225;
        topAcc[i + 1] -= kBend * dCurvTop * 0.225;

        const curvBot = this.botNodes[i - 1].y - 2 * bn.y + this.botNodes[i + 1].y;
        const curvBot0 = this.botNodes[i - 1].y0 - 2 * bn.y0 + this.botNodes[i + 1].y0;
        const dCurvBot = curvBot - curvBot0;
        botAcc[i] += kBend * dCurvBot * 0.45;
        botAcc[i - 1] -= kBend * dCurvBot * 0.225;
        botAcc[i + 1] -= kBend * dCurvBot * 0.225;
      }

      // --- Jaw Incisor Contact Force ---
      // Teeth span an arc around biteX (front incisors at biteX, canines/premolars slightly forward/back)
      const dxTooth = tn.x - biteX;
      const toothWidth = 2.35;
      if (Math.abs(dxTooth) < toothWidth) {
        const kernel = Math.exp(-Math.pow(dxTooth / 1.15, 2));
        // Outer top surface is tn.y + 1.85; inner top surface gets pushed down
        const topOuterY = tn.y + 1.85;
        const penTop = topOuterY - this.upperJawY;
        if (penTop > 0) {
          const fNodeN = Math.min(biteMaxForce * 0.62, penTop * lerp(38, 82, stiff) * kernel);
          totalBiteTopN += fNodeN;
          topAcc[i] -= fNodeN * 14.5;
          tn.indent = lerp(tn.indent, clamp(penTop * 0.48 * kernel, 0, 1.35), 0.3);
          maxShearKpa = Math.max(maxShearKpa, fNodeN * 4.2);
        } else {
          tn.indent *= 0.94;
        }

        const botOuterY = bn.y - 1.55;
        const penBot = this.lowerJawY - botOuterY;
        if (penBot > 0) {
          const fNodeN = Math.min(biteMaxForce * 0.52, penBot * lerp(34, 72, stiff) * kernel);
          totalBiteBotN += fNodeN;
          botAcc[i] += fNodeN * 12.5;
          bn.indent = lerp(bn.indent, clamp(penBot * 0.42 * kernel, 0, 1.15), 0.3);
        } else {
          bn.indent *= 0.94;
        }
      } else {
        tn.indent *= 0.95;
        bn.indent *= 0.95;
      }

      // --- Rear Hand Pinch Grip (Pro Technique!) ---
      // Pinches the rear section x in [6.8, 10.0], creating a counter-wedge closing the exit!
      if (this.params.rearGrip && tn.x > 6.4) {
        const gripWeight = smoothstep(6.4, 9.5, tn.x);
        const targetTopY = 4.35; // gently pinch rear closed
        const targetBotY = 2.55;
        const fGripTop = Math.max(0, tn.y - targetTopY) * 95.0 * gripWeight;
        const fGripBot = Math.max(0, targetBotY - bn.y) * 85.0 * gripWeight;
        topAcc[i] -= fGripTop * 4.2;
        botAcc[i] += fGripBot * 4.2;
      }

      // --- Table / Cutting Board Contact for Bottom Roll ---
      if (bn.y < 1.55) {
        const penBoard = 1.55 - bn.y;
        botAcc[i] += penBoard * 900.0 - Math.min(0, bn.vy) * 40.0;
      }

      // Prevent top roll from passing through bottom roll
      const gap = tn.y - bn.y;
      const minGap = 0.65;
      if (gap < minGap) {
        const push = (minGap - gap) * 1400.0;
        topAcc[i] += push;
        botAcc[i] -= push;
      }
    }

    // Apply meatball counter-reactions pushing back on the bread roll (Newton's 3rd Law!)
    for (const mb of this.meatballs) {
      if (!mb.inBun) continue;
      const effR = mb.radius * mb.squashY;
      const u = (mb.x + ROLL_HALF_LEN) / NODE_DX;
      const i0 = clamp(Math.floor(u), 0, NUM_NODES - 2);
      const frac = clamp(u - i0, 0, 1);

      const topY = lerp(this.topNodes[i0].y, this.topNodes[i0 + 1].y, frac);
      const botY = lerp(this.botNodes[i0].y, this.botNodes[i0 + 1].y, frac);

      const penTop = mb.y + effR - topY;
      if (penTop > 0) {
        const react = penTop * 320.0;
        topAcc[i0] += react * (1 - frac);
        topAcc[i0 + 1] += react * frac;
      }
      const penBot = botY - (mb.y - effR);
      if (penBot > 0) {
        const react = penBot * 320.0;
        botAcc[i0] -= react * (1 - frac);
        botAcc[i0 + 1] -= react * frac;
      }
    }

    // Semi-implicit Euler integration for bread nodes
    for (let i = 0; i < NUM_NODES; i++) {
      const tn = this.topNodes[i];
      const bn = this.botNodes[i];

      tn.vy += clamp(topAcc[i], -6000, 6000) * dt;
      tn.vy *= 0.96;
      tn.y += tn.vy * dt;
      tn.y = clamp(tn.y, 1.8, 8.2);

      bn.vy += clamp(botAcc[i], -6000, 6000) * dt;
      bn.vy *= 0.96;
      bn.y += bn.vy * dt;
      bn.y = clamp(bn.y, 1.25, 4.2);
    }

    // Compute slopes & strain for wedge analysis
    for (let i = 0; i < NUM_NODES; i++) {
      const iL = Math.max(0, i - 1);
      const iR = Math.min(NUM_NODES - 1, i + 1);
      const span = (iR - iL) * NODE_DX;
      this.topNodes[i].slope = (this.topNodes[iR].y - this.topNodes[iL].y) / span;
      this.botNodes[i].slope = (this.botNodes[iR].y - this.botNodes[iL].y) / span;
      const restGap = this.topNodes[i].y0 - this.botNodes[i].y0;
      const curGap = this.topNodes[i].y - this.botNodes[i].y;
      this.topNodes[i].strain = clamp((restGap - curGap) / restGap, 0, 1);
    }

    this.appliedBiteForceN = Math.min(biteMaxForce, (totalBiteTopN + totalBiteBotN) * 0.55);
    this.appliedShearForceN = maxShearKpa;
    this.crustFractured = this.appliedBiteForceN > lerp(42, 85, stiff) && this.biteClosure > 0.68;
  }

  _solvePressureField(dt) {
    const sauceFactor = clamp(this.params.sauceLubrication, 0, 1);
    let peakP = 0;

    // Hydrostatic squeeze-film pressure from cavity compression & compression velocity
    for (let i = 0; i < NUM_NODES; i++) {
      const tn = this.topNodes[i];
      const bn = this.botNodes[i];
      const gap0 = tn.y0 - bn.y0;
      const gap = Math.max(0.5, tn.y - bn.y);
      const compression = Math.max(0, (gap0 - gap) / gap0);
      const squeezeRate = Math.max(0, -(tn.vy - bn.vy) / gap);

      // Pressure vents near the open ends (x = ±10), unless rear grip seals the back
      const ventFront = smoothstep(0, 2.2, i);
      const ventRear = this.params.rearGrip ? 0.72 : smoothstep(0, 2.4, NUM_NODES - 1 - i);
      const containment = ventFront * Math.max(0.25, ventRear);

      const targetP = (compression * 14.5 + squeezeRate * 3.8) * (0.2 + 1.15 * sauceFactor) * containment;
      // Smooth diffusion/relaxation
      this.pressureField[i] = lerp(this.pressureField[i], targetP, Math.min(1, dt * 18));
      if (this.pressureField[i] > peakP) peakP = this.pressureField[i];
    }

    // One pass of spatial smoothing along X
    for (let i = 1; i < NUM_NODES - 1; i++) {
      this.pressureField[i] =
        0.2 * this.pressureField[i - 1] + 0.6 * this.pressureField[i] + 0.2 * this.pressureField[i + 1];
    }
    this.telemetry.peakPressureKpa = peakP;
  }

  _solveCheeseStrands() {
    const cheeseAmt = clamp(this.params.cheeseAdhesion, 0, 1);
    let snappedCount = 0;

    for (const s of this.cheeseStrands) {
      if (s.snapped) {
        s.tensionN = 0;
        snappedCount++;
        continue;
      }

      const mbA = this.meatballs[s.mbIndex];

      if (s.type === 'top' || s.type === 'bot') {
        const nodes = s.type === 'top' ? this.topNodes : this.botNodes;
        const sample = this.sampleBun(nodes, s.bunX);
        s.ax = s.bunX;
        s.ay = sample.y + (s.type === 'top' ? -0.08 : 0.08);
        s.az = s.bunZ;

        s.bx = mbA.x + s.localOffset.x;
        s.by = mbA.y + s.localOffset.y * mbA.squashY;
        s.bz = mbA.z + s.localOffset.z * mbA.bulgeXZ;

        const dx = s.ax - s.bx;
        const dy = s.ay - s.by;
        const dz = s.az - s.bz;
        const dist = Math.hypot(dx, dy, dz) + 1e-6;
        s.stretchRatio = dist / s.restLen;

        if (cheeseAmt <= 0.02) {
          s.tensionN = 0;
          continue;
        }

        const effectiveMaxLen = s.restLen + s.maxStretch * (0.35 + 1.05 * cheeseAmt);
        if (dist > effectiveMaxLen) {
          s.snapped = true;
          s.tensionN = 0;
          snappedCount++;
          continue;
        }

        const ext = Math.max(0, dist - s.restLen);
        // Viscoelastic Kelvin-Voigt tether force (Newtons) — quadratic scaling with cheese quantity
        const kN = 1.65 * cheeseAmt * cheeseAmt * s.stiffness;
        // Nonlinear strain-hardening mozzarella pull before yield
        const fMag = kN * ext * (1 + 0.18 * ext);
        s.tensionN = fMag;

        const nx = dx / dist;
        const ny = dy / dist;
        const nz = dz / dist;
        mbA.forces.cheese.x += nx * fMag;
        mbA.forces.cheese.y += ny * fMag;
        mbA.forces.cheese.z += nz * fMag;
      } else if (s.type === 'bridge') {
        const mbB = this.meatballs[s.mbIndexB];
        s.ax = mbA.x + s.localOffset.x;
        s.ay = mbA.y + s.localOffset.y * mbA.squashY;
        s.az = mbA.z + s.localOffset.z;
        s.bx = mbB.x + s.localOffsetB.x;
        s.by = mbB.y + s.localOffsetB.y * mbB.squashY;
        s.bz = mbB.z + s.localOffsetB.z;

        const dx = s.bx - s.ax;
        const dy = s.by - s.ay;
        const dz = s.bz - s.az;
        const dist = Math.hypot(dx, dy, dz) + 1e-6;
        s.stretchRatio = dist / s.restLen;

        if (cheeseAmt <= 0.02) {
          s.tensionN = 0;
          continue;
        }

        const effectiveMaxLen = s.restLen + s.maxStretch * (0.4 + 1.05 * cheeseAmt);
        if (dist > effectiveMaxLen) {
          s.snapped = true;
          s.tensionN = 0;
          snappedCount++;
          continue;
        }

        const ext = Math.max(0, dist - s.restLen);
        const fMag = 2.1 * cheeseAmt * cheeseAmt * s.stiffness * ext;
        s.tensionN = fMag;
        const nx = dx / dist;
        const ny = dy / dist;
        const nz = dz / dist;

        mbA.forces.cheese.x += nx * fMag;
        mbA.forces.cheese.y += ny * fMag;
        mbA.forces.cheese.z += nz * fMag;
        mbB.forces.cheese.x -= nx * fMag;
        mbB.forces.cheese.y -= ny * fMag;
        mbB.forces.cheese.z -= nz * fMag;
      }
    }

    this.telemetry.snappedStrands = snappedCount;
  }

  _solveMeatballs(dt) {
    const muS = this.telemetry.muStatic;
    const muK = this.telemetry.muKinetic;
    const sauceAmt = clamp(this.params.sauceLubrication, 0, 1);

    // 1. Inter-meatball Hertzian contact (domino squeeze transmission!)
    for (let i = 0; i < this.meatballs.length; i++) {
      for (let j = i + 1; j < this.meatballs.length; j++) {
        const a = this.meatballs[i];
        const b = this.meatballs[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dz = b.z - a.z;
        const dist = Math.hypot(dx, dy, dz) + 1e-6;
        const minDist = (a.radius * a.bulgeXZ + b.radius * b.bulgeXZ) * 0.96;
        if (dist < minDist) {
          const pen = minDist - dist;
          const nx = dx / dist;
          const ny = dy / dist;
          const nz = dz / dist;
          // Relative closing speed
          const rvx = b.vx - a.vx;
          const rvy = b.vy - a.vy;
          const rvz = b.vz - a.vz;
          const relVn = rvx * nx + rvy * ny + rvz * nz;

          // Hertzian nonlinear contact stiffness + viscous damping (in Newtons)
          const fContact = Math.max(0, 68.0 * Math.pow(pen, 1.25) - 0.85 * relVn);
          a.forces.contact.x -= nx * fContact;
          a.forces.contact.y -= ny * fContact;
          a.forces.contact.z -= nz * fContact;
          b.forces.contact.x += nx * fContact;
          b.forces.contact.y += ny * fContact;
          b.forces.contact.z += nz * fContact;
        }
      }
    }

    // 2. Per-meatball bun normal, wedge decomposition, friction, pressure, tooth & gravity
    for (const mb of this.meatballs) {
      const f = mb.forces;
      mb.inBun = mb.x > -ROLL_HALF_LEN - 0.6 && mb.x < ROLL_HALF_LEN + 0.5 && mb.y > 0.8;
      if (mb.x > ROLL_HALF_LEN + 1.2) {
        mb.ejected = true;
      }

      let totalVerticalCompress = 0;

      if (mb.inBun) {
        const topS = this.sampleBun(this.topNodes, mb.x);
        const botS = this.sampleBun(this.botNodes, mb.x);

        // Effective vertical radius accounts for viscoelastic squash
        const rVert = mb.radius * mb.squashY;
        const penTop = mb.y + rVert - topS.y;
        const penBot = botS.y - (mb.y - rVert);

        // Unit inward normal of top bun: perpendicular to (1, slopeTop) pointing downward
        const invLenTop = 1 / Math.hypot(topS.slope, 1);
        const nTopX = topS.slope * invLenTop; // > 0 when front is bitten down!
        const nTopY = -1 * invLenTop;

        // Unit inward normal of bottom bun: perpendicular to (1, slopeBot) pointing upward
        const invLenBot = 1 / Math.hypot(botS.slope, 1);
        const nBotX = -botS.slope * invLenBot; // > 0 when front is pushed up!
        const nBotY = 1 * invLenBot;

        let nTopMag = 0;
        let nBotMag = 0;

        if (penTop > 0) {
          const vRelTop = mb.vy - topS.vy;
          nTopMag = Math.max(0, 56.0 * penTop + 26.0 * penTop * penTop + Math.max(0, vRelTop) * 0.5);
          f.normalTop.x = nTopX * nTopMag;
          f.normalTop.y = nTopY * nTopMag;
          totalVerticalCompress += penTop;
        }

        if (penBot > 0) {
          const vRelBot = botS.vy - mb.vy;
          nBotMag = Math.max(0, 58.0 * penBot + 26.0 * penBot * penBot + Math.max(0, vRelBot) * 0.5);
          f.normalBot.x = nBotX * nBotMag;
          f.normalBot.y = nBotY * nBotMag;
          totalVerticalCompress += penBot;
        }

        // Also add modest baseline contact normal from sandwich weight when resting
        if (penBot <= 0 && mb.y - rVert < botS.y + 0.15) {
          nBotMag = Math.max(nBotMag, mb.mass * 9.81);
        }

        mb.normalMag = nTopMag + nBotMag;

        // Measure effective wedge angle at this meatball
        const thetaTop = Math.atan(topS.slope);
        const thetaBot = Math.atan(-botS.slope);
        mb.wedgeAngleRad = 0.5 * (thetaTop + thetaBot);

        // Separate Rear Grip counter-wedge force vs Forward Bite squeeze-out force
        const rawAxialNormalX = f.normalTop.x + f.normalBot.x;
        if (this.params.rearGrip && mb.x > 4.6 && rawAxialNormalX < 0) {
          f.grip.x = rawAxialNormalX;
          f.squeeze.x = 0;
        } else {
          f.squeeze.x = Math.max(0, rawAxialNormalX);
        }

        // Extra direct rear-pinch wall containment at rear exit when rearGrip is active
        if (this.params.rearGrip && mb.x > 6.6) {
          const penRear = mb.x - 6.6;
          const gripWallN = penRear * 48.0 + Math.max(0, mb.vx) * 1.4;
          f.grip.x -= gripWallN;
        }

        // --- Direct Tooth Bite Contact (when bite lands right on top of a meatball) ---
        const dxTooth = mb.x - this.params.biteX;
        if (Math.abs(dxTooth) < 2.2) {
          const kTooth = Math.exp(-Math.pow(dxTooth / 1.1, 2));
          const upperTipInner = this.upperJawY - 0.65;
          const lowerTipInner = this.lowerJawY + 0.55;
          if (mb.y + rVert > upperTipInner) {
            const pT = mb.y + rVert - upperTipInner;
            const fT = Math.min(this.params.biteForce * 0.65, pT * 52.0 * kTooth);
            f.tooth.y -= fT;
            // Slightly angled incisor face pushes meatball backward if tooth hits front half of meatball
            const horizPush = dxTooth > -0.25 ? fT * 0.35 : -fT * 0.15;
            f.tooth.x += horizPush;
            totalVerticalCompress += pT * 0.85;
          }
          if (mb.y - rVert < lowerTipInner) {
            const pB = lowerTipInner - (mb.y - rVert);
            const fB = Math.min(this.params.biteForce * 0.55, pB * 46.0 * kTooth);
            f.tooth.y += fB;
            totalVerticalCompress += pB * 0.7;
          }
        }

        // --- Hydrostatic Marinara Pressure Gradient Force (-A * dP/dx) ---
        const idx = clamp(Math.floor((mb.x + ROLL_HALF_LEN) / NODE_DX), 1, NUM_NODES - 2);
        const dPdx = (this.pressureField[idx + 1] - this.pressureField[idx - 1]) / (2 * NODE_DX);
        // Cross-sectional area ~ 0.0012 m^2 -> pressure in kPa * area factor => Newtons
        const fPressX = -dPdx * 3.8 * (0.25 + 0.95 * sauceAmt);
        f.pressure.x = clamp(fPressX, -18, 28);

        // --- Sidewall Bread Cradle Containment along Z ---
        // Back crease (z < 0) is hinged closed; front opening (z > 0) lets meatball bulge slightly
        if (mb.z < -0.95) {
          f.contact.z += (-0.95 - mb.z) * 45.0;
        } else if (mb.z > 1.35) {
          f.contact.z -= (mb.z - 1.35) * 28.0;
        }

        // --- Coulomb Static / Kinetic Friction along the bun interface ---
        // Sum all axial driving forces BEFORE friction
        const driveX =
          rawAxialNormalX + f.grip.x - (this.params.rearGrip && mb.x > 4.6 && rawAxialNormalX < 0 ? rawAxialNormalX : 0) +
          f.contact.x +
          f.cheese.x +
          f.pressure.x +
          f.tooth.x;

        // Effective normal force for friction (both top & bottom contact surfaces)
        const normalForFriction = Math.max(mb.normalMag, mb.mass * 9.81);
        const fStaticMax = muS * normalForFriction;
        const fKineticMag = muK * normalForFriction;

        const stickVelThresh = 1.6; // cm/s
        if (Math.abs(mb.vx) < stickVelThresh && Math.abs(driveX) <= fStaticMax) {
          // STATIC STICK! Friction matches driving force
          f.friction.x = -driveX;
          mb.slipping = false;
          mb.vx *= 0.82;
        } else {
          // KINETIC SLIP! Friction opposes motion (or impending motion)
          mb.slipping = true;
          const dir = Math.abs(mb.vx) > 0.3 ? Math.sign(mb.vx) : Math.sign(driveX);
          f.friction.x = -dir * fKineticMag;
        }

        // Lateral Z friction damping
        f.friction.z = -mb.vz * (0.25 + muK * 1.2);
      } else {
        // --- Free-flight / Ejected Meatball outside the bun! ---
        mb.slipping = false;
        // Cutting board collision (board surface at Y = 0)
        const rVert = mb.radius * mb.squashY;
        if (mb.y - rVert < BOARD_Y) {
          const pen = BOARD_Y - (mb.y - rVert);
          f.normalBot.y = pen * 95.0 - Math.min(0, mb.vy) * 1.8;
          // Rolling friction on the wooden board
          f.friction.x = -mb.vx * 0.14;
          f.friction.z = -mb.vz * 0.14;
          totalVerticalCompress += pen * 0.5;
          if (!mb.hitBoard && mb.vy < -18) {
            mb.hitBoard = true;
            this._spawnImpactSplatter(mb.x, mb.z, 1.15);
          }
        }
      }

      // Gravity (Newtons: m * g = 0.055 * 9.81 ≈ 0.54 N)
      const gravN = -mb.mass * 9.81;

      // Total Force (Newtons)
      // Note: careful not to double-count rawAxialNormalX when stored in f.grip vs f.normalTop/Bot
      const netNormalX = f.normalTop.x + f.normalBot.x;
      const extraGripWallX =
        this.params.rearGrip && mb.inBun && mb.x > 6.6
          ? f.grip.x - (netNormalX < 0 && mb.x > 4.6 ? netNormalX : 0)
          : 0;

      f.total.x = netNormalX + extraGripWallX + f.friction.x + f.cheese.x + f.pressure.x + f.contact.x + f.tooth.x;
      f.total.y = f.normalTop.y + f.normalBot.y + f.cheese.y + f.contact.y + f.tooth.y + gravN;
      f.total.z = f.friction.z + f.cheese.z + f.contact.z + f.tooth.z;

      // Convert Force (N) to Acceleration (cm/s^2): a_cm = (F / m_kg) * 100
      // Use slight physical inertia scaling for crisp visual readability of fast ejections
      const invMassCm = (100.0 / mb.mass) * 0.24;
      const ax = clamp(f.total.x * invMassCm, -4500, 4500);
      const ay = clamp(f.total.y * invMassCm, -4500, 4500);
      const az = clamp(f.total.z * invMassCm, -2500, 2500);

      mb.vx += ax * dt;
      mb.vy += ay * dt;
      mb.vz += az * dt;

      // Subtle viscous sauce drag inside bun, light air drag outside
      const drag = mb.inBun ? Math.pow(0.92, dt * 60) : Math.pow(0.992, dt * 60);
      mb.vx *= drag;
      mb.vy *= mb.inBun ? Math.pow(0.84, dt * 60) : 0.998;
      mb.vz *= drag;

      mb.x += mb.vx * dt;
      mb.y += mb.vy * dt;
      mb.z += mb.vz * dt;

      // Keep meatballs from flying out past the front teeth wall when biting
      if (mb.x < -ROLL_HALF_LEN + 1.2 && this.biteClosure > 0.25 && mb.x > this.params.biteX - 2.0) {
        mb.x = Math.max(mb.x, -ROLL_HALF_LEN + 1.2);
        if (mb.vx < 0) mb.vx *= -0.25;
      }

      // Soft board bounds so ejected meatballs roll realistically across the cutting board
      if (mb.y < mb.radius * mb.squashY * 0.85) {
        mb.y = mb.radius * mb.squashY * 0.85;
        if (mb.vy < 0) mb.vy *= -0.28;
      }
      mb.x = clamp(mb.x, -16, 28);
      mb.z = clamp(mb.z, -10, 10);

      // Rolling angular velocity coupled to linear velocity
      const targetWz = -mb.vx / mb.radius;
      const targetWx = mb.vz / mb.radius;
      mb.wz = lerp(mb.wz, targetWz, dt * (mb.inBun ? 5.0 : 12.0));
      mb.wx = lerp(mb.wx, targetWx, dt * 8.0);
      mb.rz += mb.wz * dt;
      mb.rx += mb.wx * dt;

      // Viscoelastic Meatball Squash & Volume-Preserving Poisson Bulge!
      const targetSquash = clamp(1.0 - totalVerticalCompress * 0.21, 0.62, 1.0);
      const squashSpring = (targetSquash - mb.squashY) * 140.0 - mb.squashVel * 16.0;
      mb.squashVel += squashSpring * dt;
      mb.squashY = clamp(mb.squashY + mb.squashVel * dt, 0.60, 1.06);
      // Volume preservation: V ~ squashY * bulgeXZ^2 = 1 -> bulgeXZ = 1 / sqrt(squashY)
      mb.bulgeXZ = 1.0 / Math.sqrt(mb.squashY);
    }
  }

  _solveSauceParticles(dt) {
    const sauceAmt = clamp(this.params.sauceLubrication, 0, 1);
    if (sauceAmt <= 0.01) return;

    for (const p of this.sauceParticles) {
      if (p.splattered) continue;

      if (p.inBun) {
        if (p.x > ROLL_HALF_LEN + 0.2 || p.x < -ROLL_HALF_LEN - 0.3 || Math.abs(p.z) > 3.55) {
          p.inBun = false;
        } else {
          const topS = this.sampleBun(this.topNodes, p.x);
          const botS = this.sampleBun(this.botNodes, p.x);
          const idx = clamp(Math.floor((p.x + ROLL_HALF_LEN) / NODE_DX), 1, NUM_NODES - 2);
          const P = this.pressureField[idx];
          const dPdx = (this.pressureField[idx + 1] - this.pressureField[idx - 1]) / (2 * NODE_DX);

          // Squeeze-film pressure shoots sauce along -dP/dx and laterally out the front opening (+Z)
          const ax = -dPdx * 62.0 * (0.4 + sauceAmt);
          const az = (p.z >= 0 ? 1 : -0.35) * P * 14.5 * (0.4 + sauceAmt);
          const mb = this.meatballs[p.attachedMb];

          // Drag along with nearby meatball when pressure is low
          const followX = mb && mb.inBun ? (mb.vx - p.vx) * 2.2 : 0;

          p.vx += (ax + followX) * dt;
          p.vz += az * dt;
          p.vy += -120.0 * dt;

          // Keep vertically inside bun gap
          if (p.y > topS.y - 0.15) {
            p.y = topS.y - 0.15;
            p.vy = Math.min(0, topS.vy);
            // Vertical compression splashes laterally!
            p.vx += Math.max(0, -topS.vy) * 0.45 * (p.x > this.params.biteX ? 1 : -0.4);
            p.vz += Math.max(0, -topS.vy) * 0.35 * Math.sign(p.z + 0.15);
          }
          if (p.y < botS.y + 0.15) {
            p.y = botS.y + 0.15;
            p.vy = Math.max(0, botS.vy);
          }
          // Back crease wall
          if (p.z < -3.1) {
            p.z = -3.1;
            p.vz = Math.abs(p.vz) * 0.3;
          }

          p.vx *= Math.pow(0.88, dt * 60);
          p.vz *= Math.pow(0.88, dt * 60);

          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.z += p.vz * dt;
        }
      } else {
        // Free projectile droplet outside the sandwich!
        p.vy -= GRAVITY_CM * 0.55 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;

        if (p.y <= BOARD_Y + 0.06) {
          p.y = BOARD_Y + 0.05;
          p.vx = p.vy = p.vz = 0;
          p.splattered = true;
          if (!p.isBasil && this.splatters.length < 90) {
            this.splatters.push({
              x: p.x,
              z: p.z,
              radius: 0.32 + Math.min(0.65, p.radius * 2.4),
            });
          }
        }
      }
    }
  }

  _spawnImpactSplatter(x, z, scale) {
    if (this.params.sauceLubrication < 0.08) return;
    for (let k = 0; k < 5 && this.splatters.length < 95; k++) {
      const ang = (k / 5) * Math.PI * 2 + x;
      const dist = k === 0 ? 0 : 0.7 + (k % 3) * 0.45;
      this.splatters.push({
        x: x + Math.cos(ang) * dist,
        z: z + Math.sin(ang) * dist,
        radius: (k === 0 ? 1.15 : 0.42) * scale * (0.45 + 0.65 * this.params.sauceLubrication),
      });
    }
  }

  _computeTelemetryAndVectors() {
    let sumNormal = 0;
    let sumSqueeze = 0;
    let sumFriction = 0;
    let sumCheese = 0;
    let sumPressure = 0;
    let sumGrip = 0;
    let maxWedgeRad = 0;
    let anySlipping = false;
    let ejectedCount = 0;
    let maxExitSpeed = 0;

    const vectors = [];

    // 1. Jaw Bite Force Vectors (Upper & Lower Incisors)
    if (this.appliedBiteForceN > 1.0) {
      const bx = this.params.biteX;
      const topS = this.sampleBun(this.topNodes, bx);
      const botS = this.sampleBun(this.botNodes, bx);
      vectors.push({
        id: 'bite-top',
        type: 'bite',
        label: `F_bite ${this.appliedBiteForceN.toFixed(0)} N`,
        origin: { x: bx, y: topS.y + 1.9, z: 0.4 },
        dir: { x: 0, y: -1, z: 0 },
        magnitudeN: this.appliedBiteForceN,
        priority: true,
      });
      vectors.push({
        id: 'bite-bot',
        type: 'bite',
        label: '',
        origin: { x: bx, y: botS.y - 1.55, z: 0.4 },
        dir: { x: 0, y: 1, z: 0 },
        magnitudeN: this.appliedBiteForceN * 0.85,
        priority: false,
      });
    }

    // 2. Per-Meatball Force Vectors
    for (const mb of this.meatballs) {
      const f = mb.forces;
      if (mb.ejected) ejectedCount++;
      if (mb.slipping) anySlipping = true;
      if (mb.vx > maxExitSpeed) maxExitSpeed = mb.vx;

      const nTopMag = Math.hypot(f.normalTop.x, f.normalTop.y);
      const nBotMag = Math.hypot(f.normalBot.x, f.normalBot.y);
      const sqMag = Math.abs(f.squeeze.x);
      const frMag = Math.abs(f.friction.x);
      const chMag = Math.hypot(f.cheese.x, f.cheese.y, f.cheese.z);
      const prMag = Math.abs(f.pressure.x);
      const grMag = Math.abs(f.grip.x);

      sumNormal += nTopMag + nBotMag;
      sumSqueeze += sqMag;
      sumFriction += frMag;
      sumCheese += chMag;
      sumPressure += prMag;
      sumGrip += grMag;

      if (mb.inBun && mb.wedgeAngleRad > maxWedgeRad) {
        maxWedgeRad = mb.wedgeAngleRad;
      }

      if (!mb.inBun) continue;

      const zOff = 0.25; // slightly forward for crisp visibility in 3/4 & side view

      // Normal force from top bun (shows tilt angle!)
      if (nTopMag > 1.2) {
        vectors.push({
          id: `norm-top-${mb.id}`,
          type: 'normal',
          label: mb.id <= 1 ? `F_N ${nTopMag.toFixed(1)} N` : '',
          origin: { x: mb.x, y: mb.y + mb.radius * mb.squashY * 0.88, z: mb.z + zOff },
          dir: { x: f.normalTop.x / nTopMag, y: f.normalTop.y / nTopMag, z: 0 },
          magnitudeN: nTopMag,
          priority: mb.id === 0,
        });
      }

      // Normal force from bottom bun
      if (nBotMag > 1.8) {
        vectors.push({
          id: `norm-bot-${mb.id}`,
          type: 'normal',
          label: '',
          origin: { x: mb.x, y: mb.y - mb.radius * mb.squashY * 0.88, z: mb.z + zOff },
          dir: { x: f.normalBot.x / nBotMag, y: f.normalBot.y / nBotMag, z: 0 },
          magnitudeN: nBotMag,
          priority: false,
        });
      }

      // Horizontal Wedge / Squeeze-Out Force (F_N * sin(theta))
      if (sqMag > 0.7) {
        vectors.push({
          id: `squeeze-${mb.id}`,
          type: 'squeeze',
          label: mb.id === 0 || mb.id === 3 || sqMag > 5 ? `F_squeeze ${sqMag.toFixed(1)} N` : '',
          origin: { x: mb.x + 0.3, y: mb.y, z: mb.z + 0.55 },
          dir: { x: 1, y: 0, z: 0 },
          magnitudeN: sqMag,
          priority: mb.id === 0 || mb.id === 1,
        });
      }

      // Friction Force (opposing slip)
      if (frMag > 0.5) {
        vectors.push({
          id: `friction-${mb.id}`,
          type: 'friction',
          label: mb.id === 1 || mb.id === 2 ? `F_f ${frMag.toFixed(1)} N` : '',
          origin: { x: mb.x, y: mb.y - mb.radius * mb.squashY * 0.72, z: mb.z + 0.6 },
          dir: { x: Math.sign(f.friction.x), y: 0, z: 0 },
          magnitudeN: frMag,
          priority: mb.id === 1,
        });
      }

      // Cheese Adhesion Pull
      if (chMag > 0.7) {
        vectors.push({
          id: `cheese-${mb.id}`,
          type: 'cheese',
          label: mb.id === 2 ? `F_cheese ${chMag.toFixed(1)} N` : '',
          origin: { x: mb.x, y: mb.y + 0.55, z: mb.z + 0.45 },
          dir: { x: f.cheese.x / chMag, y: f.cheese.y / chMag, z: f.cheese.z / chMag },
          magnitudeN: chMag,
          priority: mb.id === 2,
        });
      }

      // Hydrostatic Sauce Pressure Force
      if (prMag > 0.6) {
        vectors.push({
          id: `pressure-${mb.id}`,
          type: 'pressure',
          label: mb.id === 1 ? `F_sauce ${prMag.toFixed(1)} N` : '',
          origin: { x: mb.x, y: mb.y - 0.55, z: mb.z + 0.5 },
          dir: { x: Math.sign(f.pressure.x), y: 0, z: 0 },
          magnitudeN: prMag,
          priority: mb.id === 1,
        });
      }

      // Rear Pinch Grip Containment Force
      if (grMag > 0.8) {
        vectors.push({
          id: `grip-${mb.id}`,
          type: 'grip',
          label: `F_grip ${grMag.toFixed(1)} N`,
          origin: { x: mb.x + 0.6, y: mb.y, z: mb.z + 0.6 },
          dir: { x: -1, y: 0, z: 0 },
          magnitudeN: grMag,
          priority: true,
        });
      }
    }

    // Also visualize rear pinch finger clamp arrows on top & bottom rear bun if grip is ON
    if (this.params.rearGrip) {
      const topRear = this.sampleBun(this.topNodes, 8.6);
      const botRear = this.sampleBun(this.botNodes, 8.6);
      const pinchMag = Math.max(14, sumGrip + 16);
      vectors.push({
        id: 'grip-top-clamp',
        type: 'grip',
        label: sumGrip > 1 ? '' : 'Rear Pinch Grip',
        origin: { x: 8.6, y: topRear.y + 1.9, z: 0.4 },
        dir: { x: -0.25, y: -0.97, z: 0 },
        magnitudeN: pinchMag,
        priority: sumGrip <= 1,
      });
      vectors.push({
        id: 'grip-bot-clamp',
        type: 'grip',
        label: '',
        origin: { x: 8.6, y: botRear.y - 1.5, z: 0.4 },
        dir: { x: -0.25, y: 0.97, z: 0 },
        magnitudeN: pinchMag * 0.9,
        priority: false,
      });
    }

    this.forceVectors = vectors;

    // Critical Blowout Criterion:
    // Squeeze + Pressure driving forces vs Max Static Friction + Cheese + Grip
    const fDriving = sumSqueeze + sumPressure;
    const fResistingMax = Math.max(1.0, this.telemetry.muStatic * Math.max(sumNormal, 2.2) + sumCheese + sumGrip);
    const critRatio = fDriving > 0.4 ? fDriving / fResistingMax : 0;

    let status = 'READY';
    if (ejectedCount > 0) {
      status = 'EJECTED';
    } else if (anySlipping || critRatio >= 1.05) {
      status = 'SLIPPING';
    } else if (critRatio >= 0.72) {
      status = 'CRITICAL';
    } else if (this.appliedBiteForceN > 2.0) {
      status = 'STABLE';
    }

    // Also include the actual bite-zone bread slope right behind the incisors
    for (let xProbe = this.params.biteX + 1.0; xProbe <= this.params.biteX + 5.5; xProbe += 1.1) {
      if (xProbe > -ROLL_HALF_LEN + 0.5 && xProbe < ROLL_HALF_LEN - 0.5) {
        const sTop = this.sampleBun(this.topNodes, xProbe);
        const sBot = this.sampleBun(this.botNodes, xProbe);
        const biteTheta = 0.5 * (Math.atan(Math.max(0, sTop.slope)) + Math.atan(Math.max(0, -sBot.slope)));
        if (biteTheta > maxWedgeRad) maxWedgeRad = biteTheta;
      }
    }

    this.telemetry.time = this.time;
    this.telemetry.biteForceN = this.appliedBiteForceN;
    this.telemetry.normalForceN = sumNormal;
    this.telemetry.squeezeForceN = sumSqueeze;
    this.telemetry.frictionForceN = sumFriction;
    this.telemetry.cheeseForceN = sumCheese;
    this.telemetry.pressureForceN = sumPressure;
    this.telemetry.gripForceN = sumGrip;
    this.telemetry.shearStressKpa = this.appliedShearForceN;
    this.telemetry.wedgeAngleDeg = (maxWedgeRad * 180) / Math.PI;
    this.telemetry.criticalRatio = critRatio;
    this.telemetry.status = status;
    this.telemetry.ejectedCount = ejectedCount;
    this.telemetry.maxExitSpeedCmS = Math.max(this.telemetry.maxExitSpeedCmS, maxExitSpeed);
  }
}
