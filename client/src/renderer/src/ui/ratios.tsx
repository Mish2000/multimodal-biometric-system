import type { ReactNode } from 'react'

// A mode's ratio inside running words ("1:1", "1:N") keeps its own left-to-right order in a right-to-left line, so
// Hebrew never shows it as "N:1".
export function withRatios(text: string): ReactNode {
  return text.split(/(\d:[\dN])/).map((piece, index) => (index % 2 === 1 ? <bdi key={index}>{piece}</bdi> : piece))
}
