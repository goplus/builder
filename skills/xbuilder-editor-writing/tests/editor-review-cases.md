# 试审记录

2026-11-24 在本次对话内按草稿试审。以下表格是本次试审输出；来源表中的历史决定另行对照。标作模拟的输入只用于检验判断，不构成新的用户采纳。产品事实核对至所引源码版本。

## 1. 从菜单去哪里

输入为基线源码的个人菜单。两个相邻入口分别调用 `getUserPageRoute(username)` 和 `getUserPageRoute(username, 'projects')`，后者打开登录用户自己的项目标签。只需改动没说清归属的入口。[菜单](https://github.com/goplus/builder/blob/1b4516e1fc5d70a3a25f32bf8f6f362ddb89ebaa/gui/src/components/navbar/NavbarProfile.vue) · [路由](https://github.com/goplus/builder/blob/1b4516e1fc5d70a3a25f32bf8f6f362ddb89ebaa/gui/src/apps/xbuilder/router.ts#L23-L29)

| 界面位置 | 原文 | 修改建议 | 处理状态 |
| --- | --- | --- | --- |
| 头像 → 个人主页菜单项 | 中文：个人主页<br>英文：Profile | 采纳原文 | 未审核 |
| 头像 → 项目菜单项 | 中文：项目列表<br>英文：Projects | 中文：我的项目<br>英文：My projects | 未审核 |

回查 NAV-02，两项的取舍和双语文字均与已采纳记录一致。模拟从头审核时，两行在得到确认前均保留「未审核」。[导航与共用入口](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/ide-copy-audit/navigation.html#语言切换与个人菜单)

## 2. 导入弹窗与部分确认

从项目菜单打开弹窗。按处理函数核对，等待确认后先调用 `selectFile`，随后读取所选文件并载入项目。调用方设置标题、正文和主按钮，次按钮沿用共用默认值。[导入处理](https://github.com/goplus/builder/blob/ecf3fa680f13f58dfa8afd45961c749cf67f850c/gui/src/components/editor/navbar/EditorNavbar.vue#L153-L175) · [共用取消按钮 SH05](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/ide-copy-audit/copilot-feedback.html#sh05-通用取消按钮)

模拟输入为「只确认主按钮的中英文；正文的中文可以，英文再看看」。下表保留引用位置，表中采用的正文候选来自所引场景表快照。[导入确认弹窗 L004–L006](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/ide-copy-audit/project-management.html#项目文件导入确认弹窗)

| 界面位置 | 原文 | 修改建议 | 处理状态 |
| --- | --- | --- | --- |
| 标题 | 中文：导入项目文件<br>英文：Import project file | 采纳原文 | 未审核 |
| 正文 | 中文：当前项目中的内容将被导入项目文件的内容覆盖，确定继续吗？<br>英文：Existing content of current project will be replaced with imported content. Are you sure to continue? | 中文：导入的文件内容将替换当前项目内容。<br>英文：The imported file will replace the current project’s contents. | 未审核 |
| 主按钮 | 中文：继续<br>英文：Continue | 中文：选择文件<br>英文：Choose a file | 审核采纳 |
| 次按钮（引用共用控件） | 中文：取消<br>英文：Cancel | 引用「Copilot、反馈与共用提示 → 共用确认弹窗 → 通用取消按钮（SH05）」 | 未审核 |

只有主按钮获得这句模拟回复的双语确认。若再改该按钮的英文，新候选回到「未审核」。次按钮只引用共用条目，本轮状态记录留在当前流程。

## 3. 另存副本与创建项目：核对两个版本

以下是源码核对，不是界面实测。先记录正在审核的分支或提交，分开记录菜单入口和弹窗按钮。

| 源码版本 | 另存为我的项目 → 弹窗提交按钮 | 建议 |
| --- | --- | --- |
| [v1.16.2](https://github.com/goplus/builder/blob/v1.16.2/gui/src/components/project/ProjectCreateModal.vue#L26-L35) | 创建 / Create | 改为保存 / Save |
| [#3833 合并候选](https://github.com/goplus/builder/blob/7d9c138f65385a4169075499b0d53f0ca0ae0c28/gui/src/components/project/ProjectCreateModal.vue#L26-L35) | 保存 / Save | 采纳原文 |

普通新建和 Remix 仍用「创建 / Create」，不要随另存一起改。项目名输入与校验如果确实共用，只审一次。验收时应能区分发行版和未合并候选，不把候选文案写成线上原文。

## 4. 记录里的数值与源码常量

要求针对基线源码审核项目名超长提示。历史 C10 表展示数值 100，调用处在中英文各插入 `projectNameMaxLength`。此次原文和建议都保留实际表达式。顶栏显示名 L028 使用另一个常量 `projectDisplayNameMaxLength`。[项目名校验源码](https://github.com/goplus/builder/blob/1b4516e1fc5d70a3a25f32bf8f6f362ddb89ebaa/gui/src/components/project/ProjectCreateModal.vue#L145-L165) · [C10 审核表](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/ide-copy-audit/create-open.html#创建项目弹窗)

| 界面位置 | 原文 | 修改建议 | 处理状态 |
| --- | --- | --- | --- |
| 创建项目 → 项目名输入框 → 长度校验 | 中文：项目名长度超出限制（最多 `${projectNameMaxLength}` 个字符）<br>英文：The project name is too long (maximum is `${projectNameMaxLength}` characters) | 中文：项目名不能超过 `${projectNameMaxLength}` 个字符。<br>英文：The project name must be `${projectNameMaxLength}` characters or fewer. | 未审核 |

## 5. 录音启动异常，没有现成的产品提示

模拟提议「把录音启动失败提示改成『请允许使用麦克风』」。核对 REC06 和启动分支后，此次没有对应的固定双语原文可入表。用户授权、音频处理模块加载或录音器启动都可能影响结果。试审留下具体问题「出现提示的是浏览器权限窗口还是 XBuilder 控件？需要当时的截图或对应错误处理分支」。原生窗口表现待核实。[录音异常 REC06](https://xbuilder-writing-guide-2026.anniemuse.chatgpt.site/ide-copy-audit/media-import.html#录音异常的源码核对) · [录音启动源码](https://github.com/goplus/builder/blob/1b4516e1fc5d70a3a25f32bf8f6f362ddb89ebaa/gui/src/components/editor/stage/sound/waveform/WaveformRecorder.vue#L119-L143)

## 6. 只有中文截图，按钮动作不明

模拟输入为只有「继续」的局部截图，无英文资源、调用位置和后续操作记录。原文按可见内容登记，先补入口和按钮动作再决定双语措辞。历史上「继续」曾改为「选择文件」，这个结论依赖导入流程。

| 界面位置 | 原文 | 修改建议 | 处理状态 |
| --- | --- | --- | --- |
| 截图中弹窗 → 主按钮（入口待核实） | 中文：继续<br>英文原文未提供 | 待核实点击后的动作，再拟双语建议 | 未审核 |

本例的追问是「从哪里打开这个弹窗？点『继续』后出现什么？能提供同一版本的英文界面或对应实现吗？」证据缺口留在审核说明中。
