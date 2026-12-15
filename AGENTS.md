# 项目约定

本目录是可直接安装的 Orca GPU Fleet Monitor 插件，入口为 `orca-plugin.json`。安装、连接和配置说明见 `README.md`。

- 默认总览展示各服务器 CPU 和内存，点击服务器进入其全部 GPU 的详情页。每台服务器独立采集、更新与重试。
- 采集逻辑放在 `src/`，通过本机 OpenSSH 执行固定的只读 Linux 和 NVIDIA 查询。远端保持零插件依赖。
- 面板逻辑放在 `panel/`，沿用 Orca 的主题变量。显存计算保留原始 MiB 精度，仅在显示时换算 GiB。
- 修改后运行 `orca plugin validate . --json`、`orca plugin test . --json` 和 `orca plugin check . --json`。HTML 面板的交互需要另做渲染验证。
