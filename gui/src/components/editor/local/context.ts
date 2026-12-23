import { inject, type InjectionKey } from 'vue'
import type { DirectorySession } from './session'

export const directoryKey: InjectionKey<DirectorySession> = Symbol('directory')
export const useDirectory = () => inject(directoryKey, null)
