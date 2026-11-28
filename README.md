# 蓝色星原 Yunzai 插件

适配 Miao-Yunzai 的《蓝色星原：旅谣》查询插件。首版收录涂山小玉和寒悠悠，提供文本图鉴、角色列表和 BWIKI 攻略链接。回复由本地数据生成，无需额外安装依赖或启动网页服务。

## 安装与更新

### 使用 Git 安装（推荐）

需要已经运行的 Miao-Yunzai 和 Node.js 18 或更高版本。在 **Miao-Yunzai 根目录**打开终端，执行：

```bash
git clone --depth=1 https://github.com/li3464/azur-promilia-plugin.git plugins/azur-promilia-plugin
```

仓库目前为私有，克隆时需要使用有读取权限的 GitHub 账号。克隆完成后重启 Miao-Yunzai，在 QQ 发送 `#星原帮助` 验证安装。

### 更新插件

在 Miao-Yunzai 根目录执行以下命令，然后重启机器人：

```bash
git -C plugins/azur-promilia-plugin pull --ff-only
```

### 手动安装

在 GitHub 仓库页面下载 ZIP，将解压后的目录改名为 `azur-promilia-plugin`，放进 Miao-Yunzai 的 `plugins` 目录。确认插件目录下直接包含 `index.js`，然后重启 Miao-Yunzai。手动安装的版本需要重新下载以更新。

## QQ 指令

| 指令 | 回复 |
| --- | --- |
| `#星原帮助` | 查看插件指令 |
| `#星原角色列表` | 查看已收录角色 |
| `#星原涂山小玉图鉴` | 查看角色摘要及资料页 |
| `#星原小玉攻略` | 获取角色攻略链接 |

可省略 `#`，也可以在「星原」后或角色名后加空格。所有指令都使用「星原」，便于与其他插件共存。

## 维护数据

角色与别名维护在 `data/characters.json`。每条记录包含角色名、别名、星级、元素和职业。`guide` 填写 BWIKI 攻略页的页面名，暂无专属攻略时可以省略。更新文件后重启机器人加载。角色未收录时，机器人会回复说明并提供完整图鉴入口。

角色资料以[蓝色星原 BWIKI 角色图鉴](https://wiki.biligame.com/ap/角色图鉴)为来源，攻略可能基于旧版本。

## 本地检查

在仓库根目录执行 `npm test`。
