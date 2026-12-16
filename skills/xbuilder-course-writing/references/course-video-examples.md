# 知识点视频文案对照

按课次汇集视频截图、视频画面原文、对应代码和新版文案，便于逐课核对与修改。

[来源：XBuilder 文案指南 · Code Lita](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/course-concept-video-copy.html)

## 第1课：认识 Copilot

![第 1 课视频原画面](../assets/course-concept-video-copy/lesson-1.png)

### 视频画面原文

游戏目标

松鼠收集的蘑菇和松果被另一只松鼠抢走了，

帮助松鼠重新收集蘑菇和松果。

### 新版视频文案

课程任务

森林中的松鼠收集的蘑菇和松果被另一只松鼠 Nico抢走了，接下来<br>
用代码指挥松鼠，帮它重新收集蘑菇和松果。

## 第14课：直接走到目标

![第 14 课视频原画面](../assets/course-concept-video-copy/lesson-14.png)

### 视频画面原文

1  `stepTo` `Mushroom`

`Pinecone`

`Mushroom`

松鼠走向蘑菇（`Mushroom`）

### 新版视频文案

`stepTo` 表示移动到指定目标的位置。<br>
这里目标是 `Mushroom`（蘑菇），所以松鼠会移动到蘑菇那里。

### 对应代码

```spx
stepTo Mushroom
```

## 第16课：面向目标

![第 16 课视频原画面](../assets/course-concept-video-copy/lesson-16.png)

### 视频画面原文

1  `turnTo` `Mushroom`

`Pinecone`

`Mushroom`

松鼠面向蘑菇（`Mushroom`），位置不变

### 新版视频文案

`turnTo` 表示转身面向指定目标。<br>
这里目标是 `Mushroom`（蘑菇），所以松鼠会转身面向蘑菇，位置不变。

### 对应代码

```spx
turnTo Mushroom
```

## 第19课：谁在行动

![第 19 课视频原画面](../assets/course-concept-video-copy/lesson-19.png)

### 视频画面原文

1  `Boat.step` 120

在松鼠的代码中写入 `Boat.step` 120，再点「运行」，

小船会沿当前朝向前进 120 步。

让小船沿当前朝向前进 120 步

### 新版视频文案

`step` 表示沿当前朝向前进，前面的对象名说明谁来行动。<br>
这里写的是 `Boat`（小船），所以是小船前进120步。

### 对应代码

```spx
Boat.step 120
```

## 第21课：调转船头

![第 21 课视频原画面](../assets/course-concept-video-copy/lesson-21.png)

### 视频画面原文

1  `Boat.turn` 180

在松鼠的代码中写入 `Boat.turn` 180，再点「运行」，

观察船头的朝向。

`Boat.turn` 180 让小船转过 180°，朝向相反的方向。

### 新版视频文案

`turn` 表示旋转指定角度。<br>
这里行动的是 `Boat`（小船），角度是180度，所以小船会原地转半圈，船头朝向相反方向。

### 对应代码

```spx
Boat.turn 180
```

## 第43课：用变量控制前进距离

![第 43 课视频原画面](../assets/course-concept-video-copy/lesson-43.png)

### 视频画面原文

1  `var` `distance` `float64` = 120

2  `step` `distance`

创建一个叫 `distance` 的变量，存入数值 120。

`var` 表示创建变量，`float64` 表示可存整数和小数，这两处不用改。

`step` 读取 `distance` 的数值，让松鼠按这个距离前进。

前进距离 120 步

### 新版视频文案

`var` 用来创建变量，`distance` 是一个变量名，`float64` 表示它能存整数和小数，120则是变量的数值

`step` 会读取 `distance` 的数值，所以松鼠会沿当前朝向前进120步。

### 对应代码

```spx
var distance float64 = 120
step distance
```

## 第44课：先说文字，再报距离

![第 44 课视频原画面](../assets/course-concept-video-copy/lesson-44.png)

### 视频画面原文

1  `var` `distance` `float64` = 120

2  `say` `distance`

1  `var` `distance` `float64` = 120

2  `say` "大丰收了"

有无引号的区别

说出变量的值（无引号）

`say` `distance` 说出变量当前保存的数值。例如，变量值为 240 时，说出 240。

说出文字（有引号）

`say` "`distance`" 说出引号中的文字 `distance`。可以把引号中的文字改为「你好」等内容。

240

大丰收了

### 新版视频文案

`say` 表示说出

不带引号时说出的是变量当前的值，如`say` `distance`表示松鼠说120<br>
带引号时说出的是文字，如`say` “`distance`”表示松鼠说`distance`。“`distance`”还可以替换为「你好」、「大丰收了」。

画面同步：分段展示 `say` "大丰收了" 和 `say` `distance`。若初始值保留120，数字气泡也应显示120；原图中的240需同步调整。

### 对应代码

```spx
var distance float64 = 120
say "大丰收了"
say distance
```

## 第49课：测量到目标的距离

![第 49 课视频原画面](../assets/course-concept-video-copy/lesson-49.png)

### 视频画面原文

1  `step` `distanceTo(Mushroom)`

`distanceTo (Mushroom)`

到蘑菇的距离

### 新版视频文案

`distanceTo` 用来测量角色到指定目标的距离。<br>
这里目标是 `Mushroom`（蘑菇），`step` 会用量出的距离，让松鼠沿当前朝向前进到蘑菇位置。

### 对应代码

```spx
step distanceTo(Mushroom)
```

## 第56课：把目标放在一起

![第 56 课视频原画面](../assets/course-concept-video-copy/lesson-56.png)

### 视频画面原文

1  `var` `mushrooms` `[]item` = [`MushroomA`, `MushroomB`]

创建一个叫 `mushrooms` 的数组，

`var` 表示创建变量，`[]item` 表示一组物品，这两处不用改。

括号里添加 `MushroomA`,`MushroomB` 两朵蘑菇，用英文逗号隔开。

`mushrooms`

`MushroomA`

`MushroomB`

### 新版视频文案

数组就是把多个数据按顺序存放在一起

这里的`mushrooms` 是给数组的名字；`[]item`\`表示里面存放的是物品，\``MushroomA`\` 和 `MushroomB` 表示数组内存放的物品是什么，所以这里的数组就表示`MushroomA`\` 和 `MushroomB` 都被放在`mushrooms`这个数组里。

### 对应代码

```spx
var mushrooms []item = [MushroomA, MushroomB]
```

## 第57课：数组中的编号

![第 57 课视频原画面](../assets/course-concept-video-copy/lesson-57.png)

### 视频画面原文

1  `var` `mushrooms` `[]item` = [`MushroomA`, `MushroomB`]

数组内的编号是从编号 0 开始

`mushrooms`

`MushroomA`

`MushroomB`

编号0：`mushroom[0]`

编号1：`mushroom[1]`

### 新版视频文案

数组中编号是用于对应数组中的内容，编号从0开始。<br>
这里 [0] 对应的是第一朵蘑菇`MushroomA`，[1] 对应第二朵`MushroomB`。

画面同步：原图下方的 `mushroom[0]`、`mushroom[1]` 应统一改为 `mushrooms[0]`、`mushrooms[1]`，与上方数组名保持一致。

### 对应代码

```spx
var mushrooms []item = [MushroomA, MushroomB]
```

## 第62课：第一次逐个处理

![第 62 课视频原画面](../assets/course-concept-video-copy/lesson-62.png)

### 视频画面原文

1  for v in `mushrooms` {

2      `stepTo` v

3  }

`for...in` 是一种循环写法，按数组顺序，对每朵蘑菇执行花括号里的动作，

v 表示当前处理的蘑菇，每次代表一朵。

`stepTo` v 表示让松鼠走到 v 所代表的蘑菇。

`mushrooms`

`Mushroom1`

`Mushroom2`

`Mushroom3`

v → `Mushroom3`

### 新版视频文案

`for...in` 是一种循环写法，表示会依次取出数组里的每一项，执行花括号里的动作。<br>
这里 v 代表 `mushrooms`数组中当前这朵蘑菇，`stepTo` v 代表让松鼠走到它那里，所以松鼠会依次走到每一个蘑菇的位置上。

### 对应代码

```spx
for v in mushrooms {
    stepTo v
}
```

## 第69课：按下方向键行动

![第 69 课视频原画面](../assets/course-concept-video-copy/lesson-69.png)

### 视频画面原文

1  `onKey` `KeyRight`, => {

2      `turnTo` Right

3      `step` 20

4  }

代码表

代码表示每按一次右方向键，松鼠就向右前进 20 步

### 新版视频文案

`onKey` 表示按下指定按键时，执行花括号里的代码。<br>
这里 `KeyRight` 是右方向键，所以每按一次，松鼠就先面向右边，再前进20步。

### 对应代码

```spx
onKey KeyRight, => {
    turnTo Right
    step 20
}
```
