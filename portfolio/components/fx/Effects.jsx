'use client'

/*
 * Interactive effects for the portfolio. Each one is self-contained and only
 * animates while its section is on screen, so they never all run at once.
 */
import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { gsap } from '@/lib/gsap'
import styles from '@/styles/fx.module.css'

const isTouch = () =>
  typeof window !== 'undefined' && window.matchMedia('(hover: none)').matches

/* The page scrolls inside <main> and many sections are position:sticky, so
 * IntersectionObserver can't tell when they're really showing. Track the
 * section's natural position (recorded at load, as a multiple of the
 * viewport height) against <main>'s scroll instead. */
export function useActive(ref, onChange) {
  const cb = useRef(onChange)
  cb.current = onChange
  useEffect(() => {
    const el = ref.current
    const main = document.querySelector('main')
    if (!el || !main) return
    const vh0 = window.innerHeight
    const top = (el.getBoundingClientRect().top + main.scrollTop) / vh0
    const h = el.offsetHeight / vh0
    let last = null
    const check = () => {
      const vh = window.innerHeight
      const y = main.scrollTop / vh
      const active = y > top - 1 && y < top + h
      const progress = Math.min(1, Math.max(0, (y - (top - 1)) / (h)))
      if (active !== last) { last = active }
      cb.current && cb.current(active, progress)
    }
    main.addEventListener('scroll', check, { passive: true })
    window.addEventListener('resize', check)
    check()
    return () => {
      main.removeEventListener('scroll', check)
      window.removeEventListener('resize', check)
    }
  }, [ref])
}

/* ── 1. Glass shatter ──────────────────────────────────────────────────── */
export function shatter(el, cx, cy) {
  const W = window.innerWidth, H = window.innerHeight
  const rays = 14, rings = [0.18, 0.55, 1.6]
  const angles = Array.from({ length: rays }, (_, i) =>
    (i / rays) * Math.PI * 2 + (Math.random() - 0.5) * 0.35)
  const pt = (a, r) => {
    const R = r * Math.max(W, H) * (0.85 + Math.random() * 0.3)
    return [cx + Math.cos(a) * R, cy + Math.sin(a) * R]
  }
  const grid = rings.map(r => angles.map(a => pt(a, r)))
  const polys = []
  for (let i = 0; i < rays; i++) {
    const j = (i + 1) % rays
    polys.push([[cx, cy], grid[0][i], grid[0][j]])
    for (let k = 0; k < rings.length - 1; k++)
      polys.push([grid[k][i], grid[k + 1][i], grid[k + 1][j], grid[k][j]])
  }
  const layer = document.createElement('div')
  layer.className = styles.shatterLayer
  document.body.appendChild(layer)
  polys.forEach(poly => {
    const shard = document.createElement('div')
    shard.className = styles.shard
    shard.style.clipPath = `polygon(${poly.map(([x, y]) => `${x}px ${y}px`).join(',')})`
    const copy = el.cloneNode(true)
    copy.removeAttribute('id')
    copy.style.pointerEvents = 'none'
    shard.appendChild(copy)
    layer.appendChild(shard)
    const mx = poly.reduce((s, p) => s + p[0], 0) / poly.length
    const my = poly.reduce((s, p) => s + p[1], 0) / poly.length
    const dx = mx - cx, dy = my - cy, d = Math.hypot(dx, dy) || 1
    shard.style.transformOrigin = `${mx}px ${my}px`
    gsap.to(shard, {
      x: (dx / d) * (120 + Math.random() * 260),
      y: (dy / d) * (120 + Math.random() * 200) + H * (0.5 + Math.random() * 0.6),
      rotation: (Math.random() - 0.5) * 120,
      rotationX: (Math.random() - 0.5) * 140,
      rotationY: (Math.random() - 0.5) * 140,
      opacity: 0,
      duration: 1.1 + Math.random() * 0.5,
      delay: (d / Math.max(W, H)) * 0.25,
      ease: 'power2.in',
    })
  })
  // Bright crack flash at the impact point
  const flash = document.createElement('div')
  flash.className = styles.shatterFlash
  flash.style.left = `${cx}px`; flash.style.top = `${cy}px`
  layer.appendChild(flash)
  gsap.fromTo(flash, { scale: 0.2, opacity: 1 }, { scale: 3, opacity: 0, duration: 0.5, ease: 'power2.out' })
  setTimeout(() => layer.remove(), 1900)
}

/* ── shared three.js image plane ───────────────────────────────────────── */
function makeGL(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
  return renderer
}
const coverUV = `
  vec2 cover(vec2 uv, vec2 plane, vec2 img) {
    float rp = plane.x / plane.y, ri = img.x / img.y;
    vec2 s = rp > ri ? vec2(1.0, ri / rp) : vec2(rp / ri, 1.0);
    return (uv - 0.5) * s + 0.5;
  }`

/* ── 2. Silk page (hero photo hangs like cloth, cursor pulls it) ──────── */
export function SilkImage({ src, sectionRef }) {
  const canvasRef = useRef(null)
  const state = useRef({ active: true })
  useActive(sectionRef, a => { state.current.active = a })

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const renderer = makeGL(canvas)
    const scene = new THREE.Scene()
    const camera = new THREE.OrthographicCamera(-0.5, 0.5, 0.5, -0.5, -10, 10)
    const uniforms = {
      uTex: { value: null }, uTime: { value: 0 },
      uMouse: { value: new THREE.Vector2(0.5, 0.5) }, uPull: { value: 0 },
      uPlane: { value: new THREE.Vector2(1, 1) }, uImg: { value: new THREE.Vector2(1, 1) },
    }
    const mat = new THREE.ShaderMaterial({
      uniforms, transparent: true,
      vertexShader: `
        uniform float uTime; uniform vec2 uMouse; uniform float uPull;
        varying vec2 vUv; varying float vShade;
        void main() {
          vUv = uv;
          vec3 p = position;
          // hangs from the top edge: the lower the point, the more it sways
          float hang = pow(1.0 - uv.y, 1.4);
          float wave = sin(uv.y * 6.0 + uTime * 1.3) * 0.010 + sin(uv.x * 9.0 + uTime * 0.9) * 0.006;
          vec2 d = uv - uMouse;
          float f = exp(-dot(d, d) * 18.0) * uPull;
          p.x += (wave + (uMouse.x - uv.x) * f * 0.25) * hang;
          p.y += (uMouse.y - uv.y) * f * 0.18 * hang;
          p.z += f * 0.2 + wave * 2.0;
          vShade = f * 0.5 + wave * 6.0;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `
        uniform sampler2D uTex; uniform vec2 uPlane, uImg;
        varying vec2 vUv; varying float vShade;
        ${coverUV}
        void main() {
          vec4 c = texture2D(uTex, cover(vUv, uPlane, uImg));
          c.rgb *= 1.0 + vShade * 0.6;
          gl_FragColor = c;
        }`,
    })
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 60, 60), mat)
    scene.add(mesh)
    new THREE.TextureLoader().load(src, tex => {
      tex.colorSpace = THREE.SRGBColorSpace
      uniforms.uTex.value = tex
      uniforms.uImg.value.set(tex.image.width, tex.image.height)
      canvas.style.opacity = '1'
      canvas.parentElement?.classList.add(styles.silkReady)
    })
    const resize = () => {
      const r = canvas.parentElement.getBoundingClientRect()
      renderer.setSize(r.width, r.height, false)
      uniforms.uPlane.value.set(r.width, r.height)
    }
    resize(); window.addEventListener('resize', resize)
    const target = new THREE.Vector2(0.5, 0.5)
    let pull = 0
    const move = e => {
      const r = canvas.getBoundingClientRect()
      const x = (e.clientX - r.left) / r.width, y = 1 - (e.clientY - r.top) / r.height
      target.set(x, y)
      pull = x > -0.2 && x < 1.2 && y > -0.2 && y < 1.2 ? 1 : 0
    }
    window.addEventListener('pointermove', move)
    let id, t0 = performance.now()
    const loop = now => {
      id = requestAnimationFrame(loop)
      if (!state.current.active || document.hidden || !uniforms.uTex.value) return
      uniforms.uTime.value = (now - t0) / 1000
      uniforms.uMouse.value.lerp(target, 0.08)
      uniforms.uPull.value += (pull - uniforms.uPull.value) * 0.06
      renderer.render(scene, camera)
    }
    id = requestAnimationFrame(loop)
    return () => {
      cancelAnimationFrame(id)
      window.removeEventListener('resize', resize)
      window.removeEventListener('pointermove', move)
      renderer.dispose(); mat.dispose()
    }
  }, [src])

  return <canvas ref={canvasRef} className={styles.silkCanvas} aria-hidden />
}

/* ── 5. Pond ripple (TerraWatch slide) ─────────────────────────────────── */
export function RippleImage({ src, activeRef }) {
  const canvasRef = useRef(null)
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const renderer = makeGL(canvas)
    const scene = new THREE.Scene()
    const camera = new THREE.OrthographicCamera(-0.5, 0.5, 0.5, -0.5, -1, 1)
    const N = 10
    const drops = Array.from({ length: N }, () => new THREE.Vector3(0, 0, -100))
    const uniforms = {
      uTex: { value: null }, uTime: { value: 0 }, uDrops: { value: drops },
      uPlane: { value: new THREE.Vector2(1, 1) }, uImg: { value: new THREE.Vector2(1, 1) },
    }
    const mat = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform sampler2D uTex; uniform float uTime; uniform vec3 uDrops[${N}];
        uniform vec2 uPlane, uImg; varying vec2 vUv;
        ${coverUV}
        void main() {
          vec2 uv = vUv; vec2 off = vec2(0.0); float light = 0.0;
          float aspect = uPlane.x / uPlane.y;
          for (int i = 0; i < ${N}; i++) {
            vec3 d = uDrops[i];
            float age = uTime - d.z;
            if (age < 0.0 || age > 3.0) continue;
            vec2 v = uv - d.xy; v.x *= aspect;
            float dist = length(v);
            float ring = dist - age * 0.28;
            float w = sin(ring * 60.0) * exp(-ring * ring * 160.0) * exp(-age * 1.3);
            off += normalize(v + 1e-5) * w * 0.012;
            light += w;
          }
          vec4 c = texture2D(uTex, cover(uv + off, uPlane, uImg));
          c.rgb += light * 0.12;
          gl_FragColor = c;
        }`,
    })
    scene.add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat))
    new THREE.TextureLoader().load(src, tex => {
      tex.colorSpace = THREE.SRGBColorSpace
      uniforms.uTex.value = tex
      uniforms.uImg.value.set(tex.image.width, tex.image.height)
      canvas.style.opacity = '1'
    })
    const resize = () => {
      const r = canvas.getBoundingClientRect()
      renderer.setSize(r.width, r.height, false)
      uniforms.uPlane.value.set(r.width, r.height)
    }
    resize(); window.addEventListener('resize', resize)
    let k = 0, lastT = 0, t0 = performance.now(), lx = -1, ly = -1
    const now = () => (performance.now() - t0) / 1000
    const move = e => {
      const r = canvas.getBoundingClientRect()
      const x = (e.clientX - r.left) / r.width, y = 1 - (e.clientY - r.top) / r.height
      if (x < 0 || x > 1 || y < 0 || y > 1) return
      const t = now()
      if (t - lastT < 0.09 && Math.hypot(x - lx, y - ly) < 0.04) return
      lastT = t; lx = x; ly = y
      drops[k++ % N].set(x, y, t)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerdown', move)
    let id
    const loop = () => {
      id = requestAnimationFrame(loop)
      if (!activeRef.current || document.hidden || !uniforms.uTex.value) return
      uniforms.uTime.value = now()
      renderer.render(scene, camera)
    }
    id = requestAnimationFrame(loop)
    return () => {
      cancelAnimationFrame(id)
      window.removeEventListener('resize', resize)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerdown', move)
      renderer.dispose(); mat.dispose()
    }
  }, [src, activeRef])
  return <canvas ref={canvasRef} className={styles.rippleCanvas} aria-hidden />
}

/* ── 8. Follow text: each letter turns toward the cursor ──────────────── */
export function FollowText({ text }) {
  const ref = useRef(null)
  useEffect(() => {
    if (isTouch()) return
    const letters = [...ref.current.querySelectorAll('span')]
    let mx = window.innerWidth / 2, my = window.innerHeight / 2, id
    const move = e => { mx = e.clientX; my = e.clientY; if (!id) id = requestAnimationFrame(update) }
    const update = () => {
      id = null
      letters.forEach(l => {
        const r = l.getBoundingClientRect()
        const dx = mx - (r.left + r.width / 2), dy = my - (r.top + r.height / 2)
        const ry = Math.max(-40, Math.min(40, dx / 12))
        const rx = Math.max(-35, Math.min(35, -dy / 10))
        l.style.transform = `perspective(500px) rotateY(${ry}deg) rotateX(${rx}deg)`
      })
    }
    window.addEventListener('pointermove', move)
    return () => { window.removeEventListener('pointermove', move); cancelAnimationFrame(id) }
  }, [text])
  return (
    <span ref={ref} className={styles.followText} aria-label={text}>
      {[...text].map((c, i) => <span key={i} aria-hidden>{c}</span>)}
    </span>
  )
}

/* ── 3. Flashlight (Skills) ────────────────────────────────────────────── */
export function Flashlight() {
  const ref = useRef(null)
  useEffect(() => {
    if (isTouch()) return
    const el = ref.current
    const host = el.parentElement
    el.style.display = 'block'
    let id
    const move = e => {
      const r = host.getBoundingClientRect()
      const x = e.clientX - r.left, y = e.clientY - r.top
      cancelAnimationFrame(id)
      id = requestAnimationFrame(() => {
        el.style.setProperty('--x', `${x}px`)
        el.style.setProperty('--y', `${y}px`)
      })
    }
    const leave = () => { el.style.setProperty('--x', '-999px') }
    host.addEventListener('pointermove', move)
    host.addEventListener('pointerleave', leave)
    return () => { host.removeEventListener('pointermove', move); host.removeEventListener('pointerleave', leave) }
  }, [])
  return <div ref={ref} className={styles.flashlight} aria-hidden />
}

/* ── 6. Photo trail (Beyond) ───────────────────────────────────────────── */
export function PhotoTrail({ images }) {
  const ref = useRef(null)
  useEffect(() => {
    if (isTouch() || !images.length) return
    const layer = ref.current
    const host = layer.parentElement
    // warm the cache so photos appear instantly
    images.forEach(src => { const i = new Image(); i.src = src })
    let lx = -999, ly = -999, n = 0
    const move = e => {
      const r = host.getBoundingClientRect()
      const x = e.clientX - r.left, y = e.clientY - r.top
      if (Math.hypot(x - lx, y - ly) < 110) return
      lx = x; ly = y
      if (layer.childElementCount > 10) layer.firstChild.remove()
      const img = document.createElement('img')
      img.src = images[n++ % images.length]
      img.alt = ''
      img.className = styles.trailImg
      img.style.left = `${x}px`; img.style.top = `${y}px`
      layer.appendChild(img)
      gsap.fromTo(img,
        { scale: 0.4, rotation: (Math.random() - 0.5) * 24, opacity: 0 },
        { scale: 1, opacity: 1, duration: 0.35, ease: 'back.out(1.6)' })
      gsap.to(img, { y: 60, opacity: 0, scale: 0.85, duration: 0.7, delay: 0.75, ease: 'power2.in',
        onComplete: () => img.remove() })
    }
    host.addEventListener('pointermove', move)
    return () => host.removeEventListener('pointermove', move)
  }, [images])
  return <div ref={ref} className={styles.trailLayer} aria-hidden />
}

/* ── 4. Pour scroll (Experience): liquid fills as you arrive ──────────── */
export function PourLiquid({ sectionRef }) {
  const canvasRef = useRef(null)
  const st = useRef({ active: false, target: 0 })
  useActive(sectionRef, (a, p) => { st.current.active = a; st.current.target = Math.min(1, p * 1.6) })
  useEffect(() => {
    const c = canvasRef.current, ctx = c.getContext('2d')
    let level = 0, id, t = 0
    const resize = () => { c.width = c.clientWidth; c.height = c.clientHeight }
    resize(); window.addEventListener('resize', resize)
    const loop = () => {
      id = requestAnimationFrame(loop)
      const s = st.current
      if (!s.active && level < 0.001) return
      level += ((s.active ? s.target : 0) * 0.62 - level) * 0.035
      t += 0.016
      const W = c.width, H = c.height, base = H * (1 - level)
      ctx.clearRect(0, 0, W, H)
      const layers = [
        { a: 'rgba(124,58,237,0.32)', amp: 16, k: 0.008, sp: 1.3, off: 0 },
        { a: 'rgba(168,85,247,0.38)', amp: 11, k: 0.012, sp: -1.8, off: 14 },
      ]
      layers.forEach(L => {
        ctx.beginPath(); ctx.moveTo(0, H)
        for (let x = 0; x <= W; x += 12) {
          const y = base + L.off + Math.sin(x * L.k + t * L.sp) * L.amp * (0.6 + level) + Math.sin(x * L.k * 2.3 - t) * 4
          ctx.lineTo(x, y)
        }
        ctx.lineTo(W, H); ctx.closePath(); ctx.fillStyle = L.a; ctx.fill()
      })
      // bubbles
      ctx.fillStyle = 'rgba(255,255,255,0.18)'
      for (let i = 0; i < 14; i++) {
        const bx = (i * 137.5 % 1) * W + ((i * 97) % W)
        const by = H - ((t * 40 * (0.5 + (i % 5) / 5) + i * 63) % Math.max(1, H - base))
        if (by > base) { ctx.beginPath(); ctx.arc(bx % W, by, 2 + (i % 3), 0, 7); ctx.fill() }
      }
    }
    id = requestAnimationFrame(loop)
    return () => { cancelAnimationFrame(id); window.removeEventListener('resize', resize) }
  }, [])
  return <canvas ref={canvasRef} className={styles.pourCanvas} aria-hidden />
}

/* ── 7. Sunset scroll (Contact): the sun sets as you scroll to the end ── */
export function Sunset({ wrapperRef }) {
  const ref = useRef(null)
  useActive(wrapperRef, (a, p) => {
    const el = ref.current
    if (!el) return
    // p runs 0→1 across the wrapper; the sun sets during the first two thirds
    const s = Math.min(1, Math.max(0, (p - 0.2) / 0.6))
    el.style.setProperty('--sun', s.toFixed(3))
    el.style.visibility = a ? 'visible' : 'hidden'
  })
  return (
    <div ref={ref} className={styles.sunset} aria-hidden>
      <div className={styles.sky} />
      <div className={styles.sun} />
      <div className={styles.stars} />
    </div>
  )
}
