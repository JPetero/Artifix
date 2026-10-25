"use client"

import {
  useEffect,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react"

function subscribeMedia(query: string) {
  return (onChange: () => void) => {
    const list = window.matchMedia(query)
    list.addEventListener("change", onChange)
    return () => list.removeEventListener("change", onChange)
  }
}

const REDUCED = "(prefers-reduced-motion: reduce)"
const subscribeReduced = subscribeMedia(REDUCED)

/** True while the user asks for reduced motion; false during SSR. */
export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReduced,
    () => window.matchMedia(REDUCED).matches,
    () => false
  )
}

const PHONE = "(max-width: 767px)"
const subscribePhone = subscribeMedia(PHONE)

/** True below the md breakpoint (768px); false during SSR. */
export function useIsPhone(): boolean {
  return useSyncExternalStore(
    subscribePhone,
    () => window.matchMedia(PHONE).matches,
    () => false
  )
}

/**
 * Media visibility for lazy tiles: `near` turns true once the element comes
 * within `margin` of the viewport and stays true (loaded media is never
 * unmounted again), `visible` follows the element in and out of view.
 */
export function useMediaVisibility(
  ref: RefObject<Element | null>,
  margin = "400px"
): { near: boolean; visible: boolean } {
  const [near, setNear] = useState(false)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const node = ref.current
    if (!node) return
    if (typeof IntersectionObserver === "undefined") {
      // No observer (very old browsers): load and show everything.
      const timer = window.setTimeout(() => {
        setNear(true)
        setVisible(true)
      }, 0)
      return () => window.clearTimeout(timer)
    }
    const nearby = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setNear(true)
          nearby.disconnect()
        }
      },
      { rootMargin: margin }
    )
    const inView = new IntersectionObserver(
      ([entry]) => setVisible(Boolean(entry?.isIntersecting)),
      { threshold: 0.15 }
    )
    nearby.observe(node)
    inView.observe(node)
    return () => {
      nearby.disconnect()
      inView.disconnect()
    }
  }, [ref, margin])
  return { near, visible }
}
