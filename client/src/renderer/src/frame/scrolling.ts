// Light Table 3 (H22, 2026-11-29): an area that scrolls shows its thin scroll bar only while it scrolls and for a
// moment after (styles.css reads the mark). The document and every list are marked alike, from their first scroll
// event until `after` milliseconds past the last.
export function installScrolling(target: Window = window, after = 900): () => void {
  const timers = new Map<Element, number>()
  const mark = (event: Event) => {
    const area = event.target === document || event.target === target ? document.documentElement : event.target
    if (!(area instanceof Element)) return
    area.setAttribute('data-scrolling', '')
    window.clearTimeout(timers.get(area))
    timers.set(area, window.setTimeout(() => {
      area.removeAttribute('data-scrolling')
      timers.delete(area)
    }, after))
  }
  target.addEventListener('scroll', mark, { capture: true, passive: true })
  return () => {
    target.removeEventListener('scroll', mark, { capture: true })
    for (const timer of timers.values()) window.clearTimeout(timer)
  }
}
