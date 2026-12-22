import { useState } from 'react'

const initials = (name: string) => name.replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase()

interface Props {
  slug?: string
  name?: string
  className?: string
}

/**
 * Hero portrait from /portraits/<slug>.webp. If the file is missing (we haven't
 * added portraits yet, or a new hero), it falls back to the hero's initials.
 */
export function Portrait({ slug, name, className = '' }: Props) {
  // Remember WHICH slug failed, so a reused component retries when the hero changes.
  const [failedSlug, setFailedSlug] = useState<string | null>(null)
  if (!slug) return <div className={`ph ${className}`} aria-hidden="true" />
  if (failedSlug === slug) {
    return (
      <div className={`ph ph-initials ${className}`} aria-hidden="true">
        <span>{initials(name ?? slug)}</span>
      </div>
    )
  }
  return (
    <img
      className={`portrait ${className}`}
      src={`/portraits/${slug}.jpg`}
      alt=""
      loading="lazy"
      draggable={false}
      onError={() => setFailedSlug(slug)}
    />
  )
}
