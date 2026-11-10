import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

/* ============================================
   Suprlan LK — 3D Scroll Animation v7
   Instant LOD0 preview + async 50KB CAD meshes
   ============================================ */

let lidMesh, baseMesh;
let lidAssembledY = 0;
let lidSeparatedY = 0;

// ---- User-tuned values (from debug panel) ----
const LID_OFFSET = -21.5;
const LID_ROT = THREE.MathUtils.degToRad(-180);
const BASE_ROT = THREE.MathUtils.degToRad(-48);
const SEPARATION = 55;
const BAYONET_ANGLE = THREE.MathUtils.degToRad(25);
const TILT_ANGLE = THREE.MathUtils.degToRad(21);

// ---- Color presets ----
const COLORS = {
    white: { lid: 0xf5f0e8, base: 0xe8e4dc },
    black: { lid: 0x2a2a32, base: 0x1e1e26 },
};
let currentColor = 'white';

let camStartPos, camSidePos, camTarget;

function hideLoader() {
    const loaderEl = document.getElementById('loader');
    if (loaderEl) {
        loaderEl.style.opacity = '0';
        setTimeout(() => loaderEl.remove(), 300);
    }
}

// ---- Scene ----
const container = document.getElementById('three-container');
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 5000);
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });

renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setClearColor(0x0a0a0f, 1);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.2;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.VSMShadowMap;
container.appendChild(renderer.domElement);

// ---- Environment ----
const pmremGenerator = new THREE.PMREMGenerator(renderer);
const envScene = new THREE.Scene();
const envGeo = new THREE.SphereGeometry(100, 32, 32);
envScene.add(new THREE.Mesh(envGeo, new THREE.MeshBasicMaterial({ color: 0x222233, side: THREE.BackSide })));
envScene.add(new THREE.AmbientLight(0xffffff, 0.5));
const envPt = new THREE.PointLight(0x8899cc, 1.5, 200);
envPt.position.set(0, 80, 0);
envScene.add(envPt);
scene.environment = pmremGenerator.fromScene(envScene, 0.04).texture;
pmremGenerator.dispose();

// ---- Lights ----
scene.add(new THREE.AmbientLight(0xffffff, 0.6));

const mainLight = new THREE.DirectionalLight(0xffffff, 1.5);
mainLight.position.set(150, 200, 250);
mainLight.castShadow = true;
mainLight.shadow.mapSize.set(2048, 2048);
mainLight.shadow.camera.near = 10;
mainLight.shadow.camera.far = 800;
mainLight.shadow.camera.left = -150;
mainLight.shadow.camera.right = 150;
mainLight.shadow.camera.top = 150;
mainLight.shadow.camera.bottom = -150;
mainLight.shadow.bias = -0.001;
mainLight.shadow.radius = 6;
scene.add(mainLight);

const fillLight = new THREE.DirectionalLight(0x8899bb, 0.5);
fillLight.position.set(-120, 80, -100);
scene.add(fillLight);

const backLight = new THREE.DirectionalLight(0xff6666, 0.3);
backLight.position.set(0, -60, -200);
scene.add(backLight);

const accentLight = new THREE.PointLight(0xe63946, 0.3, 400);
accentLight.position.set(60, 30, 120);
scene.add(accentLight);

// ---- Materials (ABS Plastic) ----
const lidMat = new THREE.MeshPhysicalMaterial({
    color: COLORS.white.lid,
    roughness: 0.45,
    metalness: 0.0,
    clearcoat: 0.3,
    clearcoatRoughness: 0.4,
    reflectivity: 0.5,
    envMapIntensity: 0.8,
});

const baseMat = new THREE.MeshPhysicalMaterial({
    color: COLORS.white.base,
    roughness: 0.4,
    metalness: 0.0,
    clearcoat: 0.4,
    clearcoatRoughness: 0.35,
    reflectivity: 0.6,
    envMapIntensity: 1.0,
});

// ---- Model ----
const modelGroup = new THREE.Group();
scene.add(modelGroup);

// ---- Controls ----
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.05;
controls.enableZoom = false;
controls.enablePan = false;
controls.enableRotate = false;

// ---- Instant Procedural LOD0 Geometry (0ms fallback before CAD upgrade) ----
function createProceduralLidGeo() {
    // 115mm diameter (R=57.5), height 41.5mm (y from -20.75 to +20.75)
    const pts = [
        new THREE.Vector2(54.5, -20.75),
        new THREE.Vector2(57.5, -20.75),
        new THREE.Vector2(57.5, -13.0),
        new THREE.Vector2(55.5, -12.0),
        new THREE.Vector2(54.8, 16.5),
        new THREE.Vector2(52.0, 19.5),
        new THREE.Vector2(48.0, 20.75),
        new THREE.Vector2(0.0, 20.75),
        new THREE.Vector2(0.0, 18.0),
        new THREE.Vector2(47.0, 18.0),
        new THREE.Vector2(51.8, 16.0),
        new THREE.Vector2(52.5, -12.0),
        new THREE.Vector2(54.5, -13.0),
        new THREE.Vector2(54.5, -20.75),
    ];
    const geo = new THREE.LatheGeometry(pts, 64);
    geo.computeVertexNormals();
    return geo;
}

function createProceduralBaseGeo() {
    // 115mm diameter (R=57.5), height 30.5mm (y from -15.25 to +15.25)
    const pts = [
        new THREE.Vector2(10.0, -15.25),
        new THREE.Vector2(57.5, -15.25),
        new THREE.Vector2(57.5, -6.0),
        new THREE.Vector2(50.5, -5.0),
        new THREE.Vector2(50.5, 15.25),
        new THREE.Vector2(47.5, 15.25),
        new THREE.Vector2(47.5, -11.5),
        new THREE.Vector2(10.0, -11.5),
        new THREE.Vector2(10.0, -15.25),
    ];
    const geo = new THREE.LatheGeometry(pts, 64);
    geo.computeVertexNormals();
    return geo;
}

// ---- Fast Indexed-to-Creased-Normals Decoder for CAD Meshes ----
async function decodePackedGeo(b64) {
    const binStr = atob(b64);
    const gzBytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) gzBytes[i] = binStr.charCodeAt(i);
    const ds = new DecompressionStream('gzip');
    const writer = ds.writable.getWriter();
    writer.write(gzBytes);
    writer.close();
    const buf = await new Response(ds.readable).arrayBuffer();
    const view = new DataView(buf);
    const vCount = view.getUint32(0, true);
    const iCount = view.getUint32(4, true);
    const scale = view.getFloat32(8, true);
    const dPos = new Int16Array(buf, 12, vCount * 3);
    const dIdx = new Int16Array(buf, 12 + vCount * 6, iCount);

    const positions = new Float32Array(vCount * 3);
    const invScale = 1 / scale;
    for (let ch = 0; ch < 3; ch++) {
        let acc = 0;
        const off = ch * vCount;
        for (let v = 0; v < vCount; v++) {
            acc = ((acc + dPos[off + v]) << 16) >> 16;
            positions[v * 3 + ch] = acc * invScale;
        }
    }
    const indices = new Uint16Array(iCount);
    let accI = 0;
    for (let i = 0; i < iCount; i++) {
        accI = (accI + dIdx[i]) & 0xffff;
        indices[i] = accI;
    }

    // Compute creased normals (~28 deg threshold) so sharp edges stay crisp and cylinders stay smooth
    const triCount = (iCount / 3) | 0;
    const fNorms = new Float32Array(triCount * 3);
    const head = new Int32Array(vCount).fill(-1);
    const next = new Int32Array(iCount);

    for (let t = 0; t < triCount; t++) {
        const i3 = t * 3;
        const i0 = indices[i3], i1 = indices[i3 + 1], i2 = indices[i3 + 2];
        const p0x = positions[i0 * 3], p0y = positions[i0 * 3 + 1], p0z = positions[i0 * 3 + 2];
        const ux = positions[i1 * 3] - p0x, uy = positions[i1 * 3 + 1] - p0y, uz = positions[i1 * 3 + 2] - p0z;
        const vx = positions[i2 * 3] - p0x, vy = positions[i2 * 3 + 1] - p0y, vz = positions[i2 * 3 + 2] - p0z;
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const len = Math.hypot(nx, ny, nz) || 1;
        fNorms[i3] = nx / len;
        fNorms[i3 + 1] = ny / len;
        fNorms[i3 + 2] = nz / len;
    }

    for (let c = 0; c < iCount; c++) {
        const vi = indices[c];
        next[c] = head[vi];
        head[vi] = c;
    }

    const outPos = new Float32Array(iCount * 3);
    const outNorm = new Float32Array(iCount * 3);
    const cosThresh = 0.88;
    for (let c = 0; c < iCount; c++) {
        const vi = indices[c];
        const c3 = c * 3, v3 = vi * 3;
        outPos[c3] = positions[v3];
        outPos[c3 + 1] = positions[v3 + 1];
        outPos[c3 + 2] = positions[v3 + 2];
        const t3 = ((c / 3) | 0) * 3;
        const fnx = fNorms[t3], fny = fNorms[t3 + 1], fnz = fNorms[t3 + 2];
        let sx = 0, sy = 0, sz = 0;
        for (let cur = head[vi]; cur !== -1; cur = next[cur]) {
            const ot3 = ((cur / 3) | 0) * 3;
            const onx = fNorms[ot3], ony = fNorms[ot3 + 1], onz = fNorms[ot3 + 2];
            if (fnx * onx + fny * ony + fnz * onz >= cosThresh) {
                sx += onx;
                sy += ony;
                sz += onz;
            }
        }
        const len = Math.hypot(sx, sy, sz) || 1;
        outNorm[c3] = sx / len;
        outNorm[c3 + 1] = sy / len;
        outNorm[c3 + 2] = sz / len;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(outNorm, 3));
    geo.computeBoundingBox();
    return geo;
}

function initSceneWithProcedural() {
    lidMesh = new THREE.Mesh(createProceduralLidGeo(), lidMat);
    lidMesh.castShadow = true;
    lidMesh.receiveShadow = true;
    modelGroup.add(lidMesh);

    baseMesh = new THREE.Mesh(createProceduralBaseGeo(), baseMat);
    baseMesh.castShadow = true;
    baseMesh.receiveShadow = true;
    modelGroup.add(baseMesh);

    const lidH = 41.5;
    const baseH = 30.5;
    const span = 115.0;

    baseMesh.position.y = 0;

    // Ground shadow
    const ground = new THREE.Mesh(
        new THREE.PlaneGeometry(500, 500),
        new THREE.ShadowMaterial({ opacity: 0.2 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -(baseH / 2) - 2;
    ground.receiveShadow = true;
    modelGroup.add(ground);

    // Position
    lidAssembledY = baseH / 2 + lidH / 2 + LID_OFFSET;
    lidSeparatedY = lidAssembledY + SEPARATION;
    lidMesh.position.y = lidAssembledY;
    lidMesh.rotation.y = BAYONET_ANGLE + LID_ROT;
    baseMesh.rotation.y = BASE_ROT;

    // Camera
    camTarget = new THREE.Vector3(0, lidAssembledY * 0.4, 0);
    camStartPos = new THREE.Vector3(span * 0.3, span * 1.8, span * 1.2);
    camSidePos = new THREE.Vector3(0, span * 0.6, span * 2.2);

    camera.position.copy(camStartPos);
    camera.lookAt(camTarget);
    controls.target.copy(camTarget);
    controls.update();

    hideLoader();
    setupScrollAnimation();
    setupColorSwitcher();
}

// 1. Render immediately with procedural geometry (0ms wait)
initSceneWithProcedural();

// 2. Upgrade in-place to high-detail CAD geometry as soon as chunks arrive
import('./model-lid.js?v=3')
    .then(m => decodePackedGeo(m.MODEL_B64))
    .then(geo => {
        if (lidMesh) {
            lidMesh.geometry.dispose();
            lidMesh.geometry = geo;
        }
    })
    .catch(err => console.warn('Lid CAD upgrade warning:', err));

import('./model-base.js?v=3')
    .then(m => decodePackedGeo(m.MODEL_B64))
    .then(geo => {
        if (baseMesh) {
            baseMesh.geometry.dispose();
            baseMesh.geometry = geo;
        }
    })
    .catch(err => console.warn('Base CAD upgrade warning:', err));

// ---- Scroll Animation ----
function setupScrollAnimation() {
    if (typeof gsap === 'undefined' || typeof ScrollTrigger === 'undefined') return;
    gsap.registerPlugin(ScrollTrigger);

    const modelSection = document.getElementById('model-section');
    const progBar = document.getElementById('progress-bar');
    const progFill = document.getElementById('progress-fill');

    ScrollTrigger.create({
        trigger: modelSection,
        start: 'top top',
        end: 'bottom bottom',
        scrub: 1,
        onUpdate(self) {
            const p = self.progress;
            if (!lidMesh || !baseMesh) return;

            // --- Camera (0% → 20%) ---
            if (p <= 0.2) {
                const t = p / 0.2;
                const s = t * t * (3 - 2 * t);
                camera.position.lerpVectors(camStartPos, camSidePos, s);
                camera.lookAt(camTarget);

                lidMesh.position.y = lidAssembledY;
                lidMesh.rotation.y = BAYONET_ANGLE + LID_ROT;
                lidMesh.rotation.x = 0;
                baseMesh.rotation.y = BASE_ROT;
                baseMesh.rotation.x = 0;
            }

            // --- Bayonet (20% → 40%) ---
            if (p > 0.2 && p <= 0.4) {
                camera.position.copy(camSidePos);
                camera.lookAt(camTarget);
                const r = (p - 0.2) / 0.2;
                lidMesh.rotation.y = THREE.MathUtils.lerp(BAYONET_ANGLE + LID_ROT, LID_ROT, r);
                lidMesh.position.y = lidAssembledY;
                lidMesh.rotation.x = 0;
                baseMesh.rotation.y = BASE_ROT;
                baseMesh.rotation.x = 0;
            }

            // --- Lift (40% → 75%) ---
            if (p > 0.4 && p <= 0.75) {
                camera.position.copy(camSidePos);
                camera.lookAt(camTarget);
                const l = (p - 0.4) / 0.35;
                lidMesh.rotation.y = LID_ROT;
                lidMesh.position.y = THREE.MathUtils.lerp(lidAssembledY, lidSeparatedY, l);
            }

            // --- Keep separated ---
            if (p > 0.75) {
                camera.position.copy(camSidePos);
                camera.lookAt(camTarget);
                lidMesh.rotation.y = LID_ROT;
                lidMesh.position.y = lidSeparatedY;
            }

            // --- Tilt (55% → 85%) ---
            if (p <= 0.55) {
                lidMesh.rotation.x = 0;
                baseMesh.rotation.x = 0;
            } else if (p <= 0.85) {
                const tp = (p - 0.55) / 0.3;
                lidMesh.rotation.x = THREE.MathUtils.lerp(0, -TILT_ANGLE, tp);
                baseMesh.rotation.x = THREE.MathUtils.lerp(0, TILT_ANGLE * 0.5, tp);
            } else {
                lidMesh.rotation.x = -TILT_ANGLE;
                baseMesh.rotation.x = TILT_ANGLE * 0.5;
            }

            // Progress
            if (progFill) progFill.style.width = (p * 100) + '%';
        },
        onEnter() { progBar?.classList.add('visible'); controls.enableRotate = false; },
        onLeave() { progBar?.classList.remove('visible'); controls.enableRotate = true; },
        onEnterBack() { progBar?.classList.add('visible'); controls.enableRotate = false; },
        onLeaveBack() { progBar?.classList.remove('visible'); controls.enableRotate = true; },
    });

    // Scroll-through info cards — animate each when it enters viewport
    document.querySelectorAll('.scroll-card-inner').forEach((card) => {
        gsap.fromTo(card,
            { opacity: 0, y: 50 },
            {
                opacity: 1, y: 0, duration: 0.8,
                scrollTrigger: {
                    trigger: card,
                    start: 'top 85%',
                    end: 'top 30%',
                    toggleActions: 'play reverse play reverse',
                },
            }
        );
    });

    // Feature cards
    document.querySelectorAll('.feature-card').forEach((card, i) => {
        gsap.from(card, {
            scrollTrigger: { trigger: card, start: 'top 85%', toggleActions: 'play none none reverse' },
            y: 60, opacity: 0, duration: 0.6, delay: i * 0.1,
        });
    });

    // Spec rows
    document.querySelectorAll('.specs-table tr').forEach((row, i) => {
        gsap.from(row, {
            scrollTrigger: { trigger: row, start: 'top 90%', toggleActions: 'play none none reverse' },
            x: -30, opacity: 0, duration: 0.4, delay: i * 0.08,
        });
    });

    // Cert cards
    document.querySelectorAll('.cert-card').forEach((card, i) => {
        gsap.from(card, {
            scrollTrigger: { trigger: card, start: 'top 85%', toggleActions: 'play none none reverse' },
            y: 40, opacity: 0, duration: 0.5, delay: i * 0.15,
        });
    });
}

// ---- Color Switcher ----
function setupColorSwitcher() {
    document.querySelectorAll('.color-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const color = btn.dataset.color;
            if (color === currentColor) return;
            currentColor = color;

            // Update materials
            const preset = COLORS[color];
            if (typeof gsap !== 'undefined') {
                gsap.to(lidMat.color, { r: new THREE.Color(preset.lid).r, g: new THREE.Color(preset.lid).g, b: new THREE.Color(preset.lid).b, duration: 0.6 });
                gsap.to(baseMat.color, { r: new THREE.Color(preset.base).r, g: new THREE.Color(preset.base).g, b: new THREE.Color(preset.base).b, duration: 0.6 });
            } else {
                lidMat.color.setHex(preset.lid);
                baseMat.color.setHex(preset.base);
            }

            // Update buttons
            document.querySelectorAll('.color-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
        });
    });
}

// ---- Render ----
function animate() {
    requestAnimationFrame(animate);
    controls.update();
    renderer.render(scene, camera);
}
animate();

// ---- Resize ----
window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
});
