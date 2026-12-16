import { shallowReactive } from 'vue'
import { Disposable } from '@/utils/disposable'
import { AssetType } from '@/apis/asset'
import type { AssetGenModel } from '@/models/game/common/asset'
import type { SpriteGen } from '@/models/game/gen/sprite-gen'
import type { BackdropGen } from '@/models/game/gen/backdrop-gen'

export type GenPos = { x: number; y: number }
export type GenPosProvider<T extends AssetType> = (gen: AssetGenModel<T>) => Promise<GenPos | null>

export class GenState extends Disposable {
  constructor() {
    super()
    this.addDisposer(() => {
      this.genPosProviderMap.clear()
    })
  }

  private genPosProviderMap = shallowReactive(new Map<AssetType, GenPosProvider<AssetType>[]>())
  private registerGenPosProvider<T extends AssetType>(type: T, provider: GenPosProvider<T>) {
    const providers = this.genPosProviderMap.get(type) ?? []
    this.genPosProviderMap.set(type, [...providers, provider])
    return () => {
      this.genPosProviderMap.set(
        type,
        (this.genPosProviderMap.get(type) ?? []).filter((p) => p !== provider)
      )
    }
  }
  registerSpritePosProvider(provider: GenPosProvider<AssetType.Sprite>) {
    return this.registerGenPosProvider(AssetType.Sprite, provider)
  }
  registerBackdropPosProvider(provider: GenPosProvider<AssetType.Backdrop>) {
    return this.registerGenPosProvider(AssetType.Backdrop, provider)
  }
  /**
   * Retrieves the position for the given generation.
   * Acts as a consumer of positions, returning the result from a registered provider
   * for the generation's asset type, or null if no providers are available.
   */
  private async getGenPos<T extends AssetType>(assetType: T, gen: AssetGenModel<T>) {
    const providers = this.genPosProviderMap.get(assetType) ?? []
    const provider = providers.at(-1)
    return provider != null ? provider(gen) : null
  }
  getSpritePos(gen: SpriteGen) {
    return this.getGenPos(AssetType.Sprite, gen)
  }
  getBackdropPos(gen: BackdropGen) {
    return this.getGenPos(AssetType.Backdrop, gen)
  }
}
