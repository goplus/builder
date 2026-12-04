---
name: xbuilder-course-writing
description: 按课案起草和审核 XBuilder 课程弹窗、知识点视频脚本、教学代码注释和场景气泡。制作课程包时也按课编写、校验 Copilot 课中反馈提示词，核对已有课程或包内的实际版本。
---

# XBuilder 课程文案

起草和审稿都以 [XBuilder 文案指南（完整版）](https://github.com/goplus/builder/blob/dev/docs/develop/ui-writing-guidelines-full.zh.md) 为准。先在包内[课程场景示例原文](references/course-guide.md)读本次涉及的小节：对照文案结构，按学员要做的事或反馈的触发条件选句式，再参照同一分支的案例填写本课内容。「查看原文」保留的是案例对照稿。

- 起草和审核弹窗时，先[按操作和触发条件选句式](references/course-writing.md#按操作和触发条件选句式)，写完逐句核对所选句式的固定措辞与顺序。
- 写或审教学代码注释时，[按学员在当前代码行要做的事选写法](references/course-writing.md#教学代码注释)。知识点视频按[脚本结构、用法和讲解词示例](references/course-writing.md#知识点视频脚本)起草或核对。
- **制作课程包、编写或审核 Copilot 反馈提示词**：对启用动态课中反馈的课，按[课中反馈提示词的编写与审核方法](references/copilot-feedback-prompts.md)把规则写入实际调用的提示词，并在打包前逐课复核。按本次课单列出每课的处理结果。
- **起草新课文案**：有课程大纲和本课知识点就可以起草。按[课程文案写作方法](references/course-writing.md)写出作者需要的弹窗、讲解词、教学代码注释或气泡台词。已有场景、代码或视频素材时，再与触发点、代码行或画面对照。
- **审核作者草稿**：按同一套结构和句式，逐项给原句、意见和依据，需要修改时给出可直接替换的版本。[课程草稿审核方法](references/course.md#审核作者的草稿)
- **核对已实现的课程**：从课程入口和指定版本找到文案与触发条件，再判断是否需要修改。[课程版本审核方法](references/course.md#定位课程和事实)
