import { useEffect, useState } from 'react'

const WIDE = '(min-width: 1024px)'

/**
 * On desktop, the element with this id (a slot at the top of a page's right column), so a block can be portaled
 * beside the picture; on phones (and during server render), null, so the block stays in the page flow.
 * Figma: C5 (channel) and C6 (studio) put the Backstage chat beside the picture; phones keep it under (C1, C3).
 */
export function useSideSlot(id: string) {
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  useEffect(() => {
    const mq = window.matchMedia(WIDE)
    const pick = () => setSlot(mq.matches ? document.getElementById(id) : null)
    pick()
    mq.addEventListener('change', pick)
    return () => mq.removeEventListener('change', pick)
  }, [id])
  return slot
}
