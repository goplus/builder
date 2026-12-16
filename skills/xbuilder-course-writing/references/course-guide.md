# 课程场景示例

本文件收录 XBuilder 文案指南 v343 的课程句式、案例和展开后的原文。起草、审稿时按本课的场景选用对应句式。「查看原文」中的文字供比对，候选写法见案例正文。[完整版指南](https://github.com/goplus/builder/blob/dev/docs/develop/ui-writing-guidelines-full.zh.md#popup-copy-structure)

- [弹窗文案结构](#popup-copy-structure) · [课程开始前](#pdf-section-16) · [课程中](#pdf-section-20) · [课程完成](#pdf-section-23)
- [场景气泡](#scene-bubbles) · [精灵对话](#pdf-section-29) · [课程提示](#pdf-section-30)
- [代码注释](#teaching-code-comments) · [知识点视频脚本](#course-concept-video-script)

<a name="popup-copy-structure"></a>

<picture>
  <source media="(max-width:600px)" srcset="../assets/popup-structure-mobile.svg">
  <img src="../assets/popup-structure.svg" alt="弹窗文案结构。课程开始前，场景结果（按需） → 下一步。课程中，当前状态 → 未满足的本课要求（若有） → 下一步。课程完成，成果 → 复盘知识点或做法（按需） → 后续衔接（按需）。">
</picture>

<a name="pdf-section-16"></a>

### 课程开始前

<strong>文案结构：</strong>场景结果（按需） → 下一步

<a name="sentence-reference-pre"></a>

<details>
<summary>常用句式与案例</summary>

- <strong>场景结果：</strong>说清要在场景里达成什么。没有需要单独交代的结果，就不写。
- <strong>下一步：</strong>说清学员接下来要做什么。按主要操作分为三种：**观察代码运行结果、修改已有代码、补写缺少的代码**。

<a name="sentence-reference-pre-results"></a>

#### 1. 先写场景结果，再写下一步

##### 先运行观察，再修改

**句式**　让松鼠〔完成什么任务〕。先运行已有代码，观察〔什么〕。再修改〔什么〕。<br>需要对比时，补一句「重新运行，对比〔什么〕」。

**案例** · 第 7 课

> 让松鼠后退，捡到松果。先运行已有代码，观察移动方向。再把 `step` 后面的数字改成负数，重新运行，对比两次的移动方向。

<details>
<summary>查看原文</summary>

> 松果在 Lita 身后。试试给 `step` 一个负数，让 Lita 后退。

来源：[单元审核表 · U1-07-036](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/xbuilder-course-copy-unit-1.html)

</details>

##### 看完视频后修改

如果学员要先看引导视频，再动手操作，就在操作前写「看完视频后」。

**句式**　让松鼠〔完成什么任务〕。看完视频后，〔要做什么〕。

**案例** · 第 43 课

> 让松鼠按变量记录的距离前进，收集前方的蘑菇。看完视频后，调整 `distance` 的数值，再运行。

<details>
<summary>查看原文</summary>

> 让松鼠按变量记录的距离前进，收集前方的蘑菇。调整 `distance` 的初始值，再运行。

来源：[单元审核表 · U6-43-002](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/xbuilder-course-copy-unit-6.html)

</details>

##### 按代码注释补写

**句式**　让松鼠〔完成什么任务〕。按代码注释〔修改或补写代码〕，再运行。

**案例** · 第 35 课

> 让松鼠只在蘑菇成熟时收集它。按代码注释补写代码，再运行。

<details>
<summary>查看原文</summary>

> 让松鼠只在蘑菇成熟时收集它。写出对 `Mushroom` 的成熟判断和对应的收集动作。

来源：[单元审核表 · U5-35-R002](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/xbuilder-course-copy-unit-5.html)

</details>

##### 观察路线，再补写

**句式**　让松鼠〔完成什么任务〕。观察〔什么〕，补写〔哪部分代码〕。

**案例** · 第 29 课

> 让松鼠沿路线前进。观察路线，补写循环中需要重复的前进和转向代码。

<details>
<summary>查看原文</summary>

本轮修改前

> 补全循环中要重复的动作。观察路线，补写前进和转向代码。

单元审核表原文

> 补全循环中每一轮的动作，让 Lita 沿树丛的三条边收齐 3 样果实。

来源：[单元审核表 · U4-29-074](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/xbuilder-course-copy-unit-4.html)

</details>

##### 先交代背景，再引导补写

如果知道松鼠到了哪里、遇到了什么，能帮助学员理解接下来的任务，就先交代一句。

**句式**　松鼠〔来到了哪里／遇到了什么〕，要〔完成什么任务〕。〔接下来做什么〕。

**案例** · 第 56 课

> 松鼠回到了储藏区，要把三朵蘑菇记进同一份清单。看完视频后，先运行看看清单里有哪些蘑菇，再按代码注释补全清单。

<details>
<summary>查看原文</summary>

> Lita 回到储藏区，要给蘑菇建一份数组清单。先运行看看清单上有谁，再把第三朵蘑菇也补进去。

来源：[单元审核表 · U7-56-002](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/xbuilder-course-copy-unit-7.html)

</details>

<a name="sentence-reference-pre-actions"></a>

#### 2. 直接写下一步

##### 观察代码运行结果

###### 运行后观察

**句式**　点击「运行」，观察〔什么〕。

**案例** · 第 2 课

> 点击「运行」，观察松鼠的动作。

<details>
<summary>查看原文</summary>

> 代码已经准备好了。找到「运行」按钮并运行项目，观察舞台上的变化。

来源：[单元审核表 · U1-02-009](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/xbuilder-course-copy-unit-1.html)

</details>

###### 保持代码不变，对比两种情况

**句式**　保持代码不变，运行两次。对比〔两种情况下的什么〕。

**案例** · 第 33 课

> 保持代码不变，运行两次。对比蘑菇成熟和未成熟时，它怎么回答，以及松鼠能不能收集到它。

<details>
<summary>查看原文</summary>

> 点「运行」，看看蘑菇怎样回答、松鼠能否收集到它。保持代码不变，二次运行，比较成熟和未成熟这两种情况。

来源：[单元审核表 · U5-33-R002](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/xbuilder-course-copy-unit-5.html)

</details>

</details>

<a name="pdf-section-20"></a>

### 课程中

<strong>文案结构：</strong>当前状态 → 未满足的本课要求（若有） → 下一步

<a name="sentence-reference-during"></a>

<details>
<summary>常用句式与案例</summary>

已确认的问题直接说；原因未确认时，给具体检查方向。状态和未满足的要求可以合写；确实需要重新运行时，才提醒「再运行一次」。

#### 已完成一部分，但本课要求尚未满足

**句式**　〔已经完成了什么〕。本课还需要〔完成什么要求〕。检查〔什么〕。

**案例**　第 34 课

> 蘑菇收集到了。本课还需要用成熟判断控制收集。检查判断条件和收集动作。

<details>
<summary>查看原文</summary>

> 收集已完成，请检查条件与动作的对应关系，再运行。

来源：[单元审核表 · NEW-U5-34-EMPTY](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/xbuilder-course-copy-unit-5.html)

</details>

#### 任务尚未完成

**句式**　〔什么〕还没有〔完成〕。检查〔什么〕，再运行一次。

**案例**　第 56 课

> 清单还没有记全三朵蘑菇。检查清单中是否包含本课所有蘑菇，再运行一次。

<details>
<summary>查看原文</summary>

> 清单还漏记了一朵蘑菇。把第三朵也放进这一组吧。

来源：[单元审核表 · U7-56-006](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/xbuilder-course-copy-unit-7.html)

</details>

#### 本次收集失败

**句式**　松鼠〔遇到了什么〕，本次收集失败。检查〔什么〕，再运行一次。

**案例**　第 57 课

> 松鼠碰到了毒蘑菇，本次收集失败。对照清单顺序，检查 `turnTo` 和 `stepTo` 中的编号，再运行一次。

<details>
<summary>查看原文</summary>

> Lita 碰到了毒蘑菇晕倒了，本次收集失败。请对照清单顺序，确认编号对应的目标，避开毒蘑菇后重新运行。

来源：[单元审核表 · U7-57-006](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/xbuilder-course-copy-unit-7.html)

</details>

#### 系统暂时无法检查

**句式**　暂时无法检查〔什么〕。请〔做什么〕再试。

**案例**　第 34 课

> 暂时无法检查本次代码。请重新运行后再试。

<details>
<summary>查看原文</summary>

> 暂时无法检查代码。请重新运行、完成收集后再试。

来源：[单元审核表 · NEW-U5-34-SERVICE](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/xbuilder-course-copy-unit-5.html)

</details>

</details>

<a name="pdf-section-23"></a>

### 课程完成

<strong>文案结构：</strong>成果 → 复盘知识点或做法（按需） → 后续衔接（按需）

<a name="sentence-reference-complete"></a>

<details>
<summary>常用句式与案例</summary>

先说清本课实际完成了什么。按需复盘知识点或做法，可以与成果合写。需要引出下一项任务或下一段故事时，再写后续衔接。

#### 只需确认成果

**句式**　松鼠收集到了〔什么〕。／〔什么〕收齐了。<br>完成互动或观察时，也直接说明完成了什么；最后一课可以点明整个任务完成。

**案例**　第 15 课

> 松鼠收齐了三朵蘑菇。

<details>
<summary>查看原文</summary>

> 三朵蘑菇都收齐了！每条 `stepTo` 都指向了各自的目标。

来源：[单元审核表 · U2-15-012](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/xbuilder-course-copy-unit-2.html)

</details>

#### 需要回顾知识点

**句式**　〔完成了什么〕。〔知识点〕可以〔做什么〕。

**案例**　第 9 课

> 松鼠收集到了松果。`turn` 后面的数字可以设置具体的转向角度。

<details>
<summary>查看原文</summary>

> 数字角度确定了转向，Lita 沿路线收集了松果。

来源：[单元审核表 · U1-09-050](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/xbuilder-course-copy-unit-1.html)

</details>

#### 需要衔接故事

**句式**　〔完成了什么〕。接下来，松鼠要〔去哪里／做什么〕。

**案例**　第 61 课

> 散落的果实都放进对应篮子了。接下来，松鼠要再次出发，收集更多果实过冬。

<details>
<summary>查看原文</summary>

> 散落的物资都收齐并放进对应篮子了！这份清单帮 Lita 完成了储藏区的整理。接下来，Lita 要再次出发补充储备。

来源：[单元审核表 · U7-61-005](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/xbuilder-course-copy-unit-7.html)

</details>

</details>

<a name="chapter-bubble"></a>

<a name="scene-bubbles"></a>

### 场景气泡

写之前先弄清楚：这句话是角色在故事里说的，还是课程在帮助学员完成任务？

<a name="pdf-section-29"></a>

<details>
<summary>精灵对话</summary>

精灵对话：写角色在当下会说的话。比如松鼠问蘑菇熟了没有，蘑菇回答「还没熟」。

**礼貌请求**　第 32 课：松鼠请挡路的 Nico 让开。

> 麻烦让一让

来源：[单元审核表 · U5-32-026](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/xbuilder-course-copy-unit-5.html)

用「麻烦」让请求更客气。

**回应眼前的事**　第 70 课：按空格键后，松鼠对 Nico 说：

> Nico，别捣乱！

来源：[单元审核表 · U9-70-031](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/xbuilder-course-copy-unit-9.html)

**表达收获**　第 72 课：收集数量达到 8 且尚未失败时，松鼠说：

> 大丰收了

来源：[单元审核表 · U10-72-026](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/xbuilder-course-copy-unit-10.html)

**回答问题**　第 33 课：松鼠问蘑菇熟了没有，蘑菇按当时的状态回答。

> 「我熟了」／「还没熟呢」

来源：[第 33 课 Playground · `Mushroom.spx`](https://github.com/goplus/xbuilder-courses/blob/main/series/code-lita-playground/courses/%E9%97%AE%E4%B8%80%E9%97%AE%EF%BC%9A%E8%98%91%E8%8F%87%E7%86%9F%E4%BA%86%E5%90%97/files/project/Mushroom.spx#L1-L16)

</details>

<a name="pdf-section-30"></a>

<details>
<summary>课程提示</summary>

告诉学员刚发生了什么，或接下来可以做什么，不写精灵对话。

<strong>句式：</strong>有前置步骤时用「先〔完成哪一步〕」。观察用「看看〔什么〕」，排查用「检查〔什么〕」；只给当前需要的方向。

**直接操作**　第 69 课 · 原文：程序开始时，松鼠提示：

> 按上方向键出发

来源：[单元审核表 · U9-69-020](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/xbuilder-course-copy-unit-9.html)

**前置步骤**　第 41 课 · 原文：蘑菇成熟时，松鼠仍与它接触，蘑菇气泡提示：

> 先离开，再来收集

来源：[单元审核表 · U5-41-R013](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/xbuilder-course-copy-unit-5.html)

蘑菇已经成熟了，学员要做的是先离开、再回来，不是继续等。

**当前状态＋下一步**　第 72 课 · 原文：蘑菇已收齐、尚未入篮时，松鼠气泡提示：

> 蘑菇已收齐，请走到蘑菇篮

来源：[单元审核表 · U10-72-027](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/xbuilder-course-copy-unit-10.html)

</details>

<a name="chapter-comment"></a>

<a name="teaching-code-comments"></a>

### 代码注释

代码注释用于说明代码的作用，或引导学员观察、修改和补写代码。按学员需要做什么选择写法。

<details>
<summary>观察代码运行结果</summary>

**观察**　`// 点「运行」，看看［对象］怎样［行动或变化］。`

**观察案例**　第 14 课 · 原文

> `// 点击「运行」，观察松鼠怎样走到目标。`

来源：[第 14 课 Playground · `Lita.spx`](https://github.com/goplus/xbuilder-courses/blob/main/series/code-lita-playground/courses/%E7%9B%B4%E6%8E%A5%E8%B5%B0%E5%88%B0%E7%9B%AE%E6%A0%87/files/project/Lita.spx#L1)

**比较**　`// 点「运行」，比较［情况 A］和［情况 B］时的［结果］。`

**比较案例**　第 33 课 · 原文保留

> `// 点「运行」，比较蘑菇成熟和未成熟时的回答与收集结果。`

来源：[单元审核表 · U5-33-COMMENT-R010](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/xbuilder-course-copy-unit-5.html)

</details>

<details>
<summary>修改已有代码</summary>

**句式**　`// 把［具体位置的内容］改为［目标要求］。`

**案例**　第 50 课 · 原文

> `// 把 distanceTo 的测量目标改为蘑菇。`

来源：[第 50 课 Playground · `Lita.spx`](https://github.com/goplus/xbuilder-courses/blob/main/series/code-lita-playground/courses/%E6%8A%8A%E6%B5%8B%E9%87%8F%E7%BB%93%E6%9E%9C%E5%AD%98%E8%BF%9B%E5%8F%98%E9%87%8F/files/project/Lita.spx#L1-L2)

</details>

<details>
<summary>补写缺少的代码</summary>

**句式**　`// 在［位置］补写［要完成的动作］的代码。`

<br>注释紧邻补写位置时，可以省略位置。

**案例**　第 26 课 · 原文

> `// 在转向前补写前进动作`

来源：[第 26 课 Playground · `Lita.spx`](https://github.com/goplus/xbuilder-courses/blob/main/series/code-lita-playground/courses/%E9%87%8D%E5%A4%8D%E5%A4%9A%E5%B0%91%E6%AC%A1/files/project/Lita.spx#L1-L5)

</details>

<details>
<summary>解释代码的含义或规则</summary>

**句式**　`// ［代码或变量］表示［含义］。`

**或**　`// ［条件成立］时，［会发生什么］。`

**案例**　第 69 课 · 原文

> `// 按下上方向键时，向上前进 20。`

来源：[第 69 课 Playground · `Lita.spx`](https://github.com/goplus/xbuilder-courses/blob/main/series/code-lita-playground/courses/%E6%8C%89%E4%B8%8B%E6%89%8D%E8%A1%8C%E5%8A%A8/files/project/Lita.spx#L6-L10)

</details>

<a name="chapter-concept-video"></a>

<a name="course-concept-video-script"></a>

### 知识点视频脚本

<strong>文案结构：</strong>讲清新知识是什么 → 说清它解决什么问题、什么时候用 → 用一个例子演示怎么用。

<strong>结构怎么用：</strong>用一段代码举例，说清关键对象或参数，以及运行后会看到什么。可以用课里已有的代码，不必逐行讲解。

**案例**　第 16 课《面向目标》

> `turnTo` 表示转身面向指定目标。想让松鼠转身、但留在原地时，可以用它。比如单独运行 `turnTo Mushroom`，松鼠会转身面向蘑菇，位置不变。

[查看 12 课的视频文案对照](course-video-examples.md)
