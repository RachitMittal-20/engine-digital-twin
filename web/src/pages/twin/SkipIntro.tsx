// The one control during the twin's opening shot (ADR-0047). It takes the keyboard focus, because everything else on the
// page is inert then, and hands it to the page when it goes. Escape does the same (useIntro).
import { SkipForward } from 'lucide-react'
import { useLayoutEffect } from 'react'
import { Button } from '../../components/Button'

const ID = 'twin-skip-intro'

export function SkipIntro({ onSkip }: { onSkip: () => void }) {
  useLayoutEffect(() => {
    document.getElementById(ID)?.focus({ preventScroll: true })
    return () => {
      if (document.activeElement?.id === ID) document.getElementById('main')?.focus({ preventScroll: true })
    }
  }, [])
  return (
    <div className="absolute bottom-4 right-4 z-30">
      <Button id={ID} icon={SkipForward} onClick={onSkip}>
        Skip intro
      </Button>
    </div>
  )
}
