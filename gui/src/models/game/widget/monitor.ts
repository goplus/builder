import { reactive } from 'vue'
import { ConfigSource } from '../../common/source'
import { getWidgetName } from '../common/asset-name'
import { BaseWidget, type BaseWidgetInits, type BaseRawWidgetConfig } from './widget'
import { defaultMapSize } from '../stage'

/** Monitor display mode: 1 for the default readout, 2 for the large readout, 3 for the slider, 4 for the list. */
export type MonitorMode = 1 | 2 | 3 | 4

/** Monitor visual style: `default` for the standard appearance, `scratch` for Scratch-compatible rendering. */
export type MonitorStyle = 'default' | 'scratch'

export type MonitorInits = BaseWidgetInits & {
  mode?: MonitorMode
  color?: number | string | null
  style?: MonitorStyle
  fontPreferences?: string[] | null
  sliderMin?: number
  sliderMax?: number
  isDiscrete?: boolean
  width?: number
  height?: number
  label?: string
  /** Target name: empty string for stage, sprite name for sprite */
  target?: string
  /** Name of the property on the target, whose value will be rendered in `Monitor` */
  variableName?: string
}

export type RawMonitorConfig = BaseRawWidgetConfig & {
  type: 'monitor'
  mode?: number
  color?: number | string
  style?: string
  fontPreferences?: string[] | null
  sliderMin?: number
  sliderMax?: number
  isDiscrete?: boolean
  width?: number
  height?: number
  label?: string
  target?: string
  val?: string
}

const supportedModes: MonitorMode[] = [1, 2, 3, 4]
const supportedStyles: MonitorStyle[] = ['default', 'scratch']
const defaultMonitorStyle = 'default'
function isMonitorMode(mode: number): mode is MonitorMode {
  return supportedModes.includes(mode as MonitorMode)
}
function isMonitorStyle(style: string): style is MonitorStyle {
  return supportedStyles.includes(style as MonitorStyle)
}
// Legacy prefix for `val` field: old configs stored `val` as `getVar:${variableName}`
const legacyValPrefix = 'getVar:'

export class Monitor extends BaseWidget {
  mode: MonitorMode
  /** SPX color value, or null to use the runtime default for this appearance. */
  color: number | string | null
  style: MonitorStyle
  /**
   * Ordered font family names, including the reserved `default`.
   * Null inherits the project's Font Preferences; an explicit list replaces them.
   * Font renames and removals must account for names referenced here.
   */
  fontPreferences: string[] | null
  /** Mode 3 slider lower bound; defaults to 0. */
  sliderMin: number
  /** Mode 3 slider upper bound; defaults to 100. */
  sliderMax: number
  /** Mode 3 slider uses integer steps when true (default), fractional steps when false. */
  isDiscrete: boolean
  /** Mode 4 list width; 0 (default) lets spx choose its default width. */
  width: number
  /** Mode 4 list height; 0 (default) lets spx choose its default height. */
  height: number

  label: string
  setLabel(label: string) {
    this.label = label
  }

  /**
   * Target name: empty string for stage, sprite name for sprite.
   * Unlike other id-based references (e.g., animation→sound, sprite→animation, zorder→sprite),
   * here we store the name directly because Monitor's export/load doesn't have access to the
   * project's sprite list. Sprite renames are handled by manually syncing in `useRenameSprite`.
   */
  target: string
  setTarget(target: string) {
    this.target = target
  }

  /** Name of the property on the target, whose value will be rendered in `Monitor` */
  variableName: string
  setVariableName(name: string) {
    this.variableName = name
  }

  constructor(name: string, inits: MonitorInits) {
    super(name, 'monitor', inits)
    const { fontPreferences } = inits
    this.mode = inits.mode ?? 1
    this.color = inits.color ?? null
    this.style = inits.style ?? defaultMonitorStyle
    this.fontPreferences = fontPreferences == null ? null : [...fontPreferences]
    this.sliderMin = inits.sliderMin ?? 0
    this.sliderMax = inits.sliderMax ?? 100
    this.isDiscrete = inits.isDiscrete ?? true
    this.width = inits.width ?? 0
    this.height = inits.height ?? 0
    this.label = inits.label ?? ''
    this.target = inits.target ?? ''
    this.variableName = inits.variableName ?? ''
    return reactive(this) as this
  }

  /**
   * Create instance with default inits
   * NOTE: the "default" means default behavior for builder, not the default behavior of spx
   */
  static async create(nameBase: string, inits?: MonitorInits) {
    return new Monitor(getWidgetName(null, nameBase), {
      // Default position: the left-top corner with margin 10
      // TODO: calculate initial position based on current stage size & existed widgets
      x: 10 - defaultMapSize.width / 2,
      y: defaultMapSize.height / 2 - 10,
      visible: true,
      label: 'Label',
      ...inits
    })
  }

  private source: ConfigSource<RawMonitorConfig> | null = null

  static load(original: RawMonitorConfig, runtimeId?: string) {
    const { builder_id: id, type, name, mode, style, val, ...inits } = original
    if (type !== 'monitor') throw new Error(`unexpected type ${type}`)
    if (name == null) throw new Error('name expected for monitor')
    if (mode == null || !isMonitorMode(mode)) {
      throw new Error(`unsupported mode: ${mode} for monitor ${name}`)
    }
    const { fontPreferences } = inits
    if (
      fontPreferences != null &&
      (!Array.isArray(fontPreferences) || fontPreferences.some((family) => typeof family !== 'string'))
    ) {
      throw new Error(`fontPreferences must be an array of strings for monitor ${name}`)
    }
    if (val == null) throw new Error(`val expected for monitor ${name}`)
    const variableName = val.startsWith(legacyValPrefix) ? val.slice(legacyValPrefix.length) : val
    const monitor = new Monitor(name, {
      ...inits,
      id: id ?? runtimeId,
      mode,
      style: style != null && isMonitorStyle(style) ? style : defaultMonitorStyle,
      variableName
    })
    monitor.source = new ConfigSource(original, monitor.export())
    return monitor
  }

  clone(preserveId = false) {
    return new Monitor(this.name, {
      id: preserveId ? this.id : undefined,
      x: this.x,
      y: this.y,
      size: this.size,
      visible: this.visible,
      mode: this.mode,
      color: this.color,
      style: this.style,
      fontPreferences: this.fontPreferences,
      sliderMin: this.sliderMin,
      sliderMax: this.sliderMax,
      isDiscrete: this.isDiscrete,
      width: this.width,
      height: this.height,
      label: this.label,
      target: this.target,
      variableName: this.variableName
    })
  }

  export(preserveSource = false): RawMonitorConfig {
    // Follow spx's mode-specific configuration. Inactive mode settings are intentionally omitted;
    // if mode switching is added to the editor, preserve them across save/load as well.
    const config: RawMonitorConfig = {
      ...super.export(),
      type: 'monitor',
      ...(this.color != null ? { color: this.color } : {}),
      label: this.label,
      mode: this.mode,
      style: this.style,
      ...(this.fontPreferences != null ? { fontPreferences: [...this.fontPreferences] } : {}),
      target: this.target,
      val: this.variableName,
      ...(this.mode === 3 ? { sliderMin: this.sliderMin, sliderMax: this.sliderMax, isDiscrete: this.isDiscrete } : {}),
      ...(this.mode === 4 ? { width: this.width, height: this.height } : {})
    }
    return preserveSource && this.source != null ? this.source.update(config) : config
  }
}
