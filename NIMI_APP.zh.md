# EinVault — 本地优先的宠物健康与照护追踪器

EinVault 是一款本地优先的桌面宠物健康与照护记录应用，内置原版 EinVault（`v1.18.0`，SvelteKit + Drizzle ORM + `better-sqlite3`），可在您的本机离线管理宠物档案、疫苗与就诊记录、用药与剂量历史、体重曲线、用品库存、日程提醒、每日照护日志、相册与寄养说明。

## 快速开始

1. 启动 EinVault 后，内置的本地 EinVault 服务会在 `127.0.0.1` 自动初始化并迁移私有 SQLite 数据库。
2. 首次启动时，请在引导页创建本地管理员账号（仅保存在本机 SQLite 数据库中，不会创建外部云端账号）。
3. 添加宠物档案后，即可记录疫苗接种、兽医就诊、用药计划、体重测量、提醒事项、日常照护日志以及上传宠物照片和病历文档。
4. 需要整理病历或备忘时，点击右下角 **Pet Care Copilot** 悬浮按钮（或按 `Alt+E`），即可基于本地 SQLite 实时记录生成宠物健康时间线摘要、疫苗/用药提醒梳理或就诊准备清单。

## AI 功能与 Nimi 配置

- **Pet Care Copilot（`assistant`，AI 生成必需槽位）：** 按需打开悬浮抽屉，直接读取本地 EinVault SQLite 中的宠物资料、疫苗、用药、体重、提醒与照护日志，并通过您配置的 Nimi 文本模型流式生成整理结果。
- **跨应用集成（`io.github.nimiplatform.einvault.pets.v1`）：** 经 Nimi Home 授权后，向其他 Nimi 应用提供只读的实时 SQLite 查询能力（`pets.list` 与 `pets.upcoming_care`）。
- 宠物健康记录、提醒与文档管理完全可离线独立运行；仅在您主动点击生成且尚未连接 Nimi Runtime 时，才会唤起 Nimi Center 进行连接或选择模型。

## 数据与隐私

- EinVault 把记录保存在 Nimi 桌面配置目录的 `einvault-data/` 文件夹。勾选分享的笔记会对指定照护员可见。配置邮件或推送通知后，相应的通知服务会收到你启用的提醒。
  - `einvault-data/einvault.db`（及 SQLite WAL 文件）：宠物档案、本地账号与会话、健康事件、用药、体重、提醒、用品、笔记与日志。
  - `einvault-data/uploads/` 与 `einvault-data/documents/`：上传的宠物头像、照片/视频与兽医文档。
- 默认不启用任何遥测或外部云同步；点击 **生成** 时，所选模型会收到你的提问、选中宠物或所有在养宠物的照护记录及自由填写的备注。应用会略去兽医和紧急联系人专用字段。使用云端模型前，请检查备注中是否有个人信息。

## 限制与免责声明

- **仅供参考，不构成兽医诊断或医疗建议：** Pet Care Copilot 仅用于整理您记录的宠物信息与就诊前准备，不能替代执业兽医的诊断、处方或急救判断。涉及健康或急诊决策请务必咨询专业兽医。
- 请定期备份 `einvault-data/` 目录以妥善保留您的 SQLite 数据库和宠物媒体文件。

## 帮助与源码

- 上游项目：https://github.com/davefatkin/EinVault（MIT 协议）
- Nimi 适配与问题反馈：https://github.com/nimiplatform/EinVault/issues
