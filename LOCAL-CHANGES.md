# 本地增强说明（JACK5920）

本仓库基于 `JuYueYe/dsh-personal-model-picker` v1.1.7（MIT）的发布包，在其客户端实现上做了本地增强；当前工作副本版本为 v1.2.10。
运行时真正加载的是 `dist/client.cjs`（`src/model-select.js` 等为对应的可读源文件，二者已同步修改）。
**未修改 DeepSeek Harness 宿主（app.asar）任何内容**，所有改动仅限本插件。

## 改动清单

1. **模型统一显示原生 `id`**（1.2.7）
   - 模型行、触发器、最近使用、搜索结果都直接显示宿主模型目录的 `model.id`（如 `workbuddy/deepseek-v4.1-flash`、`qoder-cn/mmodel_latest`），不再显示 `name`，也不拼接任何供应商后缀；`name` 保留为悬停提示。新增模型无需改插件或配置，减少后期维护。

2. **推理等级集成到模型弹层底部**
   - 弹层底部新增「推理等级」一行（供应商默认/关闭/低/中/高/超高/最高），支持调节。
   - 等级条只绑定「当前已选中的模型」，点击等级**只改等级、不会改模型**。

3. **选模型后不自动关闭**
   - 选择模型后弹层保持打开，便于继续调整推理等级；选完等级或点击外部 / `Esc` 时关闭。
   - 修复了因选择后行被禁用导致焦点丢失（onBlur）而误关闭的问题。

4. **截图时不自动关闭**
   - 弹层的 `onBlur` 与文档级 `mousedown` 关闭逻辑增加窗口失焦保护（`if (!document.hasFocus()) return;`），
     使截图工具（Win+Shift+S / Snipaste 等）抢焦点时不会误关弹层。
   - 代价：切到其它应用再回来弹层仍保持打开。

5. **移除重复的独立“推理等级”按钮**
   - 输入框旁原来单独的「推理等级：…」按钮已移除；当前等级改为显示在唯一的模型按钮上（`模型 · 上游前缀 · 等级`）。

6. **模型搜索**
   - 模型弹层最顶部新增整宽搜索框，占位符「搜索模型名称、ID 或供应商…」。
   - 跨所有供应商匹配（模型名 / id / 供应商名），结果行显示来源标签，可直接点选。
   - 搜索行去掉了输入框边框，并在其下方加了一条 1px 分割线；搜索框高度做了紧凑处理。

7. **最近使用（MRU）作为左栏分组入口**
   - 左栏供应商列表末尾（分隔线之后）新增「最近使用」一行（带数量），作为普通分组随列表滚动；悬停或点击后，右栏显示最近点选过的模型列表（最多 8 个，每行带供应商名），点一下即可切回。
   - 悬停某个供应商时右栏切回该供应商的模型；搜索时右栏显示跨供应商的搜索结果。
   - 数据存于 `localStorage` 的 `dsh-personal-model-picker.recent`（`[{provider, model}]`），最新在前。

8. **菜单齿轮按钮**
   - 模型菜单搜索框行右侧新增齿轮按钮，点击关闭菜单并直接打开「设置 → 模型」页；悬停时旋转 180° 并持续自转、背景保持透明，按下缩放反馈。

9. **模型菜单改版（PI-Desktop 图 1 风格）**
   - 顶部搜索栏带放大镜与齿轮；左栏为「最近使用 + 供应商」竖向轨道，带数量与激活竖条；右栏模型行显示原生 ID、推理/视觉图标、上下文窗口与选中勾；底部为分段胶囊式推理档位（omit/low/medium/high/xhigh/max）。
   - 上下文窗口与视觉能力通过 `remote.settings.describe()`（pi-ai providers）与 `remote.llm.discoverModels()` 读取，缺失时不显示。

## 兼容性 / 注意

- 兼容声明已更新为 DSH `^0.3.0-rc.1`（当前运行 `0.3.0-rc.1`）。移植要点：`remote.models.catalog()` 取代 `remote.session.modelCatalog()`；`ModelDirectoryResolver` 依赖新增 `remote.models`、`remote.subagents`，per-session 目录以绑定（binding）为缓存键；选择按会话路由到 `session.selectModel` / `subagents.selectModelByUser`；可选择性按 `address.mode === "continuable"` 判定。改动同步于 `src/catalog.js`、`src/directory.js`、`src/service.js` 与 `dist/client.cjs`。
- 本仓库是**发布包快照**（含打包后的 `dist/client.cjs`），不是上游 TypeScript 源码工程；
  `package.json` 中的 `build/verify` 脚本依赖上游构建目录，若需从源码重建请以上游仓库为准。
- DSH `0.2.2-rc.2` 起 Client bundle 支持 stylesheet manifest；旧产物仍可通过兼容 loader 执行，但其自插入的样式会在停用或替换后保留到页面刷新。此快照没有上游构建脚本，重新生成 manifest 产物需在上游构建工程完成。
- 升级上游版本后如需重新应用上述改动，请对照 `src/model-select.js` 与 `dist/client.cjs` 的差异迁移。
