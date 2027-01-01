# Bundled font licenses

The OFL fonts and their copyright notices are listed below. The complete
SIL Open Font License 1.1 text is in `OFL-1.1.txt`.

| Directory | Font | Copyright / source |
|---|---|---|
| `noto-sans-sc/` | Noto Sans SC v40 | Copyright Google Inc. Source: [Google Fonts](https://github.com/google/fonts/tree/main/ofl/notosanssc); packaged from [`@fontsource-variable/noto-sans-sc` 5.3.0](https://www.npmjs.com/package/@fontsource-variable/noto-sans-sc). Complete notice: [`Noto-Sans-SC-License.txt`](noto-sans-sc/Noto-Sans-SC-License.txt); asset hashes: [`SHA256SUMS`](noto-sans-sc/SHA256SUMS). |
| `smiley-sans/` | Smiley Sans / 得意黑 | Copyright © 2022–2024 atelierAnchor. Reserved Font Names: Smiley, 得意黑. <https://github.com/atelier-anchor/smiley-sans> |
| `douyin-meihaoti/` | DouyinSans / 抖音美好体 | Copyright © 2023 Beijing Zitiao Network Technology Co., Ltd. <https://github.com/bytedance/fonts> |
| `qingsong-shouxieti-yi/` | JasonHandwriting1 / 清松手写体一 | Copyright © 2020 Jason (Yu Ching Sung). <http://www.writes.com.tw> |
| `qingsong-shouxieti-san-p/` | JasonHandwriting3p / 清松手写体三P | Copyright © 2020 Jason (Yu Ching Sung). <http://www.writes.com.tw> |
| `zcoolqingkehuangyou/` | ZCOOL QingKe HuangYou / 站酷庆科黄油体 | [Original font](https://github.com/google/fonts/blob/d50d12f162efc7bde4ce60f64b03949c56c9f317/ofl/zcoolqingkehuangyou/ZCOOLQingKeHuangYou-Regular.ttf) · [Copyright and OFL 1.1](zcoolqingkehuangyou/OFL.txt) |
| `mashanzheng/` | Ma Shan Zheng / 马善政毛笔楷书 | [Original font](https://github.com/google/fonts/blob/d50d12f162efc7bde4ce60f64b03949c56c9f317/ofl/mashanzheng/MaShanZheng-Regular.ttf) · [Copyright and OFL 1.1](mashanzheng/OFL.txt) |
| `zcoolxiaowei/` | ZCOOL XiaoWei / 站酷小薇体 | [Original font](https://github.com/google/fonts/blob/d50d12f162efc7bde4ce60f64b03949c56c9f317/ofl/zcoolxiaowei/ZCOOLXiaoWei-Regular.ttf) · [Copyright and OFL 1.1](zcoolxiaowei/OFL.txt) |
| `zcoolkuaile/` | ZCOOL KuaiLe / 站酷快乐体 | [Original font](https://github.com/google/fonts/blob/d50d12f162efc7bde4ce60f64b03949c56c9f317/ofl/zcoolkuaile/ZCOOLKuaiLe-Regular.ttf) · [Copyright and OFL 1.1](zcoolkuaile/OFL.txt) |
| `zhimangxing/` | Zhi Mang Xing / 志莽行书 | [Original font](https://github.com/google/fonts/blob/d50d12f162efc7bde4ce60f64b03949c56c9f317/ofl/zhimangxing/ZhiMangXing-Regular.ttf) · [Copyright and OFL 1.1](zhimangxing/OFL.txt) |

## Opening older projects

Five formerly bundled display fonts did not have documented permission for
redistribution inside a software package. Their names remain valid in saved
projects. Styles that request a historical CSS family try a matching installed
font first. Otherwise the editor loads a bundled alternative, so line breaks
and glyph shapes may change. New font choices show the actual family names.

| Previous family | Offline fallback |
|---|---|
| Pangmen Zhengdao Biaoti Ti | ZCOOL QingKe HuangYou |
| Pangmen Zhengdao Qingsong Ti | Ma Shan Zheng |
| Huxiaobo Nanshen Ti | ZCOOL XiaoWei |
| Huxiaobo Saobao Ti | ZCOOL KuaiLe |
| Huxiaobo Zhenshuai Ti | Zhi Mang Xing |

The five replacement files were compressed from the pinned Google Fonts TTF
sources with fontTools 4.68.0 and Brotli 1.2.1. The complete glyph order,
Unicode mapping and horizontal metrics were checked against the source.
No glyphs were removed. See [display-sources.json](display-sources.json)
for source, license and bundled file digests.
