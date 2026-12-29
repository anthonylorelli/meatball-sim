import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  createBreadCrustTextures,
  createBreadCrumbTextures,
  createMeatballTextures,
  createWoodBoardTexture,
} from './Textures.js';

export const FORCE_STYLES = {
  bite: { name: 'Bite Force', symbol: 'F_bite', color: 0xef4444, hex: '#ef4444' },
  normal: { name: 'Normal Reaction', symbol: 'F_N', color: 0x38bdf8, hex: '#38bdf8' },
  squeeze: { name: 'Wedge Squeeze-Out', symbol: 'F_squeeze', color: 0xf59e0b, hex: '#f59e0b' },
  friction: { name: 'Interface Friction', symbol: 'F_f', color: 0x10b981, hex: '#10b981' },
  cheese: { name: 'Cheese Adhesion', symbol: 'F_cheese', color: 0xfacc15, hex: '#facc15' },
  pressure: { name: 'Sauce Pressure', symbol: 'F_sauce', color: 0xec4899, hex: '#ec4899' },
  grip: { name: 'Rear Pinch Grip', symbol: 'F_grip', color: 0x14b8a6, hex: '#14b8a6' },
};

const CAMERA_PRESETS = {
  perspective: {
    pos: new THREE.Vector3(-2.5, 13.8, 34.5),
    target: new THREE.Vector3(2.4, 2.3, 0.0),
    fov: 37,
  },
  cutaway: {
    pos: new THREE.Vector3(2.0, 3.0, 41.5),
    target: new THREE.Vector3(2.0, 2.5, 0.0),
    fov: 30,
  },
  rear: {
    pos: new THREE.Vector3(29.0, 10.2, 16.5),
    target: new THREE.Vector3(5.0, 2.6, 0.0),
    fov: 37,
  },
  top: {
    pos: new THREE.Vector3(2.0, 34.0, 7.5),
    target: new THREE.Vector3(2.0, 2.5, 0.0),
    fov: 37,
  },
};

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export class SandwichRenderer {
  constructor(canvas, labelContainer, physics) {
    this.canvas = canvas;
    this.labelContainer = labelContainer;
    this.physics = physics;

    // Display options
    this.viewMode = 'perspective'; // 'perspective' | 'cutaway' | 'rear' | 'top'
    this.cutawaySlice = false;
    this.xrayMode = false;
    this.showLabels = true;
    this.showJaws = true;
    this.visibleForces = {
      bite: true,
      normal: true,
      squeeze: true,
      friction: true,
      cheese: true,
      pressure: true,
      grip: true,
    };

    // Camera transition state
    this.camLerp = 1;
    this.camStartPos = new THREE.Vector3();
    this.camEndPos = new THREE.Vector3();
    this.targetStart = new THREE.Vector3();
    this.targetEnd = new THREE.Vector3();
    this.fovStart = 38;
    this.fovEnd = 38;

    this._initScene();
    this._initEnvironment();
    this._initBreadMeshes();
    this._initMeatballs();
    this._initCheeseMeshes();
    this._initSauceSystem();
    this._initPressureRibbon();
    this._initJaws();
    this._initRearGripVisuals();
    this._initForceVectorPool();
    this._initWedgeArc();

    this.resize();
  }

  _initScene() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#14110f');
    this.scene.fog = new THREE.Fog('#14110f', 48, 105);

    this.camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.2, 200);
    this.camera.position.copy(CAMERA_PRESETS.perspective.pos);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.065;
    this.controls.target.copy(CAMERA_PRESETS.perspective.target);
    this.controls.minDistance = 10;
    this.controls.maxDistance = 52;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.update();

    // Stop preset tween if user manually drags camera
    this.controls.addEventListener('start', () => {
      this.camLerp = 1;
    });
  }

  _initEnvironment() {
    // Warm studio lighting rig
    const hemi = new THREE.HemisphereLight(0xfff1dc, 0x3a2c22, 0.72);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff4e2, 2.35);
    keyLight.position.set(-10, 26, 18);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 4;
    keyLight.shadow.camera.far = 65;
    keyLight.shadow.camera.left = -22;
    keyLight.shadow.camera.right = 32;
    keyLight.shadow.camera.top = 18;
    keyLight.shadow.camera.bottom = -14;
    keyLight.shadow.bias = -0.0005;
    this.scene.add(keyLight);

    // Subtle cool-slate rim light to define crust & meatball silhouettes
    const rimLight = new THREE.DirectionalLight(0x9ec5e8, 0.85);
    rimLight.position.set(16, 14, -18);
    this.scene.add(rimLight);

    // Warm fill from the front-right to illuminate inside the side-split sub
    const fillLight = new THREE.PointLight(0xffdfb8, 24, 55, 1.5);
    fillLight.position.set(4, 5.5, 14);
    this.scene.add(fillLight);

    // Butcher-block wooden cutting board
    const woodMap = createWoodBoardTexture();
    const boardGeo = new THREE.BoxGeometry(52, 1.4, 22);
    const boardMat = new THREE.MeshStandardMaterial({
      map: woodMap,
      roughness: 0.62,
      metalness: 0.04,
    });
    this.boardMesh = new THREE.Mesh(boardGeo, boardMat);
    this.boardMesh.position.set(4.5, -0.7, 0);
    this.boardMesh.receiveShadow = true;
    this.scene.add(this.boardMesh);

    // Subtle brushed brass measurement ruler strip engraved along front of cutting board
    const rulerGeo = new THREE.PlaneGeometry(42, 0.45);
    const rulerCanvas = document.createElement('canvas');
    rulerCanvas.width = 1024;
    rulerCanvas.height = 64;
    const rctx = rulerCanvas.getContext('2d');
    rctx.fillStyle = 'rgba(26, 20, 16, 0.72)';
    rctx.fillRect(0, 0, 1024, 64);
    rctx.strokeStyle = 'rgba(232, 198, 148, 0.52)';
    rctx.fillStyle = 'rgba(232, 198, 148, 0.78)';
    rctx.font = '600 18px monospace';
    for (let cm = -14; cm <= 26; cm++) {
      const x = ((cm + 14) / 40) * 1024;
      const major = cm % 5 === 0;
      rctx.beginPath();
      rctx.moveTo(x, 0);
      rctx.lineTo(x, major ? 28 : 14);
      rctx.lineWidth = major ? 2 : 1;
      rctx.stroke();
      if (major) {
        rctx.fillText(`${cm}cm`, x - 16, 50);
      }
    }
    const rulerTex = new THREE.CanvasTexture(rulerCanvas);
    rulerTex.colorSpace = THREE.SRGBColorSpace;
    const rulerMesh = new THREE.Mesh(
      rulerGeo,
      new THREE.MeshBasicMaterial({ map: rulerTex, transparent: true, opacity: 0.72 })
    );
    rulerMesh.rotation.x = -Math.PI / 2;
    rulerMesh.position.set(6.0, 0.02, 7.8);
    this.scene.add(rulerMesh);

    // Subtle dark studio ground beneath cutting board
    const tableGeo = new THREE.PlaneGeometry(180, 180);
    const tableMat = new THREE.MeshStandardMaterial({
      color: 0x161210,
      roughness: 0.92,
      metalness: 0.02,
    });
    const tableMesh = new THREE.Mesh(tableGeo, tableMat);
    tableMesh.rotation.x = -Math.PI / 2;
    tableMesh.position.y = -1.42;
    tableMesh.receiveShadow = true;
    this.scene.add(tableMesh);
  }

  /**
   * Builds custom lofted deformable 3D meshes for Top and Bottom Hoagie Roll halves.
   * Each cross-section ring has 16 points wrapping the outer crust dome and inner crumb cradle.
   * Side-split opening on +Z gives a natural, unobstructed culinary view of the meatballs inside!
   */
  _initBreadMeshes() {
    const crustTex = createBreadCrustTextures();
    const crumbTex = createBreadCrumbTextures();

    this.breadCrustMat = new THREE.MeshStandardMaterial({
      map: crustTex.map,
      bumpMap: crustTex.bumpMap,
      bumpScale: 0.14,
      roughness: 0.68,
      metalness: 0.02,
      transparent: false,
      opacity: 1.0,
      side: THREE.DoubleSide,
    });

    this.breadCrumbMat = new THREE.MeshStandardMaterial({
      map: crumbTex.map,
      bumpMap: crumbTex.bumpMap,
      bumpScale: 0.18,
      roughness: 0.88,
      metalness: 0.0,
      transparent: false,
      opacity: 1.0,
      side: THREE.DoubleSide,
    });

    // Build top and bottom lofted geometries
    this.ringPts = 14; // points around cross-section profile
    this.topRollObj = this._createLoftedRollHalf(true);
    this.botRollObj = this._createLoftedRollHalf(false);
    this.scene.add(this.topRollObj.group);
    this.scene.add(this.botRollObj.group);

    // Back bread hinge strip connecting top and bottom roll along -Z
    this.hingeGeo = new THREE.BufferGeometry();
    const nSeg = this.physics.numNodes;
    const hPos = new Float32Array(nSeg * 2 * 3);
    const hUv = new Float32Array(nSeg * 2 * 2);
    const hIdx = [];
    for (let i = 0; i < nSeg; i++) {
      const u = i / (nSeg - 1);
      hUv[i * 4 + 0] = u * 2.5;
      hUv[i * 4 + 1] = 0;
      hUv[i * 4 + 2] = u * 2.5;
      hUv[i * 4 + 3] = 1;
      if (i < nSeg - 1) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        hIdx.push(a, b, c, b, d, c);
      }
    }
    this.hingeGeo.setAttribute('position', new THREE.BufferAttribute(hPos, 3));
    this.hingeGeo.setAttribute('uv', new THREE.BufferAttribute(hUv, 2));
    this.hingeGeo.setIndex(hIdx);
    this.hingeMesh = new THREE.Mesh(this.hingeGeo, this.breadCrustMat);
    this.hingeMesh.castShadow = true;
    this.hingeMesh.receiveShadow = true;
    this.scene.add(this.hingeMesh);
  }

  _createLoftedRollHalf(isTop) {
    const nLen = this.physics.numNodes;
    const nProf = this.ringPts;
    const group = new THREE.Group();

    // Outer crust surface + inner crumb surface as two clean sub-meshes sharing exact ring coordinates
    const makeSurface = (mat) => {
      const geo = new THREE.BufferGeometry();
      const verts = new Float32Array(nLen * nProf * 3);
      const uvs = new Float32Array(nLen * nProf * 2);
      const indices = [];

      for (let i = 0; i < nLen; i++) {
        const u = i / (nLen - 1);
        for (let j = 0; j < nProf; j++) {
          const v = j / (nProf - 1);
          const idx = i * nProf + j;
          uvs[idx * 2] = u * 2.2;
          uvs[idx * 2 + 1] = v;
        }
      }
      for (let i = 0; i < nLen - 1; i++) {
        for (let j = 0; j < nProf - 1; j++) {
          const a = i * nProf + j;
          const b = a + 1;
          const c = (i + 1) * nProf + j;
          const d = c + 1;
          indices.push(a, c, b, b, c, d);
        }
      }
      geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      return { geo, mesh };
    };

    const outer = makeSurface(this.breadCrustMat);
    const inner = makeSurface(this.breadCrumbMat);

    // Front cutaway / side-cut lip connecting outer edge to inner edge on +Z side (crumb face!)
    const lipGeo = new THREE.BufferGeometry();
    const lipVerts = new Float32Array(nLen * 2 * 3);
    const lipUvs = new Float32Array(nLen * 2 * 2);
    const lipIdx = [];
    for (let i = 0; i < nLen; i++) {
      const u = i / (nLen - 1);
      lipUvs[i * 4 + 0] = u * 3.0;
      lipUvs[i * 4 + 1] = 0;
      lipUvs[i * 4 + 2] = u * 3.0;
      lipUvs[i * 4 + 3] = 1;
      if (i < nLen - 1) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        lipIdx.push(a, b, c, b, d, c);
      }
    }
    lipGeo.setAttribute('position', new THREE.BufferAttribute(lipVerts, 3));
    lipGeo.setAttribute('uv', new THREE.BufferAttribute(lipUvs, 2));
    lipGeo.setIndex(lipIdx);
    const lipMesh = new THREE.Mesh(lipGeo, this.breadCrumbMat);
    lipMesh.castShadow = true;
    lipMesh.receiveShadow = true;

    group.add(outer.mesh, inner.mesh, lipMesh);
    return { isTop, group, outer, inner, lipGeo, lipMesh };
  }

  _updateBreadGeometry() {
    const nodesTop = this.physics.topNodes;
    const nodesBot = this.physics.botNodes;
    const nLen = this.physics.numNodes;
    const nProf = this.ringPts;

    // Front Z cutoff: in Cutaway mode slice cleanly near center plane z=0.35;
    // in normal 3D mode use side-split opening z=2.35 so meatballs are clearly visible!
    const zFrontMax = this.cutawaySlice ? 0.25 : 2.35;
    const zBack = -3.45;

    const updateHalf = (halfObj, nodes, isTop) => {
      const oPos = halfObj.outer.geo.attributes.position.array;
      const iPos = halfObj.inner.geo.attributes.position.array;
      const lPos = halfObj.lipGeo.attributes.position.array;

      for (let i = 0; i < nLen; i++) {
        const nd = nodes[i];
        const u = i / (nLen - 1);
        // Rounded hoagie roll ends
        const endWidthFactor = Math.sqrt(Math.max(0.28, 1.0 - Math.pow(2 * u - 1, 6) * 0.72));
        const zMin = zBack * endWidthFactor;
        const zMax = Math.min(zFrontMax, 3.35 * endWidthFactor);
        const thickness = (isTop ? 1.85 : 1.5) * (0.85 + 0.15 * endWidthFactor);

        for (let j = 0; j < nProf; j++) {
          const t = j / (nProf - 1); // 0 = back hinge (-Z), 1 = front lip (+Z)
          const z = zMin + (zMax - zMin) * t;
          // Dome arch profile across Z (normalized to [-1, 1] over full roll width)
          const zNorm = clamp(z / (3.45 * endWidthFactor), -1, 1);
          const dome = Math.sqrt(Math.max(0.04, 1.0 - zNorm * zNorm * 0.88));
          // Tooth indentation dims outer dome locally
          const indentDamp = nd.indent * (0.45 + 0.55 * dome);

          const outerY = isTop
            ? nd.y + thickness * (0.35 + 0.65 * dome) - indentDamp
            : nd.y - thickness * (0.32 + 0.68 * dome) + indentDamp;

          // Inner bread cradle curves slightly around the meatballs
          const cradle = Math.sqrt(Math.max(0.0, 1.0 - zNorm * zNorm * 0.62));
          const innerY = isTop
            ? nd.y + (1 - cradle) * 0.55
            : nd.y - (1 - cradle) * 0.55;

          const idx = (i * nProf + j) * 3;
          oPos[idx] = nd.x;
          oPos[idx + 1] = outerY;
          oPos[idx + 2] = z;

          iPos[idx] = nd.x;
          iPos[idx + 1] = innerY;
          iPos[idx + 2] = z;

          if (j === nProf - 1) {
            // Front lip connects outer edge to inner edge
            lPos[i * 6 + 0] = nd.x;
            lPos[i * 6 + 1] = outerY;
            lPos[i * 6 + 2] = z;
            lPos[i * 6 + 3] = nd.x;
            lPos[i * 6 + 4] = innerY;
            lPos[i * 6 + 5] = z;
          }
        }
      }

      halfObj.outer.geo.attributes.position.needsUpdate = true;
      halfObj.inner.geo.attributes.position.needsUpdate = true;
      halfObj.lipGeo.attributes.position.needsUpdate = true;
      halfObj.outer.geo.computeVertexNormals();
      halfObj.inner.geo.computeVertexNormals();
      halfObj.lipGeo.computeVertexNormals();
    };

    updateHalf(this.topRollObj, nodesTop, true);
    updateHalf(this.botRollObj, nodesBot, false);

    // Update back hinge strip connecting top and bottom rolls along -Z
    const hPos = this.hingeGeo.attributes.position.array;
    for (let i = 0; i < nLen; i++) {
      const u = i / (nLen - 1);
      const endWidthFactor = Math.sqrt(Math.max(0.28, 1.0 - Math.pow(2 * u - 1, 6) * 0.72));
      const z = zBack * endWidthFactor;
      const topOuterY = nodesTop[i].y + 0.65;
      const botOuterY = nodesBot[i].y - 0.55;
      hPos[i * 6 + 0] = nodesTop[i].x;
      hPos[i * 6 + 1] = topOuterY;
      hPos[i * 6 + 2] = z;
      hPos[i * 6 + 3] = nodesBot[i].x;
      hPos[i * 6 + 4] = botOuterY;
      hPos[i * 6 + 5] = z;
    }
    this.hingeGeo.attributes.position.needsUpdate = true;
    this.hingeGeo.computeVertexNormals();
  }

  _initMeatballs() {
    const mbTex = createMeatballTextures();
    this.meatballMeshes = [];
    this.cheeseCaps = [];

    const cheeseCapMat = new THREE.MeshPhysicalMaterial({
      color: 0xfff0c2,
      roughness: 0.28,
      metalness: 0.0,
      clearcoat: 0.45,
      clearcoatRoughness: 0.25,
      transparent: true,
      opacity: 0.94,
    });
    this.cheeseCapMat = cheeseCapMat;

    for (let i = 0; i < this.physics.meatballs.length; i++) {
      const mb = this.physics.meatballs[i];
      // Smooth organic hand-rolled meatball geometry (indexed sphere avoids faceting)
      const geo = new THREE.SphereGeometry(mb.radius, 36, 28);
      const pos = geo.attributes.position;
      for (let v = 0; v < pos.count; v++) {
        const vx = pos.getX(v);
        const vy = pos.getY(v);
        const vz = pos.getZ(v);
        const n =
          Math.sin(vx * 1.9 + i * 1.7) * Math.cos(vy * 2.1 + i) * 0.065 +
          Math.sin(vz * 3.1 - vx * 1.7) * 0.042;
        const s = 1.0 + n;
        pos.setXYZ(v, vx * s, vy * s, vz * s);
      }
      geo.computeVertexNormals();

      const mat = new THREE.MeshPhysicalMaterial({
        map: mbTex.map,
        bumpMap: mbTex.bumpMap,
        bumpScale: 0.22,
        roughness: 0.42,
        metalness: 0.03,
        clearcoat: 0.45,
        clearcoatRoughness: 0.28,
        emissive: new THREE.Color(0x000000),
      });

      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.scene.add(mesh);
      this.meatballMeshes.push(mesh);

      // Melted mozzarella cap draped over top of each meatball
      const capGeo = new THREE.SphereGeometry(mb.radius * 1.045, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.44);
      const capPos = capGeo.attributes.position;
      for (let v = 0; v < capPos.count; v++) {
        const cx = capPos.getX(v);
        const cy = capPos.getY(v);
        const cz = capPos.getZ(v);
        const wave = Math.sin(Math.atan2(cz, cx) * 5 + i) * 0.14;
        capPos.setY(v, cy + wave * (1 - cy / mb.radius));
      }
      capGeo.computeVertexNormals();
      const capMesh = new THREE.Mesh(capGeo, cheeseCapMat);
      capMesh.castShadow = true;
      this.scene.add(capMesh);
      this.cheeseCaps.push(capMesh);
    }
  }

  _initCheeseMeshes() {
    this.cheeseStrandMat = new THREE.MeshPhysicalMaterial({
      color: 0xffeeb5,
      emissive: new THREE.Color(0x523b08),
      emissiveIntensity: 0.12,
      roughness: 0.22,
      clearcoat: 0.6,
      transparent: true,
      opacity: 0.9,
    });

    const strandGeo = new THREE.CylinderGeometry(0.11, 0.11, 1.0, 8, 1);
    const maxStrands = 60;
    this.cheeseInstanced = new THREE.InstancedMesh(strandGeo, this.cheeseStrandMat, maxStrands);
    this.cheeseInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(this.cheeseInstanced);

    this._tmpA = new THREE.Vector3();
    this._tmpB = new THREE.Vector3();
    this._tmpMid = new THREE.Vector3();
    this._tmpDir = new THREE.Vector3();
    this._tmpQuat = new THREE.Quaternion();
    this._tmpScale = new THREE.Vector3();
    this._tmpMat = new THREE.Matrix4();
    this._upVec = new THREE.Vector3(0, 1, 0);
  }

  _initSauceSystem() {
    // 280 marinara sauce droplets
    const dropGeo = new THREE.SphereGeometry(1, 10, 8);
    this.sauceMat = new THREE.MeshPhysicalMaterial({
      color: 0xb51c12,
      roughness: 0.14,
      metalness: 0.02,
      clearcoat: 0.9,
      clearcoatRoughness: 0.12,
    });
    this.basilMat = new THREE.MeshStandardMaterial({
      color: 0x2e6b24,
      roughness: 0.55,
    });

    const count = this.physics.sauceParticles.length;
    this.sauceInstanced = new THREE.InstancedMesh(dropGeo, this.sauceMat, count);
    this.sauceInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(this.sauceInstanced);

    // Flattened splatter puddles on the wooden board
    const splatGeo = new THREE.CylinderGeometry(1, 1.12, 0.06, 14);
    this.splatInstanced = new THREE.InstancedMesh(splatGeo, this.sauceMat, 100);
    this.splatInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.splatInstanced.count = 0;
    this.scene.add(this.splatInstanced);
  }

  /**
   * Translucent glowing pressure heatmap band inside the bun cavity showing squeeze-film pressure P(x).
   */
  _initPressureRibbon() {
    const nLen = this.physics.numNodes;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(nLen * 2 * 3);
    const colors = new Float32Array(nLen * 2 * 3);
    const idx = [];
    for (let i = 0; i < nLen - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      idx.push(a, b, c, b, d, c);
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setIndex(idx);

    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.pressureRibbon = new THREE.Mesh(geo, mat);
    this.scene.add(this.pressureRibbon);
  }

  /**
   * Sculpted stylized anatomical upper & lower dental arches (semi-translucent ivory).
   */
  _initJaws() {
    this.jawMat = new THREE.MeshPhysicalMaterial({
      color: 0xf4efe6,
      roughness: 0.18,
      metalness: 0.02,
      clearcoat: 0.85,
      clearcoatRoughness: 0.14,
      transparent: true,
      opacity: 0.82,
    });
    this.gumMat = new THREE.MeshStandardMaterial({
      color: 0xc96b6b,
      roughness: 0.45,
      transparent: true,
      opacity: 0.42,
    });

    const buildDentalArch = (isUpper) => {
      const group = new THREE.Group();
      const sign = isUpper ? 1 : -1;

      // 8 sculpted teeth along a realistic dental U-curve centered near z=0
      const toothSpecs = [
        { z: -2.4, xOff: -0.95, w: 0.85, h: 1.15, d: 0.85 },
        { z: -1.5, xOff: -0.35, w: 0.78, h: 1.25, d: 0.82 },
        { z: -0.52, xOff: 0.0, w: 0.68, h: 1.38, d: 0.96 }, // central incisor
        { z: 0.52, xOff: 0.0, w: 0.68, h: 1.38, d: 0.96 },  // central incisor
        { z: 1.5, xOff: -0.35, w: 0.78, h: 1.25, d: 0.82 },
        { z: 2.4, xOff: -0.95, w: 0.85, h: 1.15, d: 0.85 },
      ];

      for (const t of toothSpecs) {
        // Tapered rounded incisor/premolar geometry
        const geo = new THREE.BoxGeometry(t.w, t.h, t.d, 2, 3, 2);
        const p = geo.attributes.position;
        for (let k = 0; k < p.count; k++) {
          let x = p.getX(k);
          const y = p.getY(k);
          let z = p.getZ(k);
          // Taper toward biting edge
          const edgeFactor = isUpper ? clamp((t.h * 0.5 - y) / t.h, 0, 1) : clamp((y + t.h * 0.5) / t.h, 0, 1);
          x *= 1.0 - edgeFactor * 0.52;
          z *= 1.0 - edgeFactor * 0.12;
          p.setXYZ(k, x, y, z);
        }
        geo.computeVertexNormals();
        const mesh = new THREE.Mesh(geo, this.jawMat);
        // Position so biting tip sits right at y = 0 in local jaw coordinates
        mesh.position.set(t.xOff, sign * (t.h * 0.5), t.z);
        mesh.castShadow = true;
        group.add(mesh);
      }

      // Subtle translucent arch bridge / gumline
      const archGeo = new THREE.BoxGeometry(1.9, 0.75, 5.6);
      const archMesh = new THREE.Mesh(archGeo, this.gumMat);
      archMesh.position.set(-0.55, sign * 1.55, 0);
      group.add(archMesh);

      return group;
    };

    this.upperJawGroup = buildDentalArch(true);
    this.lowerJawGroup = buildDentalArch(false);
    this.scene.add(this.upperJawGroup);
    this.scene.add(this.lowerJawGroup);
  }

  /**
   * Translucent ergonomic teal pinch pads showing Rear Pinch Grip containment.
   */
  _initRearGripVisuals() {
    this.rearGripGroup = new THREE.Group();
    const padMat = new THREE.MeshPhysicalMaterial({
      color: 0x14b8a6,
      emissive: new THREE.Color(0x0d9488),
      emissiveIntensity: 0.35,
      roughness: 0.25,
      transparent: true,
      opacity: 0.55,
    });
    const padGeo = new THREE.CapsuleGeometry(0.65, 3.2, 8, 16);
    padGeo.rotateX(Math.PI / 2);

    this.topGripPad = new THREE.Mesh(padGeo, padMat);
    this.botGripPad = new THREE.Mesh(padGeo, padMat);
    this.rearGripGroup.add(this.topGripPad, this.botGripPad);
    this.scene.add(this.rearGripGroup);
  }

  /**
   * Reusable pool of crisp 3D force vector arrows (cylinder shaft + cone head + glowing material).
   */
  _initForceVectorPool() {
    this.arrowPool = [];
    const maxArrows = 44;

    const shaftGeo = new THREE.CylinderGeometry(0.11, 0.11, 1.0, 10);
    shaftGeo.translate(0, 0.5, 0); // base at y=0, extends to y=1
    const headGeo = new THREE.ConeGeometry(0.32, 0.85, 14);
    headGeo.translate(0, 0.425, 0);

    for (let i = 0; i < maxArrows; i++) {
      const group = new THREE.Group();
      const mat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0x222222,
        emissiveIntensity: 0.55,
        roughness: 0.28,
        metalness: 0.1,
        depthTest: false,
        transparent: true,
        opacity: 0.94,
      });
      const shaft = new THREE.Mesh(shaftGeo, mat);
      const head = new THREE.Mesh(headGeo, mat);
      shaft.renderOrder = 20;
      head.renderOrder = 20;
      group.add(shaft, head);
      group.visible = false;
      this.scene.add(group);
      this.arrowPool.push({ group, shaft, head, mat });
    }
  }

  /**
   * Dynamic 3D Wedge Angle (theta) arc indicator rendered along the top bun slope.
   */
  _initWedgeArc() {
    this.wedgeGroup = new THREE.Group();
    const lineMat = new THREE.LineBasicMaterial({
      color: 0xfbbf24,
      depthTest: false,
      transparent: true,
      opacity: 0.92,
    });
    const refMat = new THREE.LineDashedMaterial({
      color: 0xfbbf24,
      dashSize: 0.35,
      gapSize: 0.25,
      depthTest: false,
      transparent: true,
      opacity: 0.55,
    });

    this.wedgeHorizGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(4.5, 0, 0),
    ]);
    this.wedgeHorizLine = new THREE.Line(this.wedgeHorizGeo, refMat);
    this.wedgeHorizLine.renderOrder = 22;

    this.wedgeSlopeGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(4.5, 1.0, 0),
    ]);
    this.wedgeSlopeLine = new THREE.Line(this.wedgeSlopeGeo, lineMat);
    this.wedgeSlopeLine.renderOrder = 22;

    this.wedgeArcGeo = new THREE.BufferGeometry();
    const arcPts = new Float32Array(17 * 3);
    this.wedgeArcGeo.setAttribute('position', new THREE.BufferAttribute(arcPts, 3));
    this.wedgeArcLine = new THREE.Line(this.wedgeArcGeo, lineMat);
    this.wedgeArcLine.renderOrder = 22;

    this.wedgeGroup.add(this.wedgeHorizLine, this.wedgeSlopeLine, this.wedgeArcLine);
    this.wedgeGroup.visible = false;
    this.scene.add(this.wedgeGroup);
  }

  setCameraPreset(presetName) {
    const preset = CAMERA_PRESETS[presetName];
    if (!preset) return;
    this.viewMode = presetName;
    this.cutawaySlice = presetName === 'cutaway';

    this.camStartPos.copy(this.camera.position);
    this.camEndPos.copy(preset.pos);
    this.targetStart.copy(this.controls.target);
    this.targetEnd.copy(preset.target);
    this.fovStart = this.camera.fov;
    this.fovEnd = preset.fov;
    this.camLerp = 0;
  }

  setCutaway(enabled) {
    this.cutawaySlice = enabled;
  }

  setXray(enabled) {
    this.xrayMode = enabled;
    this.breadCrustMat.transparent = enabled;
    this.breadCrustMat.opacity = enabled ? 0.24 : 1.0;
    this.breadCrustMat.depthWrite = !enabled;
    this.breadCrustMat.needsUpdate = true;

    this.breadCrumbMat.transparent = enabled;
    this.breadCrumbMat.opacity = enabled ? 0.18 : 1.0;
    this.breadCrumbMat.depthWrite = !enabled;
    this.breadCrumbMat.needsUpdate = true;

    this.jawMat.opacity = enabled ? 0.35 : 0.82;
    this.gumMat.opacity = enabled ? 0.16 : 0.42;
  }

  setForceVisibility(type, visible) {
    this.visibleForces[type] = visible;
  }

  resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const w = parent.clientWidth || window.innerWidth;
    const h = parent.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  render(dt) {
    // Smooth camera preset transition
    if (this.camLerp < 1) {
      this.camLerp = Math.min(1, this.camLerp + dt * 2.8);
      const t = 1 - Math.pow(1 - this.camLerp, 3);
      this.camera.position.lerpVectors(this.camStartPos, this.camEndPos, t);
      this.controls.target.lerpVectors(this.targetStart, this.targetEnd, t);
      this.camera.fov = this.fovStart + (this.fovEnd - this.fovStart) * t;
      this.camera.updateProjectionMatrix();
    }
    this.controls.update();

    this._updateBreadGeometry();
    this._updateMeatballs();
    this._updateCheeseStrands();
    this._updateSauceVisuals();
    this._updatePressureRibbon();
    this._updateJawsAndGrip();
    const activeLabels = this._updateForceVectors();

    this.renderer.render(this.scene, this.camera);
    this._updateProjectedLabels(activeLabels);
  }

  _updateMeatballs() {
    const sauceAmt = clamp(this.physics.params.sauceLubrication, 0, 1);
    const cheeseAmt = clamp(this.physics.params.cheeseAdhesion, 0, 1);

    for (let i = 0; i < this.physics.meatballs.length; i++) {
      const mb = this.physics.meatballs[i];
      const mesh = this.meatballMeshes[i];
      const cap = this.cheeseCaps[i];

      mesh.position.set(mb.x, mb.y, mb.z);
      mesh.rotation.set(mb.rx, mb.ry, mb.rz);
      mesh.scale.set(mb.bulgeXZ, mb.squashY, mb.bulgeXZ);

      // Glossy marinara coating scales with sauce lubrication
      mesh.material.clearcoat = 0.12 + 0.78 * sauceAmt;
      mesh.material.roughness = 0.62 - 0.36 * sauceAmt;

      // Subtle warm glow on slipping / stressed meatball in X-ray mode
      const stressGlow = mb.slipping ? 0.22 : (1.0 - mb.squashY) * 0.5;
      mesh.material.emissive.setHex(mb.ejected ? 0x5c1808 : 0x3b1708);
      mesh.material.emissiveIntensity = this.xrayMode ? stressGlow + 0.18 : stressGlow * 0.5;

      // Melted cheese cap rides atop each meatball
      cap.visible = cheeseAmt > 0.05;
      cap.position.set(mb.x, mb.y + 0.05, mb.z);
      cap.scale.set(
        mb.bulgeXZ * (0.85 + 0.18 * cheeseAmt),
        mb.squashY * (0.85 + 0.2 * cheeseAmt),
        mb.bulgeXZ * (0.85 + 0.18 * cheeseAmt)
      );
      this.cheeseCapMat.opacity = clamp(0.25 + 0.72 * cheeseAmt, 0, 0.96);
    }
  }

  _updateCheeseStrands() {
    const cheeseAmt = clamp(this.physics.params.cheeseAdhesion, 0, 1);
    const strands = this.physics.cheeseStrands;
    let visibleIdx = 0;

    if (cheeseAmt > 0.03) {
      for (let i = 0; i < strands.length; i++) {
        const s = strands[i];
        if (s.snapped) continue;

        this._tmpA.set(s.ax, s.ay, s.az);
        this._tmpB.set(s.bx, s.by, s.bz);
        const len = this._tmpA.distanceTo(this._tmpB);
        if (len < 0.08) continue;

        this._tmpMid.addVectors(this._tmpA, this._tmpB).multiplyScalar(0.5);
        this._tmpDir.subVectors(this._tmpB, this._tmpA).divideScalar(len);
        this._tmpQuat.setFromUnitVectors(this._upVec, this._tmpDir);

        // Volume-preserving mozzarella thinning as strand stretches!
        const thinFactor = 1.0 / Math.sqrt(Math.max(1.0, s.stretchRatio));
        const r = s.thickness * (0.45 + 0.85 * cheeseAmt) * thinFactor;
        this._tmpScale.set(r / 0.11, len, r / 0.11);
        this._tmpMat.compose(this._tmpMid, this._tmpQuat, this._tmpScale);
        this.cheeseInstanced.setMatrixAt(visibleIdx, this._tmpMat);
        visibleIdx++;
      }
    }

    this.cheeseInstanced.count = visibleIdx;
    this.cheeseInstanced.instanceMatrix.needsUpdate = true;
  }

  _updateSauceVisuals() {
    const sauceAmt = clamp(this.physics.params.sauceLubrication, 0, 1);
    const particles = this.physics.sauceParticles;
    const activeCount = Math.floor(particles.length * clamp(sauceAmt * 1.15, 0, 1));
    let idx = 0;

    for (let i = 0; i < activeCount; i++) {
      const p = particles[i];
      if (p.splattered) continue;
      // Hide front-most droplets if sliced in cutaway mode
      if (this.cutawaySlice && p.inBun && p.z > 0.75) continue;

      const r = p.radius * (0.65 + 0.55 * sauceAmt);
      this._tmpMid.set(p.x, p.y, p.z);
      this._tmpQuat.identity();
      // Stretch fast-flying sauce droplets along velocity
      const speed = Math.hypot(p.vx, p.vy, p.vz);
      const stretch = 1.0 + clamp(speed * 0.012, 0, 1.4);
      this._tmpScale.set(r * stretch, r, r);
      this._tmpMat.compose(this._tmpMid, this._tmpQuat, this._tmpScale);
      this.sauceInstanced.setMatrixAt(idx, this._tmpMat);
      idx++;
    }
    this.sauceInstanced.count = idx;
    this.sauceInstanced.instanceMatrix.needsUpdate = true;

    // Update splatters on wooden board
    const splats = this.physics.splatters;
    const nSplats = Math.min(splats.length, 100);
    for (let i = 0; i < nSplats; i++) {
      const sp = splats[i];
      this._tmpMid.set(sp.x, 0.03, sp.z);
      this._tmpQuat.identity();
      this._tmpScale.set(sp.radius, 1.0, sp.radius * 0.88);
      this._tmpMat.compose(this._tmpMid, this._tmpQuat, this._tmpScale);
      this.splatInstanced.setMatrixAt(i, this._tmpMat);
    }
    this.splatInstanced.count = nSplats;
    this.splatInstanced.instanceMatrix.needsUpdate = true;
  }

  _updatePressureRibbon() {
    const show = this.visibleForces.pressure && this.physics.telemetry.peakPressureKpa > 0.35;
    this.pressureRibbon.visible = show;
    if (!show) return;

    const nLen = this.physics.numNodes;
    const pos = this.pressureRibbon.geometry.attributes.position.array;
    const col = this.pressureRibbon.geometry.attributes.color.array;
    const zPlane = this.cutawaySlice ? 0.5 : 2.15;

    for (let i = 0; i < nLen; i++) {
      const tn = this.physics.topNodes[i];
      const bn = this.physics.botNodes[i];
      const pNorm = clamp(this.physics.pressureField[i] / 12.0, 0, 1);

      pos[i * 6 + 0] = tn.x;
      pos[i * 6 + 1] = tn.y - 0.15;
      pos[i * 6 + 2] = zPlane;

      pos[i * 6 + 3] = bn.x;
      pos[i * 6 + 4] = bn.y + 0.15;
      pos[i * 6 + 5] = zPlane;

      // Color ramp: deep dark -> amber -> vibrant rose-magenta
      const r = pNorm * 0.96;
      const g = pNorm * (1.0 - pNorm) * 1.15;
      const b = pNorm * pNorm * 0.65;
      col[i * 6 + 0] = r;
      col[i * 6 + 1] = g;
      col[i * 6 + 2] = b;
      col[i * 6 + 3] = r;
      col[i * 6 + 4] = g;
      col[i * 6 + 5] = b;
    }
    this.pressureRibbon.geometry.attributes.position.needsUpdate = true;
    this.pressureRibbon.geometry.attributes.color.needsUpdate = true;
  }

  _updateJawsAndGrip() {
    this.upperJawGroup.visible = this.showJaws;
    this.lowerJawGroup.visible = this.showJaws;
    if (this.showJaws) {
      const bx = this.physics.params.biteX;
      this.upperJawGroup.position.set(bx, this.physics.upperJawY, 0);
      this.lowerJawGroup.position.set(bx, this.physics.lowerJawY, 0);
    }

    const showGrip = this.physics.params.rearGrip;
    this.rearGripGroup.visible = showGrip;
    if (showGrip) {
      const topRear = this.physics.sampleBun(this.physics.topNodes, 8.6);
      const botRear = this.physics.sampleBun(this.physics.botNodes, 8.6);
      this.topGripPad.position.set(8.6, topRear.y + 2.05, -0.35);
      this.botGripPad.position.set(8.6, botRear.y - 1.65, -0.35);
    }
  }

  _updateForceVectors() {
    const vectors = this.physics.forceVectors;
    const labelsToProject = [];
    let poolIdx = 0;

    for (const v of vectors) {
      if (!this.visibleForces[v.type]) continue;
      if (poolIdx >= this.arrowPool.length) break;

      const style = FORCE_STYLES[v.type];
      if (!style) continue;

      const arrow = this.arrowPool[poolIdx++];
      arrow.group.visible = true;
      arrow.mat.color.setHex(style.color);
      arrow.mat.emissive.setHex(style.color);
      arrow.mat.emissiveIntensity = 0.42;

      // Nonlinear visual length mapping so both 3N friction and 160N bite stay crisp and in-frame
      const totalLen = clamp(1.05 + Math.pow(v.magnitudeN, 0.48) * 0.36, 1.15, 4.35);
      const headLen = Math.min(0.76, totalLen * 0.34);
      const shaftLen = Math.max(0.25, totalLen - headLen);

      this._tmpDir.set(v.dir.x, v.dir.y, v.dir.z).normalize();
      this._tmpQuat.setFromUnitVectors(this._upVec, this._tmpDir);

      // For bite & grip arrows that point INTO the crust, place tip near contact surface!
      const ox = v.origin.x;
      const oy = v.origin.y;
      const oz = this.cutawaySlice ? Math.min(v.origin.z, 1.1) : v.origin.z + 1.65;

      if (v.type === 'bite' || v.id === 'grip-top-clamp' || v.id === 'grip-bot-clamp') {
        arrow.group.position.set(
          ox - this._tmpDir.x * totalLen,
          oy - this._tmpDir.y * totalLen,
          oz - this._tmpDir.z * totalLen
        );
      } else {
        arrow.group.position.set(ox, oy, oz);
      }
      arrow.group.quaternion.copy(this._tmpQuat);

      arrow.shaft.scale.set(1, shaftLen, 1);
      arrow.head.position.set(0, shaftLen, 0);
      arrow.head.scale.set(1, headLen / 0.85, 1);

      if (v.label && this.showLabels) {
        const tipPos = new THREE.Vector3(
          arrow.group.position.x + this._tmpDir.x * (totalLen + 0.45),
          arrow.group.position.y + this._tmpDir.y * (totalLen + 0.45),
          arrow.group.position.z + this._tmpDir.z * (totalLen + 0.45)
        );
        labelsToProject.push({
          text: v.label,
          hex: style.hex,
          worldPos: tipPos,
          priority: v.priority,
        });
      }
    }

    // Hide unused arrows
    for (let i = poolIdx; i < this.arrowPool.length; i++) {
      this.arrowPool[i].group.visible = false;
    }

    // Update Wedge Angle theta protractor arc
    const wedgeDeg = this.physics.telemetry.wedgeAngleDeg;
    const showWedge = this.visibleForces.squeeze && wedgeDeg > 2.2;
    this.wedgeGroup.visible = showWedge;
    if (showWedge) {
      const anchorX = this.physics.params.biteX + 1.2;
      const sample = this.physics.sampleBun(this.physics.topNodes, anchorX);
      const rad = clamp((wedgeDeg * Math.PI) / 180, 0.04, 0.72);
      const zArc = this.cutawaySlice ? 1.15 : 2.85;
      const len = 4.6;

      this.wedgeGroup.position.set(anchorX, sample.y + 1.25, zArc);
      const sPos = this.wedgeSlopeGeo.attributes.position;
      sPos.setXYZ(1, Math.cos(rad) * len, Math.sin(rad) * len, 0);
      sPos.needsUpdate = true;
      this.wedgeHorizLine.computeLineDistances();

      const arcPos = this.wedgeArcGeo.attributes.position.array;
      const rArc = 2.8;
      for (let k = 0; k <= 16; k++) {
        const a = (k / 16) * rad;
        arcPos[k * 3 + 0] = Math.cos(a) * rArc;
        arcPos[k * 3 + 1] = Math.sin(a) * rArc;
        arcPos[k * 3 + 2] = 0;
      }
      this.wedgeArcGeo.attributes.position.needsUpdate = true;

      if (this.showLabels) {
        labelsToProject.push({
          text: `θ = ${wedgeDeg.toFixed(1)}°`,
          hex: '#fbbf24',
          worldPos: new THREE.Vector3(
            anchorX + Math.cos(rad * 0.5) * 3.8,
            sample.y + 1.25 + Math.sin(rad * 0.5) * 3.8,
            zArc
          ),
          priority: true,
        });
      }
    }

    return labelsToProject;
  }

  _updateProjectedLabels(labels) {
    if (!this.labelContainer) return;
    if (!this.showLabels || labels.length === 0) {
      this.labelContainer.innerHTML = '';
      return;
    }

    const w = this.labelContainer.clientWidth;
    const h = this.labelContainer.clientHeight;
    const placed = [];

    // Sort priority labels first so key forces always win label collision avoidance
    labels.sort((a, b) => (b.priority ? 1 : 0) - (a.priority ? 1 : 0));

    let html = '';
    for (const item of labels) {
      const p = item.worldPos.clone().project(this.camera);
      if (p.z > 1) continue;
      const sx = (p.x * 0.5 + 0.5) * w;
      const sy = (-p.y * 0.5 + 0.5) * h;
      if (sx < 40 || sx > w - 40 || sy < 24 || sy > h - 24) continue;

      // Simple AABB collision avoidance so badges never pile up
      let overlap = false;
      for (const prev of placed) {
        if (Math.abs(prev.x - sx) < 92 && Math.abs(prev.y - sy) < 26) {
          overlap = true;
          break;
        }
      }
      if (overlap) continue;
      placed.push({ x: sx, y: sy });

      html += `<div class="force-badge" style="left:${sx.toFixed(1)}px;top:${sy.toFixed(1)}px;--badge-color:${item.hex}">${item.text}</div>`;
    }
    this.labelContainer.innerHTML = html;
  }
}
