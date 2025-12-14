import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'

export type CategoryState = {
  selectedId: string
  selected: { id: number; name: string } | null
  setSelectedId: (id: string) => void
  setSelected: (c: { id: number; name: string } | null) => void
  setSelectedByIdFromList: (id: string, list: any[] | undefined) => void
  clearSelectedId: () => void
}

export const useCategoryStore = create<CategoryState>()(
  persist(
    (set) => ({
      selectedId: '',
      selected: null,
      setSelectedId: (id: string) => set({ selectedId: id, selected: null }),
      setSelected: (c: { id: number; name: string } | null) => set({ selected: c, selectedId: c ? String(c.id) : '' }),
      setSelectedByIdFromList: (id: string, list?: any[]) => {
        if (!id) { set({ selected: null, selectedId: '' }); return }
        if (Array.isArray(list)){
          const found = list.find((x:any)=>String(x.id) === String(id))
          if (found) { set({ selected: { id: found.id, name: found.name }, selectedId: String(found.id) }); return }
          set({ selected: null, selectedId: '' })
          return
        }
        set({ selected: null, selectedId: '' })
      },
      clearSelectedId: () => set({ selectedId: '', selected: null }),
    }),
    {
      name: 'selectedCategoryId',
      storage: createJSONStorage(() => (typeof window !== 'undefined' ? localStorage : undefined as any)),
    }
  )
)

export default useCategoryStore
