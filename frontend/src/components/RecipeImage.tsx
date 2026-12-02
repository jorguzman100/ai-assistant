// Keep recipe images mounted while their loading state changes
import { useState } from 'react'

type RecipeImageProps = { src?: string | null; alt: string; className?: string }

export default function RecipeImage({ src, alt, className = '' }: RecipeImageProps) {
  const [imageState, setImageState] = useState({ src: src || '', status: src ? 'loading' : 'failed' })
  const status = imageState.src === (src || '') ? imageState.status : src ? 'loading' : 'failed'

  return <div className={`recipe-photo-frame ${className}-frame`}>
    {src && <img className={className} src={src} alt={status === 'loaded' ? alt : ''} aria-hidden={status !== 'loaded'} loading="lazy" decoding="async" onLoad={() => setImageState({ src, status: 'loaded' })} onError={() => setImageState({ src, status: 'failed' })} />}
    {status === 'loading' && <div className="recipe-photo-overlay recipe-photo-loading" role="status" aria-label={`${alt}, image loading`}><span>Loading image…</span></div>}
    {status === 'failed' && <div className="recipe-photo-overlay recipe-photo-fallback" role="img" aria-label={`${alt}, ${src ? 'image failed to load' : 'no image available'}`}><span aria-hidden="true">{src ? 'Image failed to load' : 'No image'}</span></div>}
  </div>
}
