# 星原面板同步服务

需要 Node.js 18 或以上，无额外依赖。从插件根目录运行。服务只监听本机，存储玩家主动共享的角色快照。

## 初始化与启动

```text
node panel-service/server.js init
node panel-service/server.js
```

第一条命令根据 `panel-service/.env.example` 生成 `panel-service/.env`，补齐上传主密钥、读取令牌和票据令牌三段独立随机密钥。已有密钥会保留。第二条命令启动服务，默认地址为 `http://127.0.0.1:3876`，数据写入仓库下的 `panel-data/`。可在配置中指定端口和绝对存储目录，同名进程环境变量优先。

在 **Yunzai 的启动环境**设置 `AZUR_PANEL_URL=http://127.0.0.1:3876` 和配置文件中的 `AZUR_PANEL_READ_TOKEN`，再启动或重启 Yunzai。PowerShell 可用 `$env:AZUR_PANEL_URL = 'http://127.0.0.1:3876'`，Linux shell 可用 `export AZUR_PANEL_URL=http://127.0.0.1:3876`，读取令牌用同样方法设置。跨机器访问使用专用 HTTPS 站点根地址，反向代理转发至回环端口。上传主密钥仅留在服务端。

### 开启 QQ 私聊文件导入

1. 如果服务还没有票据密钥，重新运行 `node panel-service/server.js init` 补齐配置，再重启面板服务。
2. 给 Yunzai 设置相同的 `AZUR_PANEL_TICKET_TOKEN`，保留之前的 `AZUR_PANEL_URL` 和 `AZUR_PANEL_READ_TOKEN`。重启一次 Yunzai 载入插件文件入口。
3. 用手机或电脑 QQ 私聊机器人，直接发送 `data.json` 文件，最大 20 MiB。发送 `!导入数据` 可查看操作提示。机器人只上传脱敏后的面板并自动绑定 QQ，随后可用 `!面板` 或 `!小玉面板` 查询。请勿把原始导出发到群里。

私聊文件功能无需配置 `AZUR_PANEL_PUBLIC_URL`。若 OneBot 协议端与 Yunzai 分处不同机器或容器，需让协议端返回 Yunzai 可达的 HTTP/HTTPS 下载链接。只有协议端的文件接口返回的本机路径才会被当作文件读取。

### 可选：网页导入

若还要提供网页导入，给 Yunzai 设置能从手机访问的 `AZUR_PANEL_PUBLIC_URL=https://panel.example.com`。如果 `AZUR_PANEL_URL` 已经是公网 HTTPS 根地址，可省略。重启 Yunzai 后私聊发送 `!导入数据` 获取 30 分钟专属链接，可在网页选择文件或粘贴 JSON。Windows 下载脚本含长期个人令牌，请留在本人设备上。

Cloudflare Tunnel 可将专用域名指向 `http://127.0.0.1:3876`。Nginx 则为面板建独立 HTTPS 虚拟主机，将该站点的路由代理到同一个回环地址。若希望允许直接上传最大 20 MiB 的原始导出，Nginx 将 `client_max_body_size` 设为 `20m`。默认网页和 Windows 脚本在本地先裁剪数据。避免在代理日志里记录鉴权头或 POST 正文。正常签发的链接使用 URL 片段，浏览器不会把它随网页 GET 发给代理。

私聊文件和网页均通过导入接口鉴权写入，已有其他 QQ 所属快照及旧 UID 令牌快照受到覆盖保护。若要将旧快照迁移到新导入流程，先保存可信的导出，再由管理员用原 UID 令牌通过 DELETE 移除旧快照，最后让玩家用专属链接重新导入。服务能验证链接关联的 QQ，游戏 UID 来自用户提供的导出，无法核证游戏账号所有权。机器人内可按 UID 查已共享的面板。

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

支持[星图 yoyo-data v1](https://promilia.wiki/help/data-import)，以及悠悠 v2 的角色、已观测属性和配装字段。Windows 脚本随时可再次运行上传新导出。Node.js CLI 可用 QQ 个人令牌配合 `--qq-sync`，令牌首段为 `qq.` 时也会自动识别。原有 UID 令牌继续使用 PUT，可用 `--uid-sync` 明确指定。导出文件更新后会自动上传，省略 `--watch` 可只上传一次。星图何时生成文件取决于采集端。同步端只上传角色等级、已观测的临阶、属性与技能，以及按实例匹配到该角色的灵子、配装和奇波。原始导出、抽卡、背包和登录数据留在本地。实例 ID 不能直接当作装备名称，缺失属性保持未知。无角色记录时会提示重新采集，不覆盖已有快照。

QQ 发送 `#星原绑定uid 游戏UID` 添加并选用账号。用 `#星原uid` 查看，用 `#星原切换uid [UID]` 切换，或用 `#星原删除uid [UID]`（别名 `#星原解绑uid`）解除当前或指定的绑定。

- `#星原更新面板` 从服务读取最新快照，并回复已同步的角色及时间。看到暂无快照时，请先运行上面的 `sync.js` 上传。
- `#星原面板` 或 `#星原面板列表` 查看已同步角色，`#星原小玉面板` 查看详情。
- 面板指令后可加游戏 UID 查已共享的快照，也可用 QQ 的实际 @ 提及群友，按对方当前绑定查询。

### 面板数据边界

星图 v1 的配装关联、修订 2 的奇波和饰品、修订 3 的属性和技能均按公开协议读取。修订 3 的属性及技能保留数字 ID 和模块标识，来自不同模块的数值不合并。悠悠 v2 读取导出中明确提供的属性、技能、灵子和装备字段。没有装备详情时保留实例或配置 ID，缺失字段显示未观测。

面板按配置 ID 维护少量已核对的灵子和奇波名称。现有 BWIKI 名称索引可提供部分图标。其余配置保持 ID 显示。旧的 `fields` 数组快照可直接查询，重新导入才会补充新字段。[星图协议](https://promilia.wiki/help/data-import.md)

## 接入自有采集端

- `PUT /v1/profiles/{uid}` 用 UID 专属令牌推送 JSON，路径和正文 UID 必须一致。
- `GET /v1/profiles/{uid}` 用机器人读取令牌取快照。
- `DELETE /v1/profiles/{uid}` 用 UID 专属令牌删除快照。
- `POST /v1/import-tickets` 用票据令牌签发 QQ 专属短期票据及个人同步令牌。
- `POST /v1/import` 用短期票据或个人同步令牌导入面板并记录绑定。
- `GET /v1/bindings/{qq}` 用机器人读取令牌查看导入绑定。

使用 `Authorization: Bearer <令牌>`。请求正文包含字符串 `uid`、ISO 8601 字符串 `observedAt` 和 `characters` 数组。角色条目包含 `id`、`name`、整数 `level` 和 `fields` 数组。每个额外字段的 `label`、`value` 为字符串。没有观测到的字段可以省略，或者提交空的 `fields`。

知道 UID 且能使用这台机器人的人可以查询已分享的快照。QQ 解绑只解除该 QQ 的关联。停止分享时先停止同步，再用 `DELETE` 删除服务中的快照。

### 星图配装和图鉴

导入器识别星图 revision 2/3 的灵子实例 `items[].index`、五槽装备、原生词条、角色技能等级、奇波配置与服务器属性模块。网页导入和插件使用共享解析器，Windows 脚本上传经过筛选的相同字段。旧快照仍可查询，重新导入原始 `data.json` 才能恢复旧解析器舍弃的字段。

游戏配置名称、来源和图标地址存于 `data/panel-catalog.json`。运行 `python scripts/sync-bwiki-catalog.py` 可更新索引，加 `--refresh` 刷新 HTTP 缓存。查询时从本地读取配置，首次渲染图标仍需能访问图鉴图片 CDN。图鉴估算与实测属性分别标注。服务器属性按原始类型、模块与子模块展示，缺少可核对枚举或单位的值保留原 ID 和原值。
