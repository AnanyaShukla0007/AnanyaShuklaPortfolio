'use client'

import { useRef } from 'react'
import { shatter } from '@/components/fx/Effects'
import profile from '@/data/profile.json'
import styles from '@/styles/sections/ScreenLoader.module.css'

export default function ScreenLoader({ onDismiss }) {
  const overlayRef = useRef(null)

  function handleStart(e) {
    window.dispatchEvent(new CustomEvent('loader-dismissed'))
    const overlay = overlayRef.current
    if (!overlay) return
    overlay.style.pointerEvents = 'none'
    // Glass shatter: the intro breaks apart where you clicked, revealing the site
    const r = e?.currentTarget?.getBoundingClientRect()
    const x = e?.clientX || (r ? r.left + r.width / 2 : window.innerWidth / 2)
    const y = e?.clientY || (r ? r.top + r.height / 2 : window.innerHeight / 2)
    shatter(overlay, x, y)
    overlay.style.visibility = 'hidden'
    setTimeout(() => {
      window.dispatchEvent(new CustomEvent('loader-animation-done'))
      onDismiss()
    }, 900)
  }

  return (
    <div ref={overlayRef} className={styles.overlay}>
      <div className={styles.liquidBg} aria-hidden />

      <p className={styles.monogram}>
        {profile.name.full.toUpperCase()}
      </p>

      <button
        className={styles.startBtn}
        onClick={handleStart}
      >
        Start
      </button>
    </div>
  )
}
