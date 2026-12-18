export type DirtyStoreListener = () => void

let dirty = false
const listeners = new Set<DirtyStoreListener>()

export function getFormDirtySnapshot(): boolean {
  return dirty
}

export function getFormDirtyServerSnapshot(): boolean {
  return false
}

export function subscribeFormDirty(listener: DirtyStoreListener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function setFormDirty(next: boolean): void {
  if (dirty === next) return
  dirty = next
  listeners.forEach((listener) => listener())
}
