import { mount } from '@vue/test-utils'
import type { Group } from 'konva/lib/Group'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { ref, type Plugin } from 'vue'
import VueKonva from 'vue-konva'
import { FS } from '@/models/common/fs'
import { fromText } from '@/models/common/file'
import { Costume } from '@/models/game/costume'
import { GameProject } from '@/models/game/project'
import { Sprite } from '@/models/game/sprite'
import { History } from '@/components/editor/common/history'
import { getNodeId } from './common'
import { SpriteLocalConfig } from './quick-config/utils'
import SpriteNode from './SpriteNode.vue'

describe('SpriteNode', () => {
  function mountSprites(...sprites: Sprite[]) {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      scale() {},
      clearRect() {}
    } as unknown as CanvasRenderingContext2D)
    const project = new GameProject(new FS())
    for (const sprite of sprites) project.addSprite(sprite)
    const history = new History(project)
    const configs = new Map(project.sprites.map((sprite) => [sprite.id, new SpriteLocalConfig(sprite, history)]))
    const group = ref<KonvaNodeInstance<Group>>()
    const wrapper = mount(
      {
        components: { SpriteNode },
        setup: () => ({ group, project, configs, nodeReadyMap: new Map() }),
        template: `
          <v-stage>
            <v-layer>
              <v-group ref="group">
                <SpriteNode
                  v-for="id in project.zorder"
                  :key="id"
                  :local-config="configs.get(id)"
                  :selected="false"
                  :map-size="{ width: 480, height: 360 }"
                  :node-ready-map="nodeReadyMap"
                />
              </v-group>
            </v-layer>
          </v-stage>`
      },
      { global: { plugins: [VueKonva as Plugin] } }
    )
    onTestFinished(() => {
      wrapper.unmount()
      project.dispose()
      vi.restoreAllMocks()
    })
    return { wrapper, project, spriteGroup: group.value!.getNode() }
  }

  it('renders an unmeasured costume without an editor or automatic updates', async () => {
    const sprite = new Sprite(new FS(), 'Lita')
    const costume = new Costume(
      new FS(),
      'Idle',
      fromText('idle.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 60"/>'),
      { bitmapResolution: 2 }
    )
    sprite.addCostume(costume)
    const { spriteGroup } = mountSprites(sprite)
    const [node] = spriteGroup.getChildren()
    await vi.waitFor(() => expect(node.size()).toEqual({ width: 80, height: 60 }))
    expect(costume.rawSize).toBeNull()
  })

  it('updates the drawing order of mounted sprites when their project order changes', async () => {
    const lita = new Sprite(new FS(), 'Lita')
    const river = new Sprite(new FS(), 'River')
    const { wrapper, project, spriteGroup } = mountSprites(lita, river)
    const [litaImage, riverImage] = spriteGroup.getChildren()
    expect(litaImage.getAttr('nodeId')).toBe(getNodeId(lita))
    expect(riverImage.getAttr('nodeId')).toBe(getNodeId(river))

    project.topSpriteZorder(lita.id)
    await wrapper.vm.$nextTick() // Wait for vue-konva to reorder the images.
    expect(spriteGroup.getChildren()[0]).toBe(riverImage)
    expect(spriteGroup.getChildren()[1]).toBe(litaImage)
  })
})
