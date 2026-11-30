# XBuilder 文案指南

[打开 PDF](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/XBuilder-writing-guide.pdf?v=9c7430c8865b) · [课程文案审核提示词](#review-prompt-dialog) · [编辑器场景文案审核提示词](#ide-review-prompt-template)

**仓库版文案 Skill**　备课时，`$xbuilder-course-writing` 可以根据课程大纲和本课知识点起草文案，也可以检查作者已有的稿件。设计编辑器功能时，`$xbuilder-editor-writing` 可以根据产品需求起草或检查界面文字。仓库入口见[开发文档](./index.md#frontend-development)。下文两处 ZIP 安装说明保留了网站 v343 发布时的试用包名称。

<details open>
<summary>章节目录</summary>

- [指南的制定与使用](#section-3)
  - [写作检查清单](#section-35)
- [文案指南框架](#section-9)
  - [产品人格](#section-11)
  - [表达风格](#section-14)
  - [语气调整](#section-24)
- [课程场景示例](#pdf-section-15)
  - [弹窗文案结构](#popup-copy-structure)
  - [课程开始前](#pdf-section-16)
  - [课程中](#pdf-section-20)
  - [课程完成](#pdf-section-23)
  - [场景气泡](#scene-bubbles)
    - [精灵对话](#pdf-section-29)
    - [课程提示](#pdf-section-30)
  - [代码注释](#teaching-code-comments)
  - [知识点视频脚本](#course-concept-video-script)
- [编辑器场景示例](#pdf-section-32)
  - [操作前确认](#editor-confirmation)
    - [确认弹窗文案结构](#ide-dialog-writing)
    - [运行前提醒](#ide-code-error)
    - [导入项目](#ide-import-project)
    - [退出课程](#ide-exit-course)
    - [离开他人项目](#ide-leave-project)
  - [输入与校验](#ide-more-examples)
    - [创建项目](#ide-create-project)
  - [引导与排查](#editor-guidance)
    - [Copilot 欢迎区](#ide-copilot-greeting)
    - [编辑器诊断](#ide-editor-diagnostic)
  - [状态反馈](#editor-status)
    - [素材库空状态](#ide-asset-empty)
    - [自动保存](#editor-autosave)
  - [文案自查](#ide-copy-check-heading)
- [社区场景示例](#community-examples)
  - [项目详情 · 复制链接](#community-copy-link)

</details>

<a name="chapter-use"></a>

本文说明产品人格、表达风格和语气的关系，解释表达风格的四种特质及语气调整的边界，再通过具体场景验证。

<a name="section-3"></a>

## 指南的制定与使用

**结合产品实际**

本指南借鉴 Apple UX Writing 的方法，结合 XBuilder 的产品人格、使用场景和实际能力制定，并通过课程和编辑器案例检验。

**遵循文案指南**

**适用范围**　本指南适用于 XBuilder 的所有界面文案，包括编辑器、课程和社区页面。

**表达与语气**　产品人格和表达风格保持一致，语气随情境调整。

**课程文案**　同类场景沿用相同的文案结构和用词，具体任务信息随课程变化。经过多次练习，学员能逐渐熟悉各类卡片，大致复述文案，并知道下一步可以做什么。

<a name="section-35"></a>

### 写作检查清单

1. 确认事实：用户在做什么？实际发生了什么？产品能确认哪些信息？
2. 明确需要：用户此时需要知道什么，才能理解结果或作出选择？
3. 调整语气：信息需要多详细？引导到什么程度？情绪表达应当多强？
4. 检查表达：是否清楚、可靠、尊重、实用？是否给用户留下选择和尝试的空间？
5. 修改文字：保留必要信息，删除无用或重复表达，统一动作表述。
6. 统一名称：核对指代、范围和界面名称。同一对象或功能在 XBuilder 各处用同一个名称。区分对象时用具体名称，统称时说清范围。提到按钮或菜单项时，沿用界面名称。

<a name="course-wording"></a>

**课程文案用词规范**　[附录一：常用动作词](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/course-action-words.html)

<a name="chapter-style"></a>

<a name="section-9"></a>

## 文案指南框架

[![保持表达一致，按情境调整语气：表达方针、语气调整与课程和编辑器场景应用，并检验文案是否符合表达方针、用户是否知道发生了什么以及接下来能做什么。](./ui-writing-guidelines-assets/framework-20261109.png)](./ui-writing-guidelines-assets/framework-20261109.png)

[放大查看 ↗](./ui-writing-guidelines-assets/framework-20261109.png)

<a name="section-11"></a>

### 产品人格

XBuilder 的产品人格为「亦师亦友」：一位可靠的创作伙伴、一位引导学习的老师。

作为创作伙伴，XBuilder 平等沟通，提供可靠的支持，尊重用户的想法和选择；作为老师，它解释问题、引导思考，帮助用户理解，并留出自主尝试的空间。

<a name="section-14"></a>

### 表达风格

清楚、可靠、尊重、实用。

<a name="section-16"></a>

#### 清楚

具体说清任务、状态、问题或操作后果，删掉重复和无关的信息。

<a name="section-18"></a>

#### 可靠

直接说已确认的事实，不把推测当成结论。

<a name="section-20"></a>

#### 尊重

把判断和选择留给用户。

<a name="section-22"></a>

#### 实用

提供用户当前任务需要的信息。需要引导时，说清可以检查什么，或接下来可以做什么。

<a name="section-24"></a>

### 语气调整

<a name="section-26"></a>

#### 信息详略

普通操作成功时，简短确认。任务开始时说清条件，出问题时说明已知情况，有损失风险时说清后果。

<a name="section-28"></a>

#### 引导深度

说清已确认的问题。原因不明时给线索。学员能继续时，留出探索空间。反复卡住时，再给更具体的检查方向。

<a name="section-30"></a>

#### 情绪表达

普通反馈说清结果，重要成果可适度庆祝。失败时按影响调整语气，涉及不可恢复的损失时冷静说清后果。

<a name="section-33"></a>

#### 提示方式

文字与画面、音效和状态变化配合，补充用户还需要知道的结果、原因或后果。提示何时出现、是否打断操作，需要结合产品交互决定。

<a name="scene-examples"></a>

<a name="chapter-popup"></a>

<a name="pdf-section-15"></a>

## 课程场景示例

分单元整理：[Code Lita 课程文案 1-10 单元](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/xbuilder-course-copy-1-10.html)。

<a name="course-copy-skill"></a>

<details>
<summary>用 Codex 审核课程文案 [WIP]</summary>

审核 Code Lita 课程弹窗、角色对话、课程提示和教学代码注释。 [下载 Skill 试用包（ZIP）](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/assets/skills/xbuilder-course-copy-audit-preview.zip)

<strong>安装：</strong>解压，把整个 `xbuilder-course-copy-audit` 文件夹放到目标仓库根目录的 `.agents/skills/` 下。已有同名 Skill 时先保留原版。用 Codex 打开该仓库并新建会话，输入 `$`，确认能选到 `xbuilder-course-copy-audit`。

<strong>验收指令：</strong>

> 使用此 Skill 审核当前版本 Code Lita Playground 第 33 课《问一问：蘑菇熟了吗》的课前、课中和完成提示。逐项给出触发条件、原文、判断和依据；有教学代码注释也一并核对。不改代码，不提交 PR。

<strong>通过标准：</strong>能区分 Playground 和引导版；说明为什么要保持代码不变并比较两种状态；没有实测的触发条件不写成已实测。

</details>

<a name="popup-copy-structure"></a>

<picture>
  <source media="(max-width:600px)" srcset="./ui-writing-guidelines-assets/popup-structure-mobile.svg">
  <img src="./ui-writing-guidelines-assets/popup-structure.svg" alt="弹窗文案结构。课程开始前，场景结果（按需） → 下一步。课程中，当前状态 → 未满足的本课要求（若有） → 下一步。课程完成，成果 → 复盘知识点或做法（按需） → 后续衔接（按需）。">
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

[查看 12 课的视频文案对照](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/course-concept-video-copy.html)

<a name="ide-examples"></a>

<a name="chapter-ide"></a>

<a name="pdf-section-32"></a>

## 编辑器场景示例

以下示例和对照图整理自《[XBuilder 编辑器文案场景](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/ide-copy-audit/index.html)》。

<a name="ide-copy-skill"></a>

<details>
<summary>用 Codex 审核编辑器文案 [WIP]</summary>

审核编辑器中英文菜单、弹窗、表单和反馈。[下载 Skill 试用包（ZIP）](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/assets/skills/xbuilder-editor-copy-preview.zip)

<strong>安装：</strong>解压，把整个 `xbuilder-editor-copy` 文件夹放到目标仓库根目录的 `.agents/skills/` 下。已有同名 Skill 时先保留原版。用 Codex 打开该仓库并新建会话，输入 `$`，确认能选到 `xbuilder-editor-copy`。

<strong>验收指令：</strong>

> 使用此 Skill 审核当前版本的「另存为我的项目」。分开列出菜单入口和弹窗提交按钮的中英文原文、修改建议与处理状态，并核对普通新建和 Remix。注明分支或提交，以及是源码核对还是界面实测。不改代码，不提交 PR。

<strong>通过标准：</strong>按所查版本记录按钮原文；只在另存弹窗判断是否用「保存 / Save」，不把建议写成线上原文。

</details>

<a name="editor-confirmation"></a>

### 操作前确认

<a name="ide-dialog-writing"></a>

#### 确认弹窗文案结构

<a name="ide-modal-anatomy-caption"></a>

**以运行前提醒为例**

![确认弹窗文案结构](./ui-writing-guidelines-assets/ide-modal-anatomy.png)

- **标题**　写用户需要确认的信息。<br>!　代码中存在错误
- **正文**　不重复标题，说清继续操作的后果；需要排查时，指出从哪里查。<br>项目可能无法正常运行。建议先检查相关文件：Squirrel。
- **按钮**　写点击后的实际动作。<br>取消　仍要运行

<a name="ide-code-error"></a>

#### 运行前提醒

<strong>为什么改：</strong>标题已说明代码有错。正文只补充运行风险和要检查的文件。

[![代码错误，左为修改前，右为修改建议示意](./ui-writing-guidelines-assets/run-warning-comparison.svg)](./ui-writing-guidelines-assets/run-warning-comparison.svg)

[![代码错误修改前](./ui-writing-guidelines-assets/figure-14-before.png)](./ui-writing-guidelines-assets/figure-14-before.png)

[![代码错误修改建议示意](./ui-writing-guidelines-assets/run-warning-proposed.svg)](./ui-writing-guidelines-assets/run-warning-proposed.svg)

[查看大图](./ui-writing-guidelines-assets/run-warning-comparison.svg)

<details>
<summary>查看文案对照</summary>

| 界面位置 | 原文 | 修改后 |
| --- | --- | --- |
| 标题 | 代码中存在错误<br>Error exists in code | 代码中存在错误<br>Code errors |
| 正文 | 当前项目代码（{文件名列表}文件）中存在错误，项目可能无法正常运行，确定继续吗？<br>There are stills errors in the project code ({files}). The project may not run correctly. Are you sure to continue? | 项目可能无法正常运行。建议先检查相关文件：{文件名列表}。<br>The project may not run correctly. Check the code in {files} first. |
| 次按钮 | 取消<br>Cancel | 保留原文 |
| 主按钮 | 确认<br>Confirm | 仍要运行<br>Run anyway |

来源：[RUN03 · 标题](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/ide-copy-audit/code-run-debug.html#guide-run03-title)、[RUN03 · 正文](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/ide-copy-audit/code-run-debug.html#guide-run03-body)、[RUN03 · 次按钮](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/ide-copy-audit/code-run-debug.html#guide-run03-cancel)、[RUN03 · 主按钮](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/ide-copy-audit/code-run-debug.html#guide-run03-confirm)

</details>

<a name="ide-import-project"></a>

#### 导入项目

<strong>为什么改：</strong>按钮只打开文件选择器，所以写「选择文件」。正文说明导入成功后，当前项目内容会被替换。

[![导入项目，左为修改前，右为修改建议示意：导入的文件内容将替换当前项目内容。按钮为取消和选择文件。](./ui-writing-guidelines-assets/figure-16.png)](./ui-writing-guidelines-assets/figure-16.png)

[![导入项目修改前](./ui-writing-guidelines-assets/figure-16-before.png)](./ui-writing-guidelines-assets/figure-16-before.png)

[![导入项目修改建议示意：导入的文件内容将替换当前项目内容。按钮为取消和选择文件。](./ui-writing-guidelines-assets/figure-16-after.png)](./ui-writing-guidelines-assets/figure-16-after.png)

[查看大图](./ui-writing-guidelines-assets/figure-16.png)

<details>
<summary>查看文案对照</summary>

| 界面位置 | 原文 | 修改后 |
| --- | --- | --- |
| 标题 | 导入项目文件<br>Import project file | 保留原文 |
| 正文 | 当前项目中的内容将被导入项目文件的内容覆盖，确定继续吗？<br>Existing content of current project will be replaced with imported content. Are you sure to continue? | 导入的文件内容将替换当前项目内容。<br>Importing a file will replace the contents of the current project. |
| 主按钮 | 继续<br>Continue | 选择文件<br>Choose a file |
| 次按钮 | 取消<br>Cancel | 取消<br>Cancel |

来源：[L004](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/ide-copy-audit/project-management.html#guide-l004)、[L005](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/ide-copy-audit/project-management.html#guide-l005)、[L006](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/ide-copy-audit/project-management.html#guide-l006)、[SH05](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/ide-copy-audit/project-management.html#guide-sh05)

</details>

<a name="ide-exit-course"></a>

#### 退出课程

下图以练习课为例：退出后会返回系列课程。引导课退出后留在当前页，正文见对照表。

**修改前**

![退出课程 · 修改前](./ui-writing-guidelines-assets/exit-course-before.png)

> !　**退出课程**
>
> 当前课程的学习状态将被丢弃，确认继续吗？
>
> 取消　确认

**修改后示意**

![退出课程 · 修改后示意](./ui-writing-guidelines-assets/exit-course-after.png)

> !　**退出课程**
>
> 退出后会返回系列课程。未另存的练习修改不会保留。
>
> 取消　退出课程

<details>
<summary>查看文案对照</summary>

| 界面位置 | 原文 | 修改后 |
| --- | --- | --- |
| 标题 | 退出课程<br>Exit course | 退出课程<br>Exit course |
| 正文 · 练习课 | 当前课程的学习状态将被丢弃，确认继续吗？<br>The current course learning state will be discarded. Continue? | 退出后会返回系列课程。未另存的练习修改不会保留。<br>You’ll return to the course series. Any changes you haven’t saved as a separate project will be lost. |
| 正文 · 引导课 | 同练习课原文 | 你会留在当前页面。本课引导和当前 Copilot 对话将结束。<br>You’ll stay on this page. This guided course and your current Copilot chat will end. |
| 次按钮 | 取消<br>Cancel | 取消<br>Cancel |
| 主按钮 | 确认<br>Confirm | 退出课程<br>Exit course |

来源：[课程系统审核 · CS02 退出课程](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/ide-copy-audit/course-system.html#cs02-退出课程)。以上为审核采纳的建议，退出后的界面尚未实测。

</details>

<a name="ide-leave-project"></a>

#### 离开他人项目

离开前，正文提醒未保存的改动不会保留，按钮给出「继续编辑」和「离开」两个选择。

[![离开他人项目的原界面，提示未保存的改动不会保留，可继续编辑或离开](./ui-writing-guidelines-assets/figure-17-before.png)](./ui-writing-guidelines-assets/figure-17-before.png)

[查看大图](./ui-writing-guidelines-assets/figure-17-before.png)

来源：[L018](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/ide-copy-audit/project-management.html#guide-l018)、[L017](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/ide-copy-audit/project-management.html#guide-l017)、[L019](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/ide-copy-audit/project-management.html#guide-l019)、[L020](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/ide-copy-audit/project-management.html#guide-l020)

<a name="ide-more-examples"></a>

<a name="ide-english-writing"></a>

### 输入与校验

<a name="ide-create-project"></a>

#### 创建项目

项目名说明写清它会出现在哪里；校验提示列出允许输入的字符。

**修改前与修改建议**

[![创建项目原界面](./ui-writing-guidelines-assets/figure-13-before.png)](./ui-writing-guidelines-assets/figure-13-before.png)

[![项目名也会出现在项目链接中。仅限英文字母、数字、连字符（-）和下划线（_）。](./ui-writing-guidelines-assets/create-project-proposed-zh.svg)](./ui-writing-guidelines-assets/create-project-proposed-zh.svg)

<details>
<summary>查看文案对照</summary>

| 界面位置 | 原文 | 修改后 |
| --- | --- | --- |
| 项目名输入框上方 | 项目名同时也会用于项目 URL。<br>The project name will also be used in project URLs. | 项目名也会出现在项目链接中。<br>The project name also appears in the project link. |
| 输入不支持的字符时 | 项目名仅可包含字母、数字以及字符 - 和 \_。<br>The project name can only contain letters, digits, and the characters - and \_. | 仅限英文字母、数字、连字符（-）和下划线（\_）。<br>Use only A–Z, a–z, 0–9, hyphens (-), and underscores (\_). |

来源：[C05](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/ide-copy-audit/create-open.html#guide-c05)、[C09](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/ide-copy-audit/create-open.html#guide-c09)

</details>

<a name="editor-guidance"></a>

### 引导与排查

<a name="ide-copilot-greeting"></a>

#### Copilot 欢迎区

<strong>出现时机：</strong>打开 Copilot 面板，且没有当前会话时。

点击快捷问题后，系统会以用户的身份发送这条消息，所以要写成用户会问的话。

**修改前**

[![修改前的 Copilot 欢迎区，含推荐问题和输入框](./ui-writing-guidelines-assets/figure-18.png)](./ui-writing-guidelines-assets/figure-18.png)

[查看大图](./ui-writing-guidelines-assets/figure-18.png)

**修改后示意**

[![Copilot 欢迎区修改后示意：如何创建项目？我可以在这个页面做什么？](./ui-writing-guidelines-assets/copilot-greeting-proposed.svg)](./ui-writing-guidelines-assets/copilot-greeting-proposed.svg)

[查看大图](./ui-writing-guidelines-assets/copilot-greeting-proposed.svg)

<details>
<summary>查看文案对照</summary>

「修改后」是已采纳的建议，不表示已上线。[发行版 v1.16.2 源码](https://github.com/goplus/builder/blob/v1.16.2/gui/src/components/copilot/CopilotChat.vue#L23-L80)

| 界面位置 | 原文 | 修改后 |
| --- | --- | --- |
| 问候 | 你好，小伙伴<br>Hi, friend | 保留原文 |
| 能力提示 | 我可以帮助你了解并使用 XBuilder，尽管问！<br>I can help you with XBuilder, just ask! | 保留原文 |
| 第一个推荐问题 | XBuilder 可以做什么？<br>What can XBuilder do? | 保留原文 |
| 第二个推荐问题 | 如何创建一个新项目？<br>How to create a new project? | 如何创建项目？<br>How do I create a project? |
| 第三个推荐问题 | 介绍下这个页面有哪些功能。<br>Please describe the functions of this page. | 我可以在这个页面做什么？<br>What can I do on this page? |

来源：[CP01](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/ide-copy-audit/copilot-feedback.html#guide-cp01)、[CP02](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/ide-copy-audit/copilot-feedback.html#guide-cp02)、[CP03](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/ide-copy-audit/copilot-feedback.html#guide-cp03)、[CP04](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/ide-copy-audit/copilot-feedback.html#guide-cp04)、[CP05](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/ide-copy-audit/copilot-feedback.html#guide-cp05)

</details>

<a name="ide-editor-diagnostic"></a>

#### 编辑器诊断

<strong>文案结构：</strong>错误位置（可定位时） → 实际诊断 → 求助入口（按需）

点击「修复问题」会把错误位置和诊断发给 Copilot，不会直接改代码。

[![编辑器在第 2 行显示检测到的代码错误和原按钮「修复问题」](./ui-writing-guidelines-assets/figure-15.png)](./ui-writing-guidelines-assets/figure-15.png)

[查看大图](./ui-writing-guidelines-assets/figure-15.png)

来源：[API03](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/ide-copy-audit/code-run-debug.html#guide-api03)

<a name="editor-status"></a>

### 状态反馈

<a name="ide-asset-empty"></a>

#### 素材库空状态

当前分类为空<br>还没有素材

搜索或筛选无匹配<br>没有匹配的素材

<details>
<summary>查看文案对照</summary>

| 界面位置 | 原文 | 修改后 |
| --- | --- | --- |
| 素材库空结果提示 | 没有结果<br>No data | 当前分类为空：还没有素材<br>No assets yet<br>搜索或筛选无匹配：没有匹配的素材<br>No matching assets |

来源：[素材库审核 · AS-02](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/ide-copy-audit/assets-scene.html#guide-as-02-empty)

</details>

<a name="editor-autosave"></a>

#### 自动保存

用户改完代码，想知道改动有没有保存。把鼠标移到顶部项目名旁的云朵图标，就能看到当前状态。

**编辑器顶部 · 悬停示意**

![项目名旁的云朵图标，悬停提示待保存](./ui-writing-guidelines-assets/editor-save-pending.png)

> 我的项目　待保存

<strong>为什么这样写：</strong>还没开始保存时写「待保存」，开始后才写「保存中」。提示只说此刻做到哪一步。

来源：[项目管理审核 · L023–L027](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/ide-copy-audit/project-management.html#保存状态)。

<a name="ide-copy-check"></a>

<a name="ide-copy-check-heading"></a>

### 文案自查

<a name="ide-english-check"></a>

#### 英文自查

- <strong>术语：</strong>用英文软件里约定俗成的动词；同一个操作在入口、标题和反馈里用同一个词。<br>~~Modify project name~~ → `Rename project`
- <strong>句型和词序：</strong>状态提示说清发生了什么；会以用户身份发出去的问题，用用户的口吻问。<br>~~operation timeout~~ → `Operation timed out`<br>~~How to create a new project?~~ → `How do I create a project?`
- <strong>语法和拼写：</strong>核对冠词、品牌大小写，以及代入实际数量后的单复数。<br>`an animation` · `Copilot`<br>`Liked by 1 user` / `Liked by {count} users`

<a name="ide-punctuation-check"></a>

<a name="ide-punctuation-heading"></a>

#### 标点自查

- <strong>引号：</strong>给名称加引号时，中文用双引号 “ ”，英文用半角双引号 "。<br>中文　`撤销“移动精灵”`<br>英文　`Undo "Move sprite"`
- <strong>句号：</strong>完整句子加句号，短语不加。<br>中文　`请输入项目名。` / `删除`<br>英文　`Enter a project name.` / `Delete`
- <strong>错误原因：</strong>与操作失败提示拼接时，不加句末标点；英文括号内的原因以小写开头，专有名词除外。<br>`Failed to load project (item not found)`
- <strong>菜单省略号：</strong>选中后还需要输入、选择或确认时，加三个点 `...`；立即执行、跳转或显示时不加。这条规则只用于菜单项。

<a name="chapter-community"></a>

<a name="community-examples"></a>

## 社区场景示例

<a name="community-copy-link"></a>

### 项目详情 · 复制链接

在社区项目详情里分享项目，点击「复制链接」后，反馈只说明复制成功或失败。复制成功不代表对方有访问权限。

**复制结果提示 · 文案示意**

![复制结果提示 · 文案示意](./ui-writing-guidelines-assets/community-copy-result.png)

> ✓　分享链接已复制到剪贴板
>
> !　分享链接复制到剪贴板失败

来源：[L067 · 复制成功](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/ide-copy-audit/project-management.html#l067-复制链接成功)、[L066 · 复制失败](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/ide-copy-audit/project-management.html#l066-复制链接失败)。示意保留原文。

<a name="review-prompt-dialog"></a>

## 课程文案审核提示词

复制后，连同课程原文、相关内容及触发条件一起提供。

````text
请依据以下规则审核 XBuilder 课程文案。逐条对照课程内容、原文及实际触发条件，先确认文案出现的场景和能确认的事实，再给出修改建议。依据不足的内容标为「待核实」，说明缺少什么依据，不补造事实、原因、课程要求或触发条件。

共同要求
遵循指南的表达风格，保留以下定义：
• 清楚：具体说清任务、状态、问题或操作后果，删掉重复和无关的信息。
• 可靠：直接说已确认的事实，不把推测当成结论。
• 尊重：把判断和选择留给用户。
• 实用：提供用户当前任务需要的信息。需要引导时，说清可以检查什么，或接下来可以做什么。
同类场景的表达一致；只说课程和触发条件能确认的事实，不把猜测当原因。同一对象、功能和动作使用一致名称；提到按钮或菜单项时，沿用界面名称。

弹窗
• 课程开始前：场景结果（按需） → 下一步。需要单独交代场景里要达成什么时，先写场景结果，再写下一步；否则直接写下一步。按学员主要要做的事，归为「观察代码运行结果」「修改已有代码」或「补写缺少的代码」。先运行、看视频或改完再验证，可以是过程中的步骤，不另作分类。
• 如果不交代背景就看不懂任务，先补一句背景。如果课前提示后确实会先播放引导视频，在具体操作前写「看完视频后」。背景和视频都是按需补充的，不单独归类。代码注释已有指引时，才写「按代码注释」，不重复搬运注释；否则说清要修改或补写哪部分代码。
• 首次出现的知识点尚未讲解时，可先用直观任务表述目标，再按实际学习顺序引导观看视频、观察或修改，不机械套用。
• 课程中：当前状态 → 未满足的本课要求（若有）→ 下一步。说清本课要求与当前未满足之处，给出具体、可执行的检查方向。原因尚未确认时，只提供检查线索，不断言学生犯了哪种错误。系统检查失败要与学生未满足要求区分。
• 课程完成：成果 → 复盘知识点或做法（按需） → 后续衔接（按需）。具体成果必写，只写本课能确认的内容；按需复盘知识点或做法，可以和成果合写。只有需要接到下一项任务或下一段故事时，才写后续衔接，不为凑齐结构重复信息。

可选句式参考
以下句式按实际情况选用，不是强制模板，不必填满；完成时可以只说成果，成果与做法可以合写。只有注释已有相应指引时才提及注释，只有实际接着播放视频时才写「看完视频后」。
课程开始前
句式里的固定文字保留，按实际任务填〔〕，不添加课程中没有的步骤。
1. 先写场景结果，再写下一步
• 修改已有代码｜先运行观察，再修改：让松鼠〔完成什么任务〕。先运行已有代码，观察〔什么〕。再修改〔什么〕。 需要对比时，补一句「重新运行，对比〔什么〕」。
• 修改已有代码｜看完视频后修改：让松鼠〔完成什么任务〕。看完视频后，〔要做什么〕。
• 补写缺少的代码｜按代码注释补写：让松鼠〔完成什么任务〕。按代码注释〔修改或补写代码〕，再运行。
• 补写缺少的代码｜观察后补写：让松鼠〔完成什么任务〕。观察〔什么〕，补写〔哪部分代码〕。
• 补写缺少的代码｜先交代背景，再引导补写：松鼠〔来到了哪里／遇到了什么〕，要〔完成什么任务〕。〔接下来做什么〕。
2. 直接写下一步
• 观察代码运行结果｜运行后观察：点击「运行」，观察〔什么〕。
• 观察代码运行结果｜保持代码不变，对比两种情况：保持代码不变，运行两次。对比〔两种情况下的什么〕。只有课程确实要求运行两次时才用这条。
课程中
• 已完成一部分，但本课要求尚未满足：〔已经完成了什么〕。本课还需要〔完成什么要求〕。检查〔什么〕。
• 任务尚未完成：〔什么〕还没有〔完成〕。检查〔什么〕，再运行一次。
• 本次收集失败：松鼠〔遇到了什么〕，本次收集失败。检查〔什么〕，再运行一次。
• 系统暂时无法检查：暂时无法检查〔什么〕。请〔做什么〕再试。
课程完成
• 只需确认成果：松鼠收集到了〔什么〕。／〔什么〕收齐了。
• 需要回顾知识点：〔完成了什么〕。〔知识点〕可以〔做什么〕。
• 需要衔接故事：〔完成了什么〕。接下来，松鼠要〔去哪里／做什么〕。

气泡
先区分谁在说话。精灵对话符合角色和当时的情境，只说此刻需要说的话；课程提示说清当前状态或下一步，不替学员完成思考。短时气泡一次说一件事，观察用「看看」，排查用「检查」，有前置步骤时用「先」。

代码注释
代码注释用于说明代码的作用，或引导学员观察、修改和补写代码。
按用途检查：修改类说清改哪里，观察类说清看什么，解释类说明代码作用或规则，补写类说清在哪里补、补什么。注释由课程作者写，不把写注释误当成学生任务。课前弹窗与注释各司其职，不把注释中的操作说明整段重复到弹窗。

核实方式与工作范围
每条建议都要对照课程内容和实际触发条件；只做过代码核对的标为静态核对，不当作运行实测。原文按核实后的当前版本保留，不把旧版本或已有修改建议当成原文。
普通文案中的代码关键字使用 Markdown 行内代码格式，例如 `if` / `else`。
只审核和修改文案，不修改课程程序、判题逻辑、模型判定目标、初始执行代码或触发条件，不把运行验收作为本次工作。不实测出现时机、阅读时长和是否被弹窗遮挡。

输出方式
按「原文 → 修改建议 → 修改理由」逐条给出结果，并注明课程及文案类型，便于定位。
不需要修改的，说明保留理由，不为了改写而改写。
需要确认或核实的事项单独列出，写清具体问题、缺少的依据及建议，不只标记「待讨论」。不要将尚未确认的建议写成已确认或已执行，也不要把文案审核完成表述为课程代码已修改或上线。
````

<a name="ide-review-prompt-template"></a>

## 编辑器场景文案审核提示词

复制提示词后，在另一个会话中使用。提示词中的 ChatGPT 文档链接需要访问权限。

````text
继续 XBuilder 编辑器文案审核

请按[《XBuilder 文案指南》](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/)继续审核编辑器文案。打开[场景审核目录](https://chatgpt.com/space/page_a35e4d0f29f481918fae1bfb3f8f44df)，找到“项目导入、保存与管理”，点击该行的“查看明细”。**本次只修改[《项目导入、保存与管理》](https://chatgpt.com/space/page_6c3232990fe881918ab978a3c012a026)这一页。** [《创建与打开项目》](https://chatgpt.com/space/page_c4efbc0aab208191926369092b5e5431)是已定稿范例，只参考，不修改；不要改目录页或另建文档。

1. 用指南判断要不要改

XBuilder 的产品人格是亦师亦友。课程里侧重引导学习，编辑器里更像一起创作的伙伴，语气直接、自然，不必刻意客气。用指南里的四条标准检查：

- 清楚：说清发生了什么、涉及哪个对象、按钮点下去会做什么。同一个对象或动作，前后用同一个名字。
- 可靠：文案要和真实界面行为一致。先核对触发条件、按钮动作和后果；不猜测失败原因，不承诺系统无法保证的结果。
- 尊重：不责怪用户，也不堆礼貌词。短提示直接说事，语气随场景调整。
- 实用：只在用户需要时补上后果、风险或可执行的下一步。界面已经表达清楚的信息不用重复。原文符合规范就保留，不为润色而改。

编辑器文案需要给名称加引号时，中文用双引号 “ ”，英文用半角双引号 "。例如：`撤销“移动精灵”` / `Undo "Move sprite"`。

2. 按用户流程整理审核表

- 同一弹窗的标题、正文、输入框和按钮放在同一张表里。成功和失败反馈跟着各自流程走；不要把新建、另存和改编的反馈混在一起。
- 共用文案集中审核一次，其他流程标明引用位置。引用条目时写清流程和界面位置，不只报编号。
- 表格统一用“界面位置｜原文｜修改建议｜处理状态”，沿用现有自适应布局。表外只保留必要的入口与触发、源码位置，以及和这项判断直接相关的指南依据，不复述表格。
- 需要修改时，分别写“中文：…”和“英文：…”，一起给我确认。两种语言都不改就写“采纳原文”，不用重复抄写。处理状态只有“审核采纳”和“未审核”，我确认后才标“审核采纳”。

3. 从这里接手

- 《创建与打开项目》的 C01–C13、O01–O12 已审核，不重新审核，不改表格。
- 先核对《项目导入、保存与管理》的最新内容，从 L005 导入弹窗正文继续。正文待我确认，目前候选是：中文“导入的文件内容将替换当前项目内容。”；英文“The imported file will replace the current project’s contents.”
- L006 主按钮已确认“选择文件 / Choose a file”。因为点击只打开文件选择器，选定文件后才开始导入。这条确认不等于 L005 正文也已确认。

每轮只列需要我确认的条目：在哪看到 → 原文 → 中英文建议 → 为什么要改。区分源码已核对和界面已实测，没确认的行为标“待核实”。只做文案审核，不改程序行为、输入规则、保存方式或触发条件，不提交 GitHub。
````
