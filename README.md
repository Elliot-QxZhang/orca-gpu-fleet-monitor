# GPU Fleet Monitor

Orca 原生侧栏插件。默认页以 Fleet Monitor 风格的卡片并排显示各服务器的 CPU 和内存，包含在线状态、逻辑核数、内存已用 / 总量和最近 60 次采样的趋势。卡片下方的一行圆角徽标按设备编号排列。颜色随 GPU 计算利用率从绿（0%）经黄（50%）渐变到红（100%），灰色表示读数未知。悬停可查看百分比。[查看服务器总览](docs/sidebar.png)。

点击服务器（如 **191**）进入该机全部 NVIDIA GPU 的详情。点击左上角返回或按 Esc 回到总览。手动刷新作用于当前页面。[查看 GPU 详情示例（用户名及 PID 已替换）](docs/gpu-detail.png)。

## 安装

使用 Orca 桌面版 1.4.246 或更高版本及本机 OpenSSH 客户端。在 Orca 的 Settings → Plugins 中开启插件，然后在本目录执行：

```sh
orca plugin install . --json
```

首次安装会返回 `approval_required`。核对插件名 **GPU Fleet Monitor** 与权限，执行 Orca 返回的带 `--approve` 的完整安装命令。插件的 Node worker 以当前本机用户的权限调用 SSH，`storage:own` 用于保存本插件的设置。安装直接使用本目录的源码，无需编译或安装 npm 包。

在右侧活动栏选择 **GPU Fleet Monitor**。从本地目录安装后也可以用 CLI 打开：

```sh
orca plugin open local.gpu-fleet-monitor --panel fleet --json
```

## 连接服务器

插件调用本机的 `ssh`，由 OpenSSH 解析 `~/.ssh/config` 中的 Host、User、Port、IdentityFile、ProxyJump 等配置。总览通过 SSH 读取 Linux 的 `/proc/stat` 和 `/proc/meminfo`。GPU 徽标和详情需要可在非交互命令中运行的 `nvidia-smi`。进程用户和主机资源数据使用 Linux 自带的 `ps` 与 procfs。首次连接可先在终端用 `ssh 191` 确认主机身份并完成认证配置。以下只读命令可核对显存、算力及传感器数据：

```sh
ssh -oBatchMode=yes -oStrictHostKeyChecking=yes 191 \
  'LC_ALL=C nvidia-smi --query-gpu=index,name,memory.used,memory.total,utilization.gpu,temperature.gpu,power.draw --format=csv,noheader,nounits'
```

总览独立查询各服务器的 GPU 编号及计算利用率。进入 GPU 页时采集选中服务器的详细设备报告及进程。返回总览或切换设置时取消原页面的轮询。macOS 和 Linux 在 Unix 套接字路径长度允许时使用 `~/.ssh/gpu-fleet-%C` 复用连接，空闲 60 秒后释放。Windows 使用本机 OpenSSH 的连接设置。

## 配置和使用

点击侧栏右上角的齿轮。SSH 别名每行一个，增删或移动行即可更改监控列表和顺序。点击「保存」立即生效。首次打开按下列默认值连接，保存后的设置保存在 Orca 的插件存储中。空列表也可以保存。

```json
{
  "servers": ["191", "192", "193", "194", "196", "197", "200"],
  "refreshInterval": 5,
  "sshTimeout": 15,
  "showTemperature": true,
  "showPower": true,
  "compactMode": true
}
```

| 设置 | 含义 |
| --- | --- |
| servers | 按首页显示顺序排列的 SSH Host 别名，可使用字母、数字、点、下划线及连字符 |
| refreshInterval | 在线服务器两次采样开始之间的目标间隔，1–3600 秒 |
| sshTimeout | 单次 SSH 查询的总时限，含连接及远程执行，1–90 秒 |
| showTemperature / showPower | 显示 GPU 可用的温度（°C）或功耗（W） |
| compactMode | 减小 GPU 行间距，便于在窄侧栏中比较多张卡 |

### 服务器总览

CPU 利用率取两次间隔约 250 ms 的 CPU 计数器差值，扣除 idle 和 iowait。物理内存的已用量取 MemTotal 减 MemAvailable，旧内核缺少该字段时估算可用缓存。离线卡片显示错误，其他卡片继续独立刷新。

### GPU 详情

- **设备与历史**　每张卡单独显示型号、编号、算力、显存已用 / 总量（GiB）以及算力和显存占比曲线。两条曲线均保留本次进入该机后最近 60 次读数。显存条低于 50% 为绿，50% 至 80% 为黄，高于 80% 为红。
- **硬件读数**　显示架构、性能状态、空闲显存、显存 I/O、温度和功耗。「更多设备读数」可查阅显存预留、MIG、ECC、温度阈值等项目。有活动 NVLink 时附上驱动可读的链路状态、计数和错误。
- **进程**　每张卡的进程列表默认展开，按显存降序显示用户名、PID、计算／图形类型、GPU 使用率、进程显存、CPU 和主机常驻内存。点击「命令行」查看程序参数。CPU 用相邻采样的进程计数器差值，首次采样或计数器不可见时标为「平均 CPU」，取 `ps` 的生命周期均值。
- **数据来源**　设备根据 PCI 地址匹配。进程清单取自 `nvidia-smi -q`，进程级 GPU 利用率取自 `nvidia-smi pmon`。设备、驱动或权限限制下无法获取的值显示「—」或 N/A。进程已退出或 PID 不可见时可能显示「未知用户」。GPU 基本指标独立刷新。
- **连接排查**　若提示主机密钥校验失败，请在终端核对主机身份。若提示认证失败，请检查 Orca 进程可用的 SSH key 或 agent。找不到 `nvidia-smi` 时，可用上面的非交互命令检查远端 PATH 和驱动。

## 开发与验证

```sh
orca plugin validate . --json
orca plugin test . --json
orca plugin check . --json
orca plugin inspect . --json
```

`src/collector.mjs` 负责 OpenSSH 与 GPU 数据解析。`src/worker.mjs` 提供面板请求接口。`panel/` 包含原生 HTML 面板、独立轮询与卡片渲染。`test/` 包含 多主机并行、慢机隔离、重试、CPU／内存计算、GPU 与进程映射等测试。布局参考 [Fleet Monitor](https://github.com/mswdev/orca-fleet-monitor)，指标展示参考 [nvtop](https://github.com/Syllo/nvtop)。插件接口见 [Orca 开发文档](https://github.com/stablyai/orca/blob/main/docs/reference/plugin-authoring.md)。
