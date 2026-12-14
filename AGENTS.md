# PET 日报按需更新

用户说“更新”或给出新的普通飞书分享链接时，在本机按以下步骤办理。这是人工触发的只读核对，网页不会登录飞书。

1. 从当前对话获取用户指定的链接，缺少链接时询问。只使用本机已获授权、已登录的浏览器界面，确认工作簿年月、总产量表头与日期。不要导出工作簿、抓取会话、索取密码、使用隐藏接口或把链接、公司文件、凭证和客户订单写入仓库。看不到时请用户登录或澄清，禁止猜数。
2. 读取最新 GitHub main 的 dashboard-data.json，记录版本。读取本月全部已填早晚班和月汇总。马来西亚时间 08:00 起算生产日，晚班 20:00 至次日 08:00 归开始日。用工作区外的临时文件保存最少量 JSON，字段示例见 tests/feishu.test.cjs：
   - month 为 YYYY-MM，rows 为 {date,day,night} 列表。每班及 totals 均填整数 goodKg 成品、rejectKg 不良品、badProductKg 不合格品 Kg、flakesKg 边料、purgingKg 机头料、lossKg 无形损耗、totalKg 产量、goodRolls 合格卷、badRolls 不合格卷。破碎回料不计，空班仅在表内明确全零时填零。不得将未读到的值当零。
   - 新增、不同、异常或用户指定复查的日期，补 details[date].day / night。用日报逐班核对 goodKg、totalKg、hours（换款、生产、设备、维保，小时，不得超过 12；运行与停机应合计 12）。同名班以总表分班与日报重量逐项比对，无法确认则停止。只有确证整班停机才用 confirmedStop。最后已报班填 lineSpeed 和 spec。对照小时表，有冲突标 hourlyConflict 并提示，不把错误小时叠加到日报。不得用空白覆盖有效记录。
3. 先 git fetch origin main，用 git rev-parse origin/main:dashboard-data.json 记录已核对的版本为输入的 baseSha。执行 node scripts/review-feishu.cjs dashboard-data.json <私有输入路径> [私有候选路径]。核对所有差异和警告，月正品、合并废品、边料、机头料、损耗的重量除以月总重；卷数包括两类卷，均重分母仅合格卷。保留其他月份和质量报告，重复更新无变化不发布。
4. 向用户说明差异、月合计、待报班次、公开字段。未单独获准前，只在本机预览。获得明确授权后复查远端版本，使用版本校验工具，冲突须从最新基线重审。仅单独提交已批准的 dashboard-data.json，不强推；核对发布结果与只读页面。每次更换来源都要重核，不公开输入文件。
