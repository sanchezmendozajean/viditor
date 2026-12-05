import type { MenuEntry } from '@/stores/ui'
import { useTimelineStore } from '@/stores/timeline'
import type { InsertWhere } from '@shared/ipc'

/** Opciones «Insertar…»: `perform` hace la inserción (en la ventana principal, o pidiéndola a ella desde otra ventana). */
export function insertEntries(perform: (where: InsertWhere) => void, selectionAvailable: boolean, after?: () => void): MenuEntry[] {
  const go = (where: InsertWhere) => (): void => {
    perform(where)
    after?.()
  }
  return [
    { label: 'Insertar en la posición del cabezal', icon: 'down', action: go('playhead') },
    { label: 'Insertar al final del elemento seleccionado', icon: 'right', disabled: !selectionAvailable, action: go('selection') },
    { label: 'Insertar al final del contenido', icon: 'skipFwd', action: go('end') }
  ]
}

/** Opciones "Insertar…" compartidas por el menú contextual de Recursos y el modal de previsualización. */
export function insertMenuItems(mediaId: string, after?: () => void): MenuEntry[] {
  const tl = useTimelineStore()
  return insertEntries((where) => void tl.addMediaAt(mediaId, where), tl.selectedClips.length > 0, after)
}
