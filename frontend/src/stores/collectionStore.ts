import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'

export type CollectionState = {
  selectedId: string
  setSelectedId: (id: string) => void
  clearSelectedId: () => void
}

export const useCollectionStore = create<CollectionState>()(
  persist(
    (set) => ({
      selectedId: '',
      setSelectedId: (id: string) => set({ selectedId: id }),
      clearSelectedId: () => set({ selectedId: '' }),
    }),
    {
      name: 'selectedCollectionId',
      storage: createJSONStorage(() => (typeof window !== 'undefined' ? localStorage : undefined as any)),
    }
  )
)

export default useCollectionStore
