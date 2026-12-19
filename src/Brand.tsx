import iconUrl from '../assets/FavIconSVG.svg'

export function BrandIcon({ className = 'brand-mark' }: { className?: string }) {
  return <img className={className} src={iconUrl} alt="" />
}

export function Brand({ subtitle }: { subtitle?: string }) {
  return (
    <span className="brand">
      <BrandIcon />
      <span className="brand-text">
        <span className="brand-name">Chat<span>GO</span></span>
        {subtitle && <span className="brand-subtitle">{subtitle}</span>}
      </span>
    </span>
  )
}
