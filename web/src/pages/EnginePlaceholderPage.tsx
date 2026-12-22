// Route "/engines/:id" until step 8 builds the engine page. Overview table rows and Fleet cards link here, so a click
// lands on a page that names the engine and says what will appear, instead of "page not found".
import { Gauge } from 'lucide-react'
import { useParams } from 'react-router'
import { PlaceholderPage } from './PlaceholderPage'

export function EnginePlaceholderPage() {
  const { id } = useParams()
  return (
    <PlaceholderPage
      title={`Engine ${id ?? ''}`.trim()}
      icon={Gauge}
      coming="Sensor trends, the predicted RUL over its life, component health and guided troubleshooting for this engine."
    />
  )
}
