# 外部から取り込んだスキル

Claude Code で使うスキルです。アプリの動作やビルドには関係しません。frontend-design は Apache License 2.0、ほかは MIT ライセンスです。

| スキル | 取得元 | コミット・版 |
|---|---|---|
| ui-ux-pro-max | https://github.com/nextlevelbuilder/ui-ux-pro-max-skill | c5bf3c9af7498dd38ffc0cf74b3c244208d42ea6 |
| ponytail、ponytail-review、ponytail-audit、ponytail-debt | https://github.com/DietrichGebert/ponytail | c01848810e995f356b91dfcf5d1d24fa8c5dda67 |
| frontend-design | Anthropic 公式プラグイン frontend-design | 1.1.1 |

- 中身は変更していない。ui-ux-pro-max は、テストと、検索に使わない検証用ファイルを除いた
- ponytail は、フック（自動実行の仕組み）と、PRの自動作成などのスキルを除いた
- 自動では更新されない。更新するときは、取得元の差分を確認してから置き換える
