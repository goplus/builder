# 已采纳的 XBuilder 编辑器双语案例

以下文字和处理状态逐行核对自 2026-11-24 访问的公开审核表。「原文」属于该次审核基线，「审核采纳」指当次的双语决定。审核目录注明基线为 Builder `dev 1b4516e`，部分条目另链到具体提交。[场景目录与版本说明](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/ide-copy-audit/)

## 创建项目时，标题、输入提示与按钮各说一件事

从「新建项目」进入时，标题交代要创建什么，正文说明项目名的用途，输入框提示要填什么。空值校验出现在另一时刻，可以直接告诉用户怎样继续。表中选录五行；同一字段的字符、长度和重名校验也在来源表内。[创建项目弹窗 C03、C05–C08](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/ide-copy-audit/create-open.html#创建项目弹窗)

| 界面位置 | 原文 | 修改建议 | 处理状态 |
| --- | --- | --- | --- |
| 标题 · C03 | 中文：创建新的项目<br>英文：Create a new project | 中文：创建项目<br>英文：Create a project | 审核采纳 |
| 用途说明 · C05 | 中文：项目名同时也会用于项目 URL。<br>英文：The project name will also be used in project URLs. | 中文：项目名也会出现在项目链接中。<br>英文：The project name also appears in the project link. | 审核采纳 |
| 输入框占位 · C06 | 中文：请输入项目名<br>英文：Please enter the project name | 中文：输入项目名<br>英文：Enter a project name | 审核采纳 |
| 输入框为空 · C08 | 中文：项目名不可为空<br>英文：The project name must not be blank | 中文：请输入项目名<br>英文：Enter a project name. | 审核采纳 |
| 提交按钮 · C07 | 中文：创建<br>英文：Create | 采纳原文 | 审核采纳 |

「另存为我的项目」复用项目名输入与校验，可以引用主位置。提交按钮在这个入口保存一份私有副本，发行版 v1.16.2 的「创建 / Create」建议改为「保存 / Save」；#3833 合并候选已采用这一写法。这只适用于另存弹窗，不改菜单、普通新建或 Remix。[项目名输入与校验（共用）](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/ide-copy-audit/create-open.html#项目名输入与校验共用) · [另存为我的项目弹窗 C07](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/ide-copy-audit/create-open.html#另存为我的项目弹窗)

| 界面位置 | 原文 | 修改建议 | 处理状态 |
| --- | --- | --- | --- |
| 另存为我的项目 → 提交按钮 · C07 | 中文：创建<br>英文：Create | 中文：保存<br>英文：Save | 审核采纳（#3833 候选，非线上原文） |

## 导入项目文件时，按钮说下一步，正文交代覆盖后果

用户从菜单进入确认弹窗，点主按钮后先选择文件，选定的项目文件成功加载后才替换当前项目内容。原正文已提醒覆盖，这里的改动解决的是「继续」没有交代下一步的问题。同一弹窗各行分别记录采纳状态。[项目文件导入确认弹窗 L006](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/ide-copy-audit/project-management.html#项目文件导入确认弹窗) · [该版本的导入处理](https://github.com/goplus/builder/blob/ecf3fa680f13f58dfa8afd45961c749cf67f850c/gui/src/components/editor/navbar/EditorNavbar.vue#L153-L175)

| 界面位置 | 原文 | 修改建议 | 处理状态 |
| --- | --- | --- | --- |
| 导入项目文件 → 主按钮 · L006 | 中文：继续<br>英文：Continue | 中文：选择文件<br>英文：Choose a file | 审核采纳 |

## 取消发布时，让两个选择都容易辨认

编辑器和社区详情页共用这个弹窗。标题已说清对象，正文说明项目会转为私有。旧链接的访问结果需另行核实，不在建议中作承诺。两个按钮分别说清继续操作和维持当前状态。[取消发布确认弹窗 L052、L053、L070 及次按钮](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/ide-copy-audit/project-management.html#取消发布确认弹窗)

| 界面位置 | 原文 | 修改建议 | 处理状态 |
| --- | --- | --- | --- |
| 标题 · L052 | 中文：取消发布项目<br>英文：Unpublish project | 采纳原文 | 审核采纳 |
| 正文 · L053 | 中文：如果取消发布，其他人将无法访问当前项目，且分享链接将会失效。确认继续吗？<br>英文：If project unpublished, others will no longer have access to the current project, and its sharing links will expire. Would you like to proceed? | 中文：项目将转为私有。<br>英文：Unpublishing will make this project private. | 待按当前分支核对 |
| 主按钮 · L070 | 中文：确认<br>英文：Confirm | 中文：取消发布<br>英文：Unpublish | 审核采纳 |
| 次按钮 | 中文：取消<br>英文：Cancel | 中文：保持公开<br>英文：Keep public | 审核采纳 |

## 顶栏显示名超长时，只改有歧义的语言

上限取自显示名常量。中文把计量单位写清楚，英文已经表达了相同的限制。即使只改中文，也保留完整英文供确认。项目链接使用的「项目名」有自己的规则。[顶栏显示名 L028](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/ide-copy-audit/project-management.html#顶部显示名输入与提交)

| 界面位置 | 原文 | 修改建议 | 处理状态 |
| --- | --- | --- | --- |
| 顶栏 → 显示名超长 · L028 | 中文：项目显示名不能超过 `${projectDisplayNameMaxLength}` 字<br>英文：The project display name must be `${projectDisplayNameMaxLength}` characters or fewer | 中文：项目显示名不能超过 `${projectDisplayNameMaxLength}` 个字符<br>英文：The project display name must be `${projectDisplayNameMaxLength}` characters or fewer | 审核采纳 |

## 录音结束后，操作对象决定按钮用词

两个声音入口打开同一个录音窗口。录完后点按钮，程序把录音转为 WAV，创建声音资源并加入当前项目。「添加」能让用户预见提交的结果。这个决定只适用于该录音窗口。[录音窗口 REC03](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/ide-copy-audit/media-import.html#录音窗口)

| 界面位置 | 原文 | 修改建议 | 处理状态 |
| --- | --- | --- | --- |
| 录制结束 → 添加到项目 · REC03 | 中文：保存<br>英文：Save | 中文：添加<br>英文：Add | 审核采纳 |
