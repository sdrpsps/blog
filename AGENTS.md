# 博客协作入口

- 开始文章写作、修改或审核前，先读 [学习笔记与交互组件写作指南](public/skills/learning-notes.md)。保留作者原意和真实经历，区分教学简化与生产实现。
- **只要求审核时只读**。一次读取含文末组件的完整 Markdown，按位置、依据、建议报告问题。不要改稿、保存或发布。未指定版本时检查最新草稿，要求核对线上时读 published，并说明审核了哪个版本。
- 明确要求修改时重读最新 draft，保留未发布改动，按最新 draftVersion 保存。替换 markdown 时提交全文，包含所有文末定义。冲突时重新读取并合并，检查 diagnostics，由站主发布。
- 使用纯 Markdown。静态内容优先 `> [!details: 标题]`、`[!video: 说明](<https://example.com/v.mp4>)` 等原生语法。交互在顶层独立段落写 `[!react-component](demo)`，文末放 `tsx react-component=demo` 和可选的 `css react-component=demo` 围栏。预览会执行同页代码，Shadow DOM 只隔离样式。
- 独立演示用不同标识。共用算法时可在同一份 TSX 中导出多个组件，用 `?export=Demo` 选择。改共享源码时核对所有引用，改某一处的组件描述或参数时只改该引用。
- 工程开发遵循 [.agents/AGENTS.md](.agents/AGENTS.md) 的设计和文档同步要求。迁移与部署见 [README](README.md)。
