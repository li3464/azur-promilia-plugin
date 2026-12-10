# 星原面板同步服务

需要 Node.js 18 或以上，无额外依赖。从插件根目录运行。服务只监听本机，存储玩家主动共享的角色快照。

## 初始化与启动

```text
node panel-service/server.js init
node panel-service/server.js
```

第一条命令根据 `panel-service/.env.example` 生成 `panel-service/.env`，写入两段独立随机密钥。已有配置会保留。第二条命令启动服务，默认地址为 `http://127.0.0.1:3876`，数据写入仓库下的 `panel-data/`。可在配置中指定端口和绝对存储目录，同名进程环境变量优先。

在 **Yunzai 的启动环境**设置 `AZUR_PANEL_URL=http://127.0.0.1:3876` 和配置文件中的 `AZUR_PANEL_READ_TOKEN`，再启动或重启 Yunzai。PowerShell 可用 `$env:AZUR_PANEL_URL = 'http://127.0.0.1:3876'`，Linux shell 可用 `export AZUR_PANEL_URL=http://127.0.0.1:3876`，读取令牌用同样方法设置。跨机器访问使用专用 HTTPS 站点根地址，反向代理转发至回环端口。上传主密钥仅留在服务端。

### Windows 长期运行

在任务计划程序创建任务，触发器选「启动时」。操作设为「启动程序」，程序填 Node.js 的绝对路径，参数填 `panel-service/server.js`，「起始于」填插件根目录。用对配置有读取权限、对数据目录有写入权限的任务账户运行，限制其他账户读取配置。取消「运行超过指定时间后停止任务」，可启用失败后每分钟重新启动和「不启动新实例」。

### Linux 长期运行

用专用服务账户运行，确保该账户可以读取插件和配置并写入数据目录。将下列配置保存为 `/etc/systemd/system/azur-panel.service`，按实际部署修改用户与路径。检查 Node.js 绝对路径后，运行 `sudo systemctl daemon-reload` 和 `sudo systemctl enable --now azur-panel`，用 `journalctl -u azur-panel` 查看日志。

```ini
[Unit]
Description=Azur Promilia panel service
After=network.target

[Service]
User=azur-panel
WorkingDirectory=/opt/azur-promilia-plugin
ExecStart=/usr/bin/node panel-service/server.js
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
```

更新面板服务代码或配置后，重启面板服务进程。

## 从游戏导出同步

管理员核对账号归属并征得共享同意后运行 `node panel-service/server.js token 游戏UID`，只把生成的 UID 专属令牌交给该玩家。同步机器设置 `AZUR_PANEL_URL` 和 `AZUR_PANEL_SYNC_TOKEN`，然后运行：

```text
node panel-service/sync.js "路径/data.json" --watch
```

支持[星图 yoyo-data v1](https://promilia.wiki/help/data-import)。导出文件更新后会自动上传，省略 `--watch` 可只上传一次。星图何时生成文件取决于采集端。同步端只上传角色等级、已记录的临阶和匹配角色的配装实例 ID。原始导出、抽卡、背包和登录数据留在本地。实例 ID 不能直接当作装备名称，缺失属性保持未知。无角色记录时会提示重新采集，不覆盖已有快照。

QQ 发送 `#星原绑定uid 游戏UID` 添加并选用账号。用 `#星原uid` 查看，用 `#星原切换uid [UID]` 切换，或用 `#星原删除uid [UID]`（别名 `#星原解绑uid`）解除当前或指定的绑定。

- `#星原更新面板` 从服务读取最新快照，并回复已同步的角色及时间。看到暂无快照时，请先运行上面的 `sync.js` 上传。
- `#星原面板` 或 `#星原面板列表` 查看已同步角色，`#星原小玉面板` 查看详情。
- 面板指令后可加游戏 UID 查已共享的快照，也可用 QQ 的实际 @ 提及群友，按对方当前绑定查询。

## 接入自有采集端

- `PUT /v1/profiles/{uid}` 用 UID 专属令牌推送 JSON，路径和正文 UID 必须一致。
- `GET /v1/profiles/{uid}` 用机器人读取令牌取快照。
- `DELETE /v1/profiles/{uid}` 用 UID 专属令牌删除快照。

使用 `Authorization: Bearer <令牌>`。请求正文包含字符串 `uid`、ISO 8601 字符串 `observedAt` 和 `characters` 数组。角色条目包含 `id`、`name`、整数 `level` 和 `fields` 数组。每个额外字段的 `label`、`value` 为字符串。没有观测到的字段可以省略，或者提交空的 `fields`。

知道 UID 且能使用这台机器人的人可以查询已分享的快照。QQ 解绑只解除该 QQ 的关联。停止分享时先停止同步，再用 `DELETE` 删除服务中的快照。
