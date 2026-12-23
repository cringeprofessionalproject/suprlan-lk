import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';

/* =========================================================
   Suprlan LK — 3D Fit & Dimension Studio (GK-E1960 Envelope)
   Coordinate convention in Three.js scene (mm):
     Y = vertical axis (0 = base bottom, 50.7 = lid top)
     X, Z = horizontal plane (radial distance r = hypot(x, z))
   ========================================================= */

const BOX_SPECS = {
    outerDia: 115.0,       // Base flange & lid rim OD
    lidTopDia: 109.0,      // Tapered lid top OD
    maxCamDia: 120.0,      // Max compatible camera base OD (spec sheet)
    lidZOffset: 9.2,       // Lid sits at Y = 9.2 mm when closed
    assembledH: 50.7,      // Full closed height
    cavityFloorY: 9.0,     // Flat inner floor height
    cavityCeilY: 46.7,     // Inner lid ceiling height (9.2 + 41.5 - 4.0)
    cavityH: 37.7,         // Usable internal height (46.7 - 9.0)
    cavityDia: 99.0,       // Conservative usable inner diameter (R = 49.5 mm)
    cavityRadius: 49.5,
    topHoleDia: 27.0,
    botHoleDia: 16.0,
    lidOpenLift: 46.0,     // Extra lift when "Приподнять крышку" is active
};

const BOX_THEMES = {
    white: {
        baseColor: 0xe6e2da,
        lidColor: 0xf4f1ea,
        edgeColor: 0x94a3b8,
        xrayColor: 0xdbeafe,
    },
    black: {
        baseColor: 0x1d1e26,
        lidColor: 0x282a36,
        edgeColor: 0x64748b,
        xrayColor: 0x93c5fd,
    },
};

const PRESETS = {
    poe: { zone: 'inside', shape: 'box', len: 55, wid: 28, hgt: 22, offX: 0, offZ: 0, offY: 0, rot: 0 },
    psu: { zone: 'inside', shape: 'box', len: 68, wid: 42, hgt: 28, offX: 0, offZ: 0, offY: 0, rot: 15 },
    pcb: { zone: 'inside', shape: 'cylinder', dia: 85, hgt: 20, offX: 0, offZ: 0, offY: 2, rot: 0 },
    oversize: { zone: 'inside', shape: 'box', len: 85, wid: 70, hgt: 35, offX: 0, offZ: 0, offY: 0, rot: 0 },
    cambase: { zone: 'top', shape: 'cylinder', dia: 110, hgt: 12, offX: 0, offZ: 0, offY: 0, rot: 0 },
};

// ---- Application State ----
const state = {
    displayMode: 'xray',    // 'xray' | 'section' | 'solid'
    boxColor: 'white',      // 'white' | 'black'
    showDims: true,
    lidOpen: false,
    gizmoEnabled: false,
    zone: 'inside',         // 'inside' | 'top'
    shape: 'box',           // 'box' | 'cylinder' | 'stl'
    len: 55,
    wid: 28,
    dia: 85,
    hgt: 22,
    offX: 0,
    offZ: 0,
    offY: 0,
    rot: 0,                 // degrees around Y
    stlScale: 1,
    rawStlGeom: null,       // unscaled BufferGeometry in user orientation
    stlDims: { x: 0, z: 0, y: 0 },
};

// ---- Renderer & Scene ----
const canvasWrap = document.getElementById('canvas-wrap');
const dimOverlay = document.getElementById('dim-overlay');

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(38, 1, 1, 2500);
camera.position.set(145, 120, 165);

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setClearColor(0x0b0b11, 0); // transparent over radial CSS gradient
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.localClippingEnabled = true;
canvasWrap.appendChild(renderer.domElement);

// Environment & Lighting
const pmrem = new THREE.PMREMGenerator(renderer);
const envScene = new THREE.Scene();
envScene.add(new THREE.Mesh(
    new THREE.SphereGeometry(120, 24, 24),
    new THREE.MeshBasicMaterial({ color: 0x1e2235, side: THREE.BackSide })
));
const envLight1 = new THREE.PointLight(0xffffff, 2.2, 300);
envLight1.position.set(60, 90, 60);
envScene.add(envLight1);
const envLight2 = new THREE.PointLight(0x60a5fa, 1.4, 300);
envLight2.position.set(-70, -40, -60);
envScene.add(envLight2);
scene.environment = pmrem.fromScene(envScene, 0.04).texture;
pmrem.dispose();

scene.add(new THREE.AmbientLight(0xffffff, 0.7));
const dirKey = new THREE.DirectionalLight(0xffffff, 1.6);
dirKey.position.set(140, 220, 180);
scene.add(dirKey);

const dirFill = new THREE.DirectionalLight(0x93c5fd, 0.65);
dirFill.position.set(-150, 90, -120);
scene.add(dirFill);

const dirRim = new THREE.DirectionalLight(0xe63946, 0.35);
dirRim.position.set(0, -80, -180);
scene.add(dirRim);

// OrbitControls & TransformControls
const orbit = new OrbitControls(camera, renderer.domElement);
orbit.enableDamping = true;
orbit.dampingFactor = 0.07;
orbit.target.set(0, 25, 0);
orbit.minDistance = 70;
orbit.maxDistance = 520;

const sectionPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0);

// Technical Reference Grid Floor (10 mm squares, subtle)
const floorGrid = new THREE.GridHelper(220, 22, 0x334155, 0x1e2233);
floorGrid.position.y = -0.2;
floorGrid.material.transparent = true;
floorGrid.material.opacity = 0.45;
scene.add(floorGrid);

// ---- Box Assembly Groups ----
const boxGroup = new THREE.Group();
const baseHolder = new THREE.Group();
const lidHolder = new THREE.Group();
lidHolder.position.y = BOX_SPECS.lidZOffset;
boxGroup.add(baseHolder, lidHolder);
scene.add(boxGroup);

let baseMesh = null;
let lidMesh = null;
let baseEdges = null;
let lidEdges = null;

// Materials for Simplified Box
const baseSolidMat = new THREE.MeshPhysicalMaterial({
    color: BOX_THEMES.white.baseColor,
    roughness: 0.42,
    metalness: 0.02,
    clearcoat: 0.25,
    side: THREE.DoubleSide,
});

const lidSolidMat = new THREE.MeshPhysicalMaterial({
    color: BOX_THEMES.white.lidColor,
    roughness: 0.38,
    metalness: 0.02,
    clearcoat: 0.3,
    side: THREE.DoubleSide,
});

const boxXrayMat = new THREE.MeshPhysicalMaterial({
    color: BOX_THEMES.white.xrayColor,
    roughness: 0.15,
    metalness: 0.05,
    transparent: true,
    opacity: 0.2,
    depthWrite: false,
    side: THREE.DoubleSide,
});

const boxEdgeMat = new THREE.LineBasicMaterial({
    color: 0x94a3b8,
    transparent: true,
    opacity: 0.55,
});

// ---- Envelope Guide Rings (Inside Cavity & Top Mounting Zone) ----
const guidesGroup = new THREE.Group();
scene.add(guidesGroup);

function makeCircleLine(radius, y, color, dashed = true, segments = 96) {
    const pts = [];
    for (let i = 0; i <= segments; i++) {
        const a = (i / segments) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * radius, y, Math.sin(a) * radius));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = dashed
        ? new THREE.LineDashedMaterial({ color, dashSize: 3.5, gapSize: 2.5, transparent: true, opacity: 0.85 })
        : new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.85 });
    const line = new THREE.Line(geo, mat);
    if (dashed) line.computeLineDistances();
    return line;
}

// Inside cavity envelope cylinder wireframe (Ø99 × 37.7 mm)
const insideGuides = new THREE.Group();
const cavFloorRing = makeCircleLine(BOX_SPECS.cavityRadius, BOX_SPECS.cavityFloorY + 0.08, 0x10b981, true);
const cavCeilRing = makeCircleLine(BOX_SPECS.cavityRadius, BOX_SPECS.cavityCeilY - 0.08, 0x10b981, true);
const cavGhostMat = new THREE.MeshBasicMaterial({
    color: 0x10b981,
    transparent: true,
    opacity: 0.05,
    side: THREE.BackSide,
    depthWrite: false,
});
const cavGhostCyl = new THREE.Mesh(
    new THREE.CylinderGeometry(BOX_SPECS.cavityRadius, BOX_SPECS.cavityRadius, BOX_SPECS.cavityH, 64, 1, true),
    cavGhostMat
);
cavGhostCyl.position.y = BOX_SPECS.cavityFloorY + BOX_SPECS.cavityH / 2;
insideGuides.add(cavFloorRing, cavCeilRing, cavGhostCyl);
guidesGroup.add(insideGuides);

// Top mounting zone rings (Ø27 hole, Ø109 lid top, Ø120 max camera base)
const topGuides = new THREE.Group();
const topRing109 = makeCircleLine(BOX_SPECS.lidTopDia / 2, BOX_SPECS.assembledH + 0.15, 0x10b981, false);
const topRing120 = makeCircleLine(BOX_SPECS.maxCamDia / 2, BOX_SPECS.assembledH + 0.15, 0xf59e0b, true);
const topRingHole = makeCircleLine(BOX_SPECS.topHoleDia / 2, BOX_SPECS.assembledH + 0.2, 0x60a5fa, false);
topGuides.add(topRing109, topRing120, topRingHole);
topGuides.visible = false;
guidesGroup.add(topGuides);

// ---- 3D CAD Dimension Lines & HTML Overlay Callouts ----
const cadDimLinesGroup = new THREE.Group();
scene.add(cadDimLinesGroup);

function makeLeaderLine(p1, p2, color = 0x60a5fa) {
    const geo = new THREE.BufferGeometry().setFromPoints([p1, p2]);
    return new THREE.Line(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.65 }));
}

function buildCadDimensionLines() {
    const cBlue = 0x60a5fa;
    const cGreen = 0x34d399;
    // 1) Total height 50.7 mm on right (x = 68)
    cadDimLinesGroup.add(
        makeLeaderLine(new THREE.Vector3(57.5, 0, 0), new THREE.Vector3(70, 0, 0), cBlue),
        makeLeaderLine(new THREE.Vector3(54.5, BOX_SPECS.assembledH, 0), new THREE.Vector3(70, BOX_SPECS.assembledH, 0), cBlue),
        makeLeaderLine(new THREE.Vector3(68, 0, 0), new THREE.Vector3(68, BOX_SPECS.assembledH, 0), cBlue)
    );
    // 2) Outer Base Ø115 mm at y = 0.2 along Z
    cadDimLinesGroup.add(
        makeLeaderLine(new THREE.Vector3(-57.5, 0.2, 57.5), new THREE.Vector3(57.5, 0.2, 57.5), cBlue),
        makeLeaderLine(new THREE.Vector3(-57.5, 0.2, 0), new THREE.Vector3(-57.5, 0.2, 60), cBlue),
        makeLeaderLine(new THREE.Vector3(57.5, 0.2, 0), new THREE.Vector3(57.5, 0.2, 60), cBlue)
    );
    // 3) Inner cavity height 37.7 mm on left (x = -65)
    cadDimLinesGroup.add(
        makeLeaderLine(new THREE.Vector3(-49.5, BOX_SPECS.cavityFloorY, 0), new THREE.Vector3(-67, BOX_SPECS.cavityFloorY, 0), cGreen),
        makeLeaderLine(new THREE.Vector3(-49.5, BOX_SPECS.cavityCeilY, 0), new THREE.Vector3(-67, BOX_SPECS.cavityCeilY, 0), cGreen),
        makeLeaderLine(new THREE.Vector3(-65, BOX_SPECS.cavityFloorY, 0), new THREE.Vector3(-65, BOX_SPECS.cavityCeilY, 0), cGreen)
    );
}
buildCadDimensionLines();

const dimAnchors = [
    {
        id: 'dim-outer',
        pos: () => new THREE.Vector3(0, 0.5, 62),
        text: () => 'Габарит основания Ø115 мм',
        cls: '',
    },
    {
        id: 'dim-height',
        pos: () => new THREE.Vector3(72, BOX_SPECS.assembledH / 2, 0),
        text: () => 'Высота в сборе 50.7 мм',
        cls: '',
    },
    {
        id: 'dim-cavity',
        pos: () => new THREE.Vector3(-68, (BOX_SPECS.cavityFloorY + BOX_SPECS.cavityCeilY) / 2, 0),
        text: () => 'Полезная полость Ø99 × 37.7 мм',
        cls: 'dim-cavity',
    },
    {
        id: 'dim-top',
        pos: () => new THREE.Vector3(0, BOX_SPECS.assembledH + (state.lidOpen ? BOX_SPECS.lidOpenLift : 0) + 4, -56),
        text: () => state.zone === 'top'
            ? 'Площадка Ø109 мм (камеры до Ø120 мм)'
            : 'Верх крышки Ø109 мм · Окно Ø27 мм',
        cls: '',
    },
];

const dimElements = dimAnchors.map((a) => {
    const el = document.createElement('div');
    el.className = `dim-tag ${a.cls}`.trim();
    el.innerHTML = `<span class="dim-dot"></span><span class="dim-txt">${a.text()}</span>`;
    dimOverlay.appendChild(el);
    return { ...a, el, txtEl: el.querySelector('.dim-txt') };
});

// ---- User Test Object + TransformControls ----
const userAnchor = new THREE.Group(); // Holds position (X, baseY + offY, Z) and Y-rotation
scene.add(userAnchor);

let userMesh = null;
let userEdges = null;

const userMat = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.32,
    metalness: 0.08,
    clearcoat: 0.25,
    transparent: true,
    opacity: 0.9,
});

const userEdgeMat = new THREE.LineBasicMaterial({
    color: 0x34d399,
    transparent: true,
    opacity: 0.95,
});

const transformControls = new TransformControls(camera, renderer.domElement);
transformControls.setMode('translate');
transformControls.setSize(0.75);
transformControls.attach(userAnchor);
transformControls.visible = false;
transformControls.enabled = false;
scene.add(transformControls);

transformControls.addEventListener('dragging-changed', (e) => {
    orbit.enabled = !e.value;
});

transformControls.addEventListener('objectChange', () => {
    const baseSurfaceY = state.zone === 'inside' ? BOX_SPECS.cavityFloorY : BOX_SPECS.assembledH;
    state.offX = THREE.MathUtils.clamp(Math.round(userAnchor.position.x * 2) / 2, -45, 45);
    state.offZ = THREE.MathUtils.clamp(Math.round(userAnchor.position.z * 2) / 2, -45, 45);
    state.offY = THREE.MathUtils.clamp(Math.round((userAnchor.position.y - baseSurfaceY) * 2) / 2, -10, 35);
    userAnchor.position.set(state.offX, baseSurfaceY + state.offY, state.offZ);
    syncOffsetControlsFromState();
    evaluateFit();
});

// ---- Load Simplified IP-Safe STL Box Models ----
const stlLoader = new STLLoader();

function loadSimplifiedBoxPart(url, holder, isLid) {
    stlLoader.load(url, (geometry) => {
        // Rotate CAD Z-up into Three.js Y-up
        geometry.rotateX(-Math.PI / 2);
        geometry.computeVertexNormals();

        const mesh = new THREE.Mesh(geometry, isLid ? lidSolidMat : baseSolidMat);
        const edgeGeo = new THREE.EdgesGeometry(geometry, 26);
        const edges = new THREE.LineSegments(edgeGeo, boxEdgeMat.clone());

        holder.add(mesh, edges);
        if (isLid) {
            lidMesh = mesh;
            lidEdges = edges;
        } else {
            baseMesh = mesh;
            baseEdges = edges;
        }
        applyBoxAppearance();
    });
}

loadSimplifiedBoxPart('./models-envelope/GK-E1960_Simplified_Base.stl', baseHolder, false);
loadSimplifiedBoxPart('./models-envelope/GK-E1960_Simplified_Lid.stl', lidHolder, true);

function applyBoxAppearance() {
    const theme = BOX_THEMES[state.boxColor];
    baseSolidMat.color.setHex(theme.baseColor);
    lidSolidMat.color.setHex(theme.lidColor);
    boxXrayMat.color.setHex(theme.xrayColor);

    const isXray = state.displayMode === 'xray';
    const isSection = state.displayMode === 'section';
    const clip = isSection ? [sectionPlane] : [];

    [baseSolidMat, lidSolidMat, boxXrayMat].forEach((m) => {
        m.clippingPlanes = clip;
        m.needsUpdate = true;
    });

    if (baseMesh) baseMesh.material = isXray ? boxXrayMat : baseSolidMat;
    if (lidMesh) lidMesh.material = isXray ? boxXrayMat : lidSolidMat;

    [baseEdges, lidEdges].forEach((ed) => {
        if (!ed) return;
        ed.material.color.setHex(theme.edgeColor);
        ed.material.opacity = isXray ? 0.58 : 0.32;
        ed.material.clippingPlanes = clip;
        ed.material.needsUpdate = true;
    });
}

// ---- Build / Rebuild User Test Object Geometry ----
function createDemoStlGeometry() {
    // Built-in demo stepped connector module (64 × 38 × 24 mm) if user clicks STL tab before choosing a file
    const body = new THREE.BoxGeometry(52, 22, 36, 6, 3, 4);
    body.translate(-4, 11, 0);
    const rj45 = new THREE.BoxGeometry(18, 14, 16, 3, 2, 2);
    rj45.translate(29, 9, 0);
    return BufferGeometryUtils.mergeGeometries([body, rj45]);
}

function normalizeUserGeometry(rawGeom, scaleFactor = 1) {
    const geom = rawGeom.clone();
    if (scaleFactor !== 1) {
        geom.scale(scaleFactor, scaleFactor, scaleFactor);
    }
    geom.computeBoundingBox();
    const bb = geom.boundingBox;
    const cx = (bb.min.x + bb.max.x) / 2;
    const cz = (bb.min.z + bb.max.z) / 2;
    const minY = bb.min.y;
    // Center horizontally at (0, 0), place bottom flat at local Y = 0
    geom.translate(-cx, -minY, -cz);
    geom.computeBoundingBox();
    geom.computeVertexNormals();
    return geom;
}

function rebuildUserObject() {
    if (userMesh) {
        userAnchor.remove(userMesh);
        userMesh.geometry.dispose();
        userMesh = null;
    }
    if (userEdges) {
        userAnchor.remove(userEdges);
        userEdges.geometry.dispose();
        userEdges = null;
    }

    let geom;
    if (state.shape === 'box') {
        geom = new THREE.BoxGeometry(state.len, state.hgt, state.wid, 10, 5, 10);
        geom.translate(0, state.hgt / 2, 0);
    } else if (state.shape === 'cylinder') {
        geom = new THREE.CylinderGeometry(state.dia / 2, state.dia / 2, state.hgt, 56, 4);
        geom.translate(0, state.hgt / 2, 0);
    } else {
        if (!state.rawStlGeom) {
            state.rawStlGeom = createDemoStlGeometry();
            document.getElementById('stl-filename').textContent = 'Демо-модуль с разъёмом (перетащите свой .STL)';
        }
        geom = normalizeUserGeometry(state.rawStlGeom, state.stlScale);
        const bb = geom.boundingBox;
        state.stlDims = {
            x: bb.max.x - bb.min.x,
            y: bb.max.y - bb.min.y,
            z: bb.max.z - bb.min.z,
        };
        document.getElementById('stl-dx').textContent = `${state.stlDims.x.toFixed(1)} мм`;
        document.getElementById('stl-dy').textContent = `${state.stlDims.z.toFixed(1)} мм`;
        document.getElementById('stl-dh').textContent = `${state.stlDims.y.toFixed(1)} мм`;
    }

    // Prepare vertex color buffer for exact per-vertex out-of-bounds highlighting
    const count = geom.attributes.position.count;
    geom.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3), 3));

    userMesh = new THREE.Mesh(geom, userMat);
    const edgeGeo = new THREE.EdgesGeometry(geom, 22);
    userEdges = new THREE.LineSegments(edgeGeo, userEdgeMat);

    userAnchor.add(userMesh, userEdges);
    updateAnchorTransform();
    evaluateFit();
}

function updateAnchorTransform() {
    const baseSurfaceY = state.zone === 'inside' ? BOX_SPECS.cavityFloorY : BOX_SPECS.assembledH;
    userAnchor.position.set(state.offX, baseSurfaceY + state.offY, state.offZ);
    userAnchor.rotation.y = THREE.MathUtils.degToRad(state.rot);
    userAnchor.updateMatrixWorld(true);
}

// ---- Exact Mathematical 3D Envelope Collision & Clearance Engine ----
const _v = new THREE.Vector3();

function evaluateFit() {
    if (!userMesh) return;
    userAnchor.updateMatrixWorld(true);

    const posAttr = userMesh.geometry.attributes.position;
    const colAttr = userMesh.geometry.attributes.color;
    const count = posAttr.count;

    let maxR = 0;
    let minY = Infinity;
    let maxY = -Infinity;
    let radialOutCount = 0;
    let floorOutCount = 0;
    let ceilOutCount = 0;

    const isInside = state.zone === 'inside';
    const limitR = isInside ? BOX_SPECS.cavityRadius : (BOX_SPECS.lidTopDia / 2);
    const hardTopR = BOX_SPECS.maxCamDia / 2; // 60 mm (Ø120 mm)
    const minAllowedY = isInside ? BOX_SPECS.cavityFloorY : BOX_SPECS.assembledH;
    const maxAllowedY = isInside ? BOX_SPECS.cavityCeilY : Infinity;

    // Temporary vertex flags
    const outFlags = new Uint8Array(count);

    for (let i = 0; i < count; i++) {
        _v.fromBufferAttribute(posAttr, i).applyMatrix4(userMesh.matrixWorld);
        const r = Math.hypot(_v.x, _v.z);
        if (r > maxR) maxR = r;
        if (_v.y < minY) minY = _v.y;
        if (_v.y > maxY) maxY = _v.y;

        let flag = 0;
        if (isInside) {
            if (r > limitR + 0.02) {
                flag = 2;
                radialOutCount++;
            }
            if (_v.y < minAllowedY - 0.02) {
                flag = 2;
                floorOutCount++;
            }
            if (_v.y > maxAllowedY + 0.02) {
                flag = 2;
                ceilOutCount++;
            }
        } else {
            if (r > hardTopR + 0.02 || _v.y < minAllowedY - 0.02) {
                flag = 2;
                if (r > hardTopR + 0.02) radialOutCount++;
                if (_v.y < minAllowedY - 0.02) floorOutCount++;
            } else if (r > limitR + 0.02) {
                flag = 1; // Overhangs Ø109 top plateau, within Ø120 limit
            }
        }
        outFlags[i] = flag;
    }

    const effDia = maxR * 2;
    let status = 'ok'; // 'ok' | 'warn' | 'err'
    let title = '';
    let detail = '';

    let radialMargin = 0;
    let vertMargin = 0;

    if (isInside) {
        radialMargin = BOX_SPECS.cavityRadius - maxR; // radial clearance per side
        const diaMargin = BOX_SPECS.cavityDia - effDia;
        const topClear = BOX_SPECS.cavityCeilY - maxY;
        const botClear = minY - BOX_SPECS.cavityFloorY;
        vertMargin = Math.min(topClear, botClear < -0.02 ? botClear : topClear);

        const hasCollision = radialOutCount > 0 || floorOutCount > 0 || ceilOutCount > 0;
        if (hasCollision) {
            status = 'err';
            const reasons = [];
            if (radialOutCount > 0) {
                reasons.push(`описанный диаметр Ø${effDia.toFixed(1)} мм больше полости Ø${BOX_SPECS.cavityDia} мм на ${(effDia - BOX_SPECS.cavityDia).toFixed(1)} мм`);
            }
            if (ceilOutCount > 0) {
                reasons.push(`упирается в крышку сверху (+${(maxY - BOX_SPECS.cavityCeilY).toFixed(1)} мм)`);
            }
            if (floorOutCount > 0) {
                reasons.push(`пересекает дно основания (${(BOX_SPECS.cavityFloorY - minY).toFixed(1)} мм)`);
            }
            title = 'Не помещается — выход за внутренний габарит';
            detail = `Коллизия: ${reasons.join(' · ')}. Красным подсвечены выступающие участки.`;
        } else if (radialMargin < 2.0 || topClear < 2.0) {
            status = 'warn';
            title = 'Помещается впритык (малый монтажный зазор)';
            detail = `Описанный Ø${effDia.toFixed(1)} мм из Ø99.0 мм (зазор до стенки ${radialMargin.toFixed(1)} мм, до крышки ${topClear.toFixed(1)} мм). Учитывайте радиус изгиба кабеля.`;
        } else {
            status = 'ok';
            title = 'Свободно помещается внутри коробки Suprlan LK';
            detail = `Описанный диаметр Ø${effDia.toFixed(1)} мм (запас ${diaMargin.toFixed(1)} мм по диаметру) · До крышки +${topClear.toFixed(1)} мм`;
        }

        // Update telemetry panel
        document.getElementById('tele-eff-dia').textContent = `Ø${effDia.toFixed(1)} мм`;
        document.getElementById('tele-radial-lbl').textContent = 'Зазор до стенки';
        setTeleVal('tele-radial-val', `${radialMargin >= 0 ? '+' : ''}${radialMargin.toFixed(1)} мм`, radialMargin < 0 ? 'err' : radialMargin < 2 ? 'warn' : 'ok');
        document.getElementById('tele-vert-lbl').textContent = 'Запас по высоте';
        setTeleVal('tele-vert-val', `${vertMargin >= 0 ? '+' : ''}${vertMargin.toFixed(1)} мм`, vertMargin < 0 ? 'err' : vertMargin < 2 ? 'warn' : 'ok');
    } else {
        // Top mounting on lid
        const overhang109 = maxR - BOX_SPECS.lidTopDia / 2;
        const margin120 = BOX_SPECS.maxCamDia / 2 - maxR;
        const botClear = minY - BOX_SPECS.assembledH;

        if (botClear < -0.05 || margin120 < -0.02) {
            status = 'err';
            title = botClear < -0.05
                ? 'Пересечение с верхней плоскостью крышки'
                : 'Основание превышает рекомендуемый габарит Ø120 мм';
            detail = margin120 < -0.02
                ? `Описанный диаметр Ø${effDia.toFixed(1)} мм больше паспортного максимума Ø120 мм (выступ ${overhang109.toFixed(1)} мм за край крышки).`
                : `Объект опущен ниже плоскости крышки на ${Math.abs(botClear).toFixed(1)} мм.`;
        } else if (overhang109 > 0.02) {
            status = 'warn';
            title = 'Совместимо со свесом (в пределах паспорта до Ø120 мм)';
            detail = `Описанный Ø${effDia.toFixed(1)} мм: выступает за верхний торец крышки Ø109 мм на ${overhang109.toFixed(1)} мм на сторону. Крепление штатное.`;
        } else {
            status = 'ok';
            title = 'Идеальная посадка на площадку крышки';
            detail = `Описанный Ø${effDia.toFixed(1)} мм полностью лежит внутри верхнего контура крышки Ø109 мм (запас ${Math.abs(overhang109).toFixed(1)} мм до края).`;
        }

        document.getElementById('tele-eff-dia').textContent = `Ø${effDia.toFixed(1)} мм`;
        document.getElementById('tele-radial-lbl').textContent = 'До края Ø109 мм';
        const edgeDelta = -overhang109;
        setTeleVal('tele-radial-val', `${edgeDelta >= 0 ? '+' : ''}${edgeDelta.toFixed(1)} мм`, margin120 < 0 ? 'err' : edgeDelta < 0 ? 'warn' : 'ok');
        document.getElementById('tele-vert-lbl').textContent = 'До лимита Ø120';
        setTeleVal('tele-vert-val', `${margin120 >= 0 ? '+' : ''}${margin120.toFixed(1)} мм`, margin120 < 0 ? 'err' : 'ok');
    }

    // Color vertices & edges based on collision status
    const baseCol = status === 'ok'
        ? new THREE.Color(0x10b981)
        : status === 'warn'
            ? new THREE.Color(0xf59e0b)
            : new THREE.Color(0x991b1b);
    const hotCol = new THREE.Color(0xff2a4b);
    const warnCol = new THREE.Color(0xfbbf24);

    for (let i = 0; i < count; i++) {
        const c = outFlags[i] === 2 ? hotCol : outFlags[i] === 1 ? warnCol : baseCol;
        colAttr.setXYZ(i, c.r, c.g, c.b);
    }
    colAttr.needsUpdate = true;

    userEdges.material.color.setHex(
        status === 'ok' ? 0x34d399 : status === 'warn' ? 0xfbbf24 : 0xff4d6d
    );

    // Tint cavity boundary cylinder to give unmistakable visual feedback
    const guideHex = status === 'ok' ? 0x10b981 : status === 'warn' ? 0xf59e0b : 0xef4444;
    cavFloorRing.material.color.setHex(guideHex);
    cavCeilRing.material.color.setHex(guideHex);
    cavGhostMat.color.setHex(guideHex);
    cavGhostMat.opacity = status === 'err' ? 0.13 : 0.045;

    // Update Verdict Banner UI
    const banner = document.getElementById('verdict-banner');
    banner.className = `verdict-banner status-${status}`;
    document.getElementById('verdict-icon').textContent = status === 'ok' ? '✓' : status === 'warn' ? '!' : '✕';
    document.getElementById('verdict-title').textContent = title;
    document.getElementById('verdict-detail').textContent = detail;
}

function setTeleVal(id, text, cls) {
    const el = document.getElementById(id);
    el.textContent = text;
    el.className = `tele-val ${cls}`;
}

// ---- UI Controls & Modern Web Guidance Slider Sync ----
function syncRangeCssVars(slider) {
    slider.style.setProperty('--attr-min', slider.min || 0);
    slider.style.setProperty('--attr-max', slider.max || 100);
    slider.style.setProperty('--control-value', slider.value);
    slider.setAttribute('aria-valuetext', `${slider.value}`);
}

document.querySelectorAll('input[type="range"]').forEach((sl) => {
    syncRangeCssVars(sl);
    sl.addEventListener('input', () => syncRangeCssVars(sl));
});

function bindDimPair(rangeId, numId, stateKey) {
    const rangeEl = document.getElementById(rangeId);
    const numEl = document.getElementById(numId);

    rangeEl.addEventListener('input', () => {
        const v = parseFloat(rangeEl.value);
        state[stateKey] = v;
        numEl.value = v;
        clearActivePresetChip();
        rebuildUserObject();
    });

    numEl.addEventListener('input', () => {
        const v = parseFloat(numEl.value);
        if (!Number.isFinite(v) || v < 1) return;
        state[stateKey] = THREE.MathUtils.clamp(v, 1, 220);
        rangeEl.value = THREE.MathUtils.clamp(v, parseFloat(rangeEl.min), parseFloat(rangeEl.max));
        syncRangeCssVars(rangeEl);
        clearActivePresetChip();
        rebuildUserObject();
    });
}

bindDimPair('inp-len', 'num-len', 'len');
bindDimPair('inp-wid', 'num-wid', 'wid');
bindDimPair('inp-dia', 'num-dia', 'dia');
bindDimPair('inp-hgt', 'num-hgt', 'hgt');

function bindOffsetSlider(rangeId, lblId, stateKey, unit = ' мм') {
    const rangeEl = document.getElementById(rangeId);
    const lblEl = document.getElementById(lblId);
    rangeEl.addEventListener('input', () => {
        const v = parseFloat(rangeEl.value);
        state[stateKey] = v;
        lblEl.textContent = unit === '°' ? `${v.toFixed(0)}°` : `${v.toFixed(1)}${unit}`;
        updateAnchorTransform();
        evaluateFit();
    });
}

bindOffsetSlider('inp-offx', 'lbl-offx', 'offX');
bindOffsetSlider('inp-offz', 'lbl-offz', 'offZ');
bindOffsetSlider('inp-offy', 'lbl-offy', 'offY');
bindOffsetSlider('inp-rot', 'lbl-rot', 'rot', '°');

function syncOffsetControlsFromState() {
    const pairs = [
        ['inp-offx', 'lbl-offx', state.offX, `${state.offX.toFixed(1)} мм`],
        ['inp-offz', 'lbl-offz', state.offZ, `${state.offZ.toFixed(1)} мм`],
        ['inp-offy', 'lbl-offy', state.offY, `${state.offY.toFixed(1)} мм`],
        ['inp-rot', 'lbl-rot', state.rot, `${state.rot.toFixed(0)}°`],
    ];
    for (const [rId, lId, val, txt] of pairs) {
        const r = document.getElementById(rId);
        r.value = val;
        syncRangeCssVars(r);
        document.getElementById(lId).textContent = txt;
    }
}

function syncAllInputsFromState() {
    for (const [rId, nId, key] of [
        ['inp-len', 'num-len', 'len'],
        ['inp-wid', 'num-wid', 'wid'],
        ['inp-dia', 'num-dia', 'dia'],
        ['inp-hgt', 'num-hgt', 'hgt'],
    ]) {
        const r = document.getElementById(rId);
        const n = document.getElementById(nId);
        r.value = state[key];
        n.value = state[key];
        syncRangeCssVars(r);
    }
    syncOffsetControlsFromState();
}

document.getElementById('btn-center-obj').addEventListener('click', (e) => {
    e.preventDefault();
    state.offX = 0;
    state.offZ = 0;
    state.offY = 0;
    state.rot = 0;
    syncOffsetControlsFromState();
    updateAnchorTransform();
    evaluateFit();
});

// Zone Tabs (Inside vs Top)
function setZone(zone) {
    state.zone = zone;
    document.querySelectorAll('.zone-tab').forEach((btn) => {
        const active = btn.dataset.zone === zone;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-selected', String(active));
    });
    insideGuides.visible = zone === 'inside';
    topGuides.visible = zone === 'top';

    // Helpful automatic camera & display adjustment when testing top vs inside
    if (zone === 'top' && state.displayMode === 'section') {
        setDisplayMode('solid');
    } else if (zone === 'inside' && state.displayMode === 'solid' && !state.lidOpen) {
        setDisplayMode('xray');
    }
    updateAnchorTransform();
    evaluateFit();
}

document.querySelectorAll('.zone-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
        clearActivePresetChip();
        setZone(btn.dataset.zone);
    });
});

// Shape Tabs (Box | Cylinder | Custom STL)
function setShape(shape) {
    state.shape = shape;
    document.querySelectorAll('.shape-tab').forEach((btn) => {
        const active = btn.dataset.shape === shape;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-selected', String(active));
    });

    document.getElementById('ctrl-box-dims').classList.toggle('hidden', shape !== 'box');
    document.getElementById('ctrl-cyl-dims').classList.toggle('hidden', shape !== 'cylinder');
    document.getElementById('ctrl-height-dim').classList.toggle('hidden', shape === 'stl');
    document.getElementById('stl-upload-panel').classList.toggle('hidden', shape !== 'stl');
    document.getElementById('stl-measured-box').classList.toggle('hidden', shape !== 'stl');

    rebuildUserObject();
}

document.querySelectorAll('.shape-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
        clearActivePresetChip();
        setShape(btn.dataset.shape);
    });
});

// Presets
function clearActivePresetChip() {
    document.querySelectorAll('.chip').forEach((c) => c.classList.remove('active'));
}

document.querySelectorAll('.chip').forEach((chip) => {
    chip.addEventListener('click', () => {
        const p = PRESETS[chip.dataset.preset];
        if (!p) return;
        clearActivePresetChip();
        chip.classList.add('active');
        Object.assign(state, p);
        syncAllInputsFromState();
        setZone(p.zone);
        setShape(p.shape);
    });
});

// STL File Upload & Drag-and-Drop (100% Local Browser Parsing)
function handleStlFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
        try {
            const geom = stlLoader.parse(ev.target.result);
            // Default CAD STL is Z-up -> convert once to Three.js Y-up
            geom.rotateX(-Math.PI / 2);
            state.rawStlGeom = geom;
            document.getElementById('stl-filename').textContent = `Загружен: ${file.name}`;
            state.offX = 0;
            state.offZ = 0;
            state.offY = 0;
            syncOffsetControlsFromState();
            setShape('stl');
        } catch (err) {
            document.getElementById('stl-filename').textContent = 'Ошибка чтения STL — проверьте формат файла';
            console.error(err);
        }
    };
    reader.readAsArrayBuffer(file);
}

const stlInput = document.getElementById('stl-file-input');
const stlDropzone = document.getElementById('stl-dropzone');

stlInput.addEventListener('change', (e) => handleStlFile(e.target.files[0]));
stlDropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    stlDropzone.classList.add('dragover');
});
stlDropzone.addEventListener('dragleave', () => stlDropzone.classList.remove('dragover'));
stlDropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    stlDropzone.classList.remove('dragover');
    if (e.dataTransfer.files.length) handleStlFile(e.dataTransfer.files[0]);
});

document.querySelectorAll('[data-stlscale]').forEach((btn) => {
    btn.addEventListener('click', () => {
        document.querySelectorAll('[data-stlscale]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.stlScale = parseFloat(btn.dataset.stlscale);
        if (state.shape === 'stl') rebuildUserObject();
    });
});

document.getElementById('btn-stl-rotx').addEventListener('click', () => {
    if (!state.rawStlGeom) return;
    state.rawStlGeom.rotateX(Math.PI / 2);
    rebuildUserObject();
});

document.getElementById('btn-stl-rotz').addEventListener('click', () => {
    if (!state.rawStlGeom) return;
    state.rawStlGeom.rotateZ(Math.PI / 2);
    rebuildUserObject();
});

// ---- CAD Dock Controls ----
function setDisplayMode(mode) {
    state.displayMode = mode;
    document.querySelectorAll('[data-display]').forEach((b) => {
        b.classList.toggle('active', b.dataset.display === mode);
    });
    applyBoxAppearance();
}

document.querySelectorAll('[data-display]').forEach((btn) => {
    btn.addEventListener('click', () => setDisplayMode(btn.dataset.display));
});

document.querySelectorAll('[data-boxcolor]').forEach((btn) => {
    btn.addEventListener('click', () => {
        state.boxColor = btn.dataset.boxcolor;
        document.querySelectorAll('[data-boxcolor]').forEach((b) => b.classList.toggle('active', b === btn));
        applyBoxAppearance();
    });
});

const btnDims = document.getElementById('toggle-dims');
btnDims.addEventListener('click', () => {
    state.showDims = !state.showDims;
    btnDims.classList.toggle('active', state.showDims);
    btnDims.setAttribute('aria-pressed', String(state.showDims));
    cadDimLinesGroup.visible = state.showDims;
    dimOverlay.classList.toggle('hidden', !state.showDims);
});

const btnLidOpen = document.getElementById('toggle-lid-open');
btnLidOpen.addEventListener('click', () => {
    state.lidOpen = !state.lidOpen;
    btnLidOpen.classList.toggle('active', state.lidOpen);
    btnLidOpen.setAttribute('aria-pressed', String(state.lidOpen));
});

const btnGizmo = document.getElementById('toggle-gizmo');
btnGizmo.addEventListener('click', () => {
    state.gizmoEnabled = !state.gizmoEnabled;
    btnGizmo.classList.toggle('active', state.gizmoEnabled);
    btnGizmo.setAttribute('aria-pressed', String(state.gizmoEnabled));
    transformControls.visible = state.gizmoEnabled;
    transformControls.enabled = state.gizmoEnabled;
});

// Camera Presets
let camAnim = null;
document.querySelectorAll('[data-cam]').forEach((btn) => {
    btn.addEventListener('click', () => {
        const preset = btn.dataset.cam;
        const target = new THREE.Vector3(0, 25, 0);
        let dest = new THREE.Vector3(145, 120, 165);
        if (preset === 'front') dest = new THREE.Vector3(0, 26, 220);
        if (preset === 'top') dest = new THREE.Vector3(0, 240, 0.2);
        camAnim = {
            startPos: camera.position.clone(),
            endPos: dest,
            startTgt: orbit.target.clone(),
            endTgt: target,
            t: 0,
        };
    });
});

// ---- Modals (Native <dialog> with Backdrop Light Dismiss) ----
function openDialog(id) {
    const dlg = document.getElementById(id);
    if (dlg && typeof dlg.showModal === 'function') dlg.showModal();
}

document.getElementById('btn-open-downloads').addEventListener('click', () => openDialog('dlg-downloads'));
document.getElementById('btn-cta-step').addEventListener('click', () => openDialog('dlg-downloads'));

document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => document.getElementById(btn.dataset.close)?.close());
});

document.querySelectorAll('.lk-dialog').forEach((dlg) => {
    dlg.addEventListener('click', (e) => {
        if (e.target === dlg) dlg.close();
    });
});

// ---- Resize & Render Loop ----
function onResize() {
    const w = canvasWrap.clientWidth;
    const h = canvasWrap.clientHeight;
    if (w === 0 || h === 0) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
}

window.addEventListener('resize', onResize);
new ResizeObserver(onResize).observe(canvasWrap);

const _proj = new THREE.Vector3();

function updateDimensionLabels() {
    if (!state.showDims) return;
    const w = canvasWrap.clientWidth;
    const h = canvasWrap.clientHeight;

    for (const item of dimElements) {
        _proj.copy(item.pos()).project(camera);
        if (_proj.z > 1) {
            item.el.style.display = 'none';
            continue;
        }
        const x = (_proj.x * 0.5 + 0.5) * w;
        const y = (-_proj.y * 0.5 + 0.5) * h;
        item.el.style.display = 'flex';
        item.el.style.left = `${x}px`;
        item.el.style.top = `${y}px`;
        item.txtEl.textContent = item.text();
    }
}

function animate() {
    requestAnimationFrame(animate);

    // Smooth lid lift animation
    const targetLidY = BOX_SPECS.lidZOffset + (state.lidOpen ? BOX_SPECS.lidOpenLift : 0);
    lidHolder.position.y += (targetLidY - lidHolder.position.y) * 0.14;

    // Smooth camera preset transition
    if (camAnim) {
        camAnim.t = Math.min(1, camAnim.t + 0.07);
        const ease = 1 - Math.pow(1 - camAnim.t, 3);
        camera.position.lerpVectors(camAnim.startPos, camAnim.endPos, ease);
        orbit.target.lerpVectors(camAnim.startTgt, camAnim.endTgt, ease);
        if (camAnim.t >= 1) camAnim = null;
    }

    orbit.update();
    renderer.render(scene, camera);
    updateDimensionLabels();
}

// Initial boot
onResize();
syncAllInputsFromState();
rebuildUserObject();
animate();
