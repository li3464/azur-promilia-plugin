# 星原面板同步服务

Node.js 18+，无额外依赖。服务保存主动共享的角色快照。机器人按 UID 查自己的面板数据库，数据来自游戏导出工具或你接入的采集端。

## 启动

1. 生成两段彼此独立的随机密钥，分别设置到服务进程的 `AZUR_PANEL_UPLOAD_SECRET` 与 `AZUR_PANEL_READ_TOKEN`。两者均至少 32 字符。
2. 运行 `node panel-service/server.js`。默认监听 `127.0.0.1:3876`，快照写入 `panel-data/`。可用 `AZUR_PANEL_PORT` 和 `AZUR_PANEL_DATA` 改端口与存储目录。
3. 在 Yunzai 进程启动环境中设置 `AZUR_PANEL_URL=http://127.0.0.1:3876` 和相同的 `AZUR_PANEL_READ_TOKEN`，然后启动 Yunzai。远程访问请通过 HTTPS 反向代理，服务本身只监听回环地址。

## 从游戏导出同步

服务管理员核对账号归属并征得共享同意后，以同一上传主密钥运行 `node panel-service/server.js token 游戏UID`。只把生成的 UID 专属令牌交给该玩家。

同步机器设置 `AZUR_PANEL_URL` 和 `AZUR_PANEL_SYNC_TOKEN`，运行：

```text
node panel-service/sync.js 路径/data.json --watch
```

支持[星图导出协议 yoyo-data v1](https://promilia.wiki/help/data-import)。有导出权限且文件被新快照更新后，同步端会自动发现并上传。省略 `--watch` 只同步一次。导出工具的资格和是否能自动写文件由它决定。本插件只读取已产生的导出文件。适配器只上传角色等级、临阶及已观测的配装实例标识，原始文件、抽卡、背包和登录数据留在本地。

## 接入自有采集端

- `PUT /v1/profiles/{uid}` 用 UID 专属令牌推送 JSON。账号路径和正文 UID 必须一致。
- `GET /v1/profiles/{uid}` 用机器人读取令牌取快照。
- `DELETE /v1/profiles/{uid}` 用 UID 专属令牌删除快照。

正文示意：`{"uid":"123456789","observedAt":"2026-12-04T00:00:00Z","characters":[{"id":"101010","name":"涂山小玉","level":80,"fields":[{"label":"攻击力","value":"2300"}]}]}`。采集端只应发送实际观测到的数值；缺失字段可以省略。时间必须为 ISO 日期，字段值必须为字符串。

上传后，任何能用这台机器人的人都可能通过对应 UID 查看该快照。UID 绑定只是查询快捷方式。仅同步明确同意共享的数据。取消分享应删除服务快照，QQ 解绑只解除该 QQ 的关联。
