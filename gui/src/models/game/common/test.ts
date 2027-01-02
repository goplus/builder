import { FS } from '../../common/fs'
import { GameProject } from '../project'
import { Sound } from '../sound'
import { Backdrop } from '../backdrop'
import { Monitor } from '../widget/monitor'
import { Sprite } from '../sprite'
import { Costume } from '../costume'
import { Animation } from '../animation'
import { mockFile } from '../../common/test'

export function makeGameProject() {
  const project = new GameProject(new FS())
  const sound = new Sound(new FS(), 'sound', mockFile())
  project.addSound(sound)

  const backdrop = new Backdrop(new FS(), 'backdrop', mockFile())
  project.stage.addBackdrop(backdrop)
  const widget = new Monitor('monitor', {
    x: 10,
    y: 20,
    label: 'Score',
    variableName: 'score'
  })
  project.stage.addWidget(widget)

  const sprite = new Sprite(new FS(), 'MySprite')
  const costume = new Costume(new FS(), 'default', mockFile())
  sprite.addCostume(costume)
  const animationCostumes = Array.from({ length: 3 }, (_, i) => new Costume(new FS(), `a${i}`, mockFile()))
  const animation = Animation.create('default', animationCostumes)
  sprite.addAnimation(animation)
  project.addSprite(sprite)
  return project
}
