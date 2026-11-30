# 部署与恢复说明

本仓库备份2026-11-30当前稳定版，最后一次线上功能更新为侧栏“操作说明”。本次GitHub备份不触发任何生产部署。

## 当前部署位置

- 工作台：https://ashimary-new-products.jarvanqiu.workers.dev/
- Worker：`ashimary-new-products`
- D1数据库：`ashimary-new-products-db`
- D1绑定名：`DB`
- 配置文件：`wrangler.jsonc`（记录现有账户与数据库标识；这些不是访问密钥）。
- 访问密码：Cloudflare Secret `APP_PASSWORD`，至少12位；仓库不保存其实际值。
- Shopify API：未接入，当前通过固定表头CSV导入日报。
- 店铺时区由数据库设置保存，恢复或新部署后应在“设置与备份”核对；不是由本仓库锁定。

## 恢复当前网站代码

1. 在GitHub选择要恢复的提交，下载或克隆整个仓库。
2. 使用仓库里的`dist/worker.js`，或先用Node.js 24执行`npm run build`重新生成。
3. 打开Cloudflare中现有Worker的代码编辑器，将该文件完整粘贴并部署。
4. 保留现有`DB`绑定、生产D1数据库和`APP_PASSWORD` Secret。代码恢复不需要重建数据库。
5. 登录后检查总表、导入预览、分析和操作说明。

**只恢复网页代码不会恢复、清空或回滚销量数据。不要为恢复代码而重建或删除生产数据库。**

## 在新Cloudflare环境部署

1. 创建Worker及D1数据库，绑定变量名必须为`DB`。
2. 若使用命令行部署，先将`wrangler.jsonc`内账户及数据库标识改为新环境的实际值。
3. 部署`dist/worker.js`，设置`APP_PASSWORD` Secret。
4. 程序首次请求会创建所需数据表；新数据库中没有现有生产记录。
5. 核对店铺时区。历史新品可通过“总表导入与导出”迁入，日报通过“导入每日销量”补充。

## 数据备份与代码备份不同

- 生产数据保存在Cloudflare D1，GitHub中没有生产数据库文件。
- “设置与备份”可以下载完整JSON备份；当前没有界面一键恢复JSON的功能。
- 整库恢复需要使用对应的数据备份另行处理；仅有本仓库无法还原每日销量。
- `MIGRATION_20261128.md`中的数量是当时的迁移快照，不代表今天数据库的实时数量。

## 本地构建与检查

```sh
npm run build
npm test
npm run dev
```

使用Node.js 24。`DEV_PASSWORD`只用于本地；`DEV_DB_PATH`可指定本地SQLite文件。不要提交密码、`.dev.vars`、数据库或访问令牌。

当前26项检查已通过。保留完整`vendor/`目录以离线提供SheetJS，无需外部表格转换服务。
