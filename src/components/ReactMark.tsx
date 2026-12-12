export function ReactMark() {
  return <svg viewBox="-12 -12 24 24" fill="none" stroke="currentColor" strokeWidth="1.25" aria-hidden="true">
    <circle r="2.15" fill="currentColor" stroke="none" />
    {[0, 60, 120].map(angle => <ellipse key={angle} rx="11" ry="4.2" transform={`rotate(${angle})`} />)}
  </svg>;
}
