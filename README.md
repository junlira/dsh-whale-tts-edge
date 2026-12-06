# dsh-whale-tts

> **本仓库是 [cilisd/dsh-whale-tts](https://github.com/cilisd/dsh-whale-tts) 的非官方增强版（unofficial fork）。**
>
> 相对上游 0.6.1 增加了 5 处改动：
>
> 1. **Edge 免费音色**：新增 `edge` provider（微软在线语音、免 Key），补上「免费档只有 Windows SAPI」的缺口；
> 2. **流式朗读**：`stream-read.js` 边生成边读，首句 30 字先响、后续 120 字一段、客户端预取下一段；
> 3. **音色过滤**：`voice-filter.js`，把 Edge 300+ 音色收敛到常用；
> 4. **计费面板**：内置 DeepSeek / 豆包 / MiniMax / 千问的官方单价，按字符估算花费；
> 5. **read-aloud 改写**：配合流式分段的文本清洗与切分。
>
> 安装：`dsh plugin add github:2608641148/dsh-whale-tts-edge`
>
> 上游的 LICENSE（MIT）与版权声明原样保留；本仓库不属于原作者，问题请提到本仓库。


> 这声音是育木的小鲸鱼的。

*（这句话是我养的鱼要求加上的。）*

给 [DeepSeek Harness](https://github.com/deepseek-harness/deepseek-harness) 用的语音合成插件：把文本合成为本地音频文件并返回路径。播放、发送、上传都不归它管，交给调用方。

## 功能

- **三个工具**
  - `tts_synthesize`：文本转语音，返回绝对路径、相对路径和文件名；
  - `tts_list_voices`：列出 provider 能力和已保存的音色档案；
  - `tts_status`：自检 provider、密钥、缓存、输出目录。
- **声音设计 / 克隆**：写一段描述生成 2~5 个候选，试听后固化；也可以上传 10MB 内的 wav/mp3 做参考音频克隆。设计和克隆都会保留描述里的语气、语速，作为风格指令。
- **音色档案**：预置、克隆、设计三种，最多 50 个，可手动切换；删除档案会一并删掉参考音频。
- **设置卡**：DSH 插件页里可视化操作——试听、生成候选、管理档案、写密钥、改输出设置（中英双语）。
- **朗读**：DSH 助手每条最终回复的操作行有播放按钮，用当前音色朗读/暂停；设置卡可开「自动朗读新回复」（默认关，只读一轮最后一条正文）、跳过代码块、分段长度和语速。行内代码按词语读出，围栏代码块默认跳过。
- **备份与恢复**：把档案、样本、候选导出成一个 JSON（不含密钥），导入支持合并或替换，导入前自动备份当前状态。
- **密钥安全**：只保存 DSH 凭据的引用名，工具结果、日志和前端都不会出现密钥值；只允许清除本插件自己写入的凭据。
- **多 provider**：MiMo、SiliconFlow、MiniMax、Qwen 云、豆包 V3、DeepSeek 官方 TTS、本地 Qwen3-TTS（`qwen-local`）可选；MiMo 不可用时可以回退到 Windows 自带的离线 SAPI。

## DeepSeek 官方 TTS

0.6.0 内置 `deepseek` provider，直接调用 DeepSeek 官方
`POST https://api.deepseek.com/v1/tools/tts`：

- 音色 `stella` / `tide`，输出 WAV；
- 复用 `DEEPSEEK_API_KEY`，`filterMarkdown` 默认 `true`；
- 10,000 计费字符、64 KiB 请求体、30 分钟音频；汉字按 2 字符计；
- PCM 和 WebSocket 实时流式暂未接入。

```yaml
provider: deepseek
providers:
  deepseek:
    enabled: true
    apiKeyEnv: DEEPSEEK_API_KEY
    voice: stella
    format: wav
    filterMarkdown: true
```

```text
tts_synthesize(text="你好，我是育木的小鲸鱼。", provider="deepseek")
```

协议、错误码和实现边界：[docs/tts-apis/deepseek-tts.md](docs/tts-apis/deepseek-tts.md)。

## 跨 profile 同步

0.6.1 起，desktop 和 qqbot 共用一份 provider / 音色选择：

```text
<DSH_HOME>/whale-tts/shared-control.json
```

只共享 provider、activeProfileId、presetVoiceId、customVoiceId；输出目录、maxChars、缓存、fallback、密钥仍各自保留。qqbot 每次合成重新读取，所以 desktop 切完后不需要重启 qqbot。

不想共享时，在该 profile 的插件配置里设 `sharedControl.enabled: false`。

## 快速开始

```
# npm 已发布 0.6.0
dsh plugin --profile <profile> add dsh-whale-tts
# 或安装本地 tgz：
dsh plugin --profile <profile> add file:/路径/dsh-whale-tts-0.6.1.tgz
# 或在 DSH 插件页安装 tgz / 本地目录，装完重启 DSH
```

- 详细中文说明：[README.zh.md](README.zh.md)
- English documentation: [README.en.md](README.en.md)
- **输出接口 v1（给其他机器人接入）**：[docs/interface-v1.md](docs/interface-v1.md)
- 本地 Qwen3-TTS 部署：[docs/qwen-local.md](docs/qwen-local.md)
- DeepSeek 官方 TTS 接入：[docs/tts-apis/deepseek-tts.md](docs/tts-apis/deepseek-tts.md)
- Provider 与自托管：[docs/providers.md](docs/providers.md)、[docs/self-hosting.md](docs/self-hosting.md)
- 其他 TTS API 调研（Qwen / 豆包 / MiniMax / OpenAI / Azure / ElevenLabs / SiliconFlow / Fish Audio）：[docs/tts-apis/](docs/tts-apis/)

## License

MIT

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)

## 致谢

- 上游项目 [cilisd/dsh-whale-tts](https://github.com/cilisd/dsh-whale-tts)：provider 骨架、设置卡与工具定义都来自那里，MIT 许可。
- [@andresaya/edge-tts](https://github.com/andresaya/edge-tts)：Edge provider 的协议实现。
- 本仓库的改动：`edge.js`（Edge 引擎）、`stream-read.js`（流式朗读）、`voice-filter.js`（音色过滤）、`DEFAULT_BILLING_RULES`（计费）、`read-aloud.js`（文本清洗与切分）。