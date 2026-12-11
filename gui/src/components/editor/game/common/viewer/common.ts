import type { Vector2d } from 'konva/lib/types'
import type { KonvaEventObject } from 'konva/lib/Node'

import type { Size } from '@/models/common'
import { Sprite } from '@/models/game/sprite'
import type { Widget } from '@/models/game/widget'

import { SpriteLocalConfig, WidgetLocalConfig } from './quick-config/utils'

/** Get name which identifies the node, which may be a sprite or a widget */
export function getNodeId(target: Sprite | Widget | SpriteLocalConfig | WidgetLocalConfig) {
  const type = target instanceof Sprite || target instanceof SpriteLocalConfig ? 'sprite' : 'widget'
  return `${type}:${target.id}`
}

export function cancelBubble(e: KonvaEventObject<unknown>) {
  e.cancelBubble = true
}

/** Convert a game position (origin at the center, Y up) to map-layer coordinates. */
export function toMapPosition({ x, y }: Vector2d, mapSize: Size): Vector2d {
  return { x: mapSize.width / 2 + x, y: mapSize.height / 2 - y }
}
