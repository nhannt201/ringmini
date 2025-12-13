import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'

export type CollectionState = {
  selectedId: string
  selected: { id: number; name: string; type: string } | null
  setSelectedId: (id: string) => void
  setSelected: (c: { id: number; name: string; type: string } | null) => void
  setSelectedByIdFromList: (id: string, list: any[] | undefined) => void
  clearSelectedId: () => void
}

export const useCollectionStore = create<CollectionState>()(
  persist(
    (set) => ({
      selectedId: '',
      selected: null,
      setSelectedId: (id: string) => set({ selectedId: id, selected: null }),
      setSelected: (c: { id: number; name: string; type: string } | null) => set({ selected: c, selectedId: c ? String(c.id) : '' }),
      setSelectedByIdFromList: (id: string, list?: any[]) => {
        if (!id) { set({ selected: null, selectedId: '' }); return }
        if (Array.isArray(list)){
          const found = list.find((x:any)=>String(x.id) === String(id))
          if (found) { set({ selected: { id: found.id, name: found.name, type: found.type }, selectedId: String(found.id) }); return }
          // id not found in provided list -> clear selection
          set({ selected: null, selectedId: '' })
          return
        }
        // no list provided -> clear selection to avoid stale ids
        set({ selected: null, selectedId: '' })
      },
      clearSelectedId: () => set({ selectedId: '', selected: null }),
    }),
    {
      name: 'selectedCollectionId',
      storage: createJSONStorage(() => (typeof window !== 'undefined' ? localStorage : undefined as any)),
    }
  )
)

export default useCollectionStore
