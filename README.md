# 本社部フットサルリーグ

大会の対戦表作成、得点入力、順位集計をスマートフォンとPCで行うWebアプリです。

| 構成 | 技術 | 置き場所 |
| --- | --- | --- |
| 画面 | React、Vite、TypeScript | `frontend/`（GitHub Pages） |
| API | Hono、TypeScript | `backend/`（Cloudflare Workers） |
| データベース | Cloudflare D1 | `backend/migrations/` |
| 共通の計算（対戦表の自動作成、順位） | TypeScript | `shared/` |

## 公開の手順（最初の1回だけ）

1. **Cloudflare のAPIトークンを作る**
   Cloudflare ダッシュボードの「My Profile」→「API Tokens」→「Create Token」で「Edit Cloudflare Workers」のテンプレートを選び、権限に「Account / D1 / Edit」を追加して作成します。
2. **workers.dev のサブドメインを用意する**
   ダッシュボードの「Workers & Pages」を一度開くと作成できます。
3. **GitHub にシークレットを登録する**
   リポジトリの「Settings」→「Secrets and variables」→「Actions」で、次の3つを登録します。

   | 名前 | 値 |
   | --- | --- |
   | `CLOUDFLARE_API_TOKEN` | 1で作ったトークン |
   | `CLOUDFLARE_ACCOUNT_ID` | Cloudflare のアカウントID |
   | `ADMIN_PASSWORD` | 管理者パスワード（12文字以上の推測されにくいもの） |

4. **GitHub Pages の公開元を変える**
   「Settings」→「Pages」→「Source」を「GitHub Actions」にします。
5. **`main` ブランチに取り込む**
   テスト、データベースの準備、API、画面の順に自動で公開されます。以後も `main` への反映だけで更新されます。

公開先は <https://uniqueseaweb.github.io/FutsalLeague/> です。別のドメインで公開する場合は、`backend/wrangler.jsonc` の `ALLOWED_ORIGINS` も変えてください。

管理者パスワードを変えるときは、`ADMIN_PASSWORD` を登録し直して「Actions」から「テストとデプロイ」を実行します。変更前のログインはすべて無効になります。

## 大会当日までの流れ

管理者も参加者も同じURLを使います。右上の「管理者」からログインすると、同じ画面に編集用のボタンと「管理」メニューが加わります。

1. 管理者が大会を作り、チームを登録する（過去のチームから選択可）。開催日は空欄でもよく、あとから「管理」で設定できる
2. 「対戦表」で開始・終了時間と使うコートを選んで自動作成し（終了時間まで全コートをなるべく使い、続けて出るのは2試合までにする。総当たりでも時間が余れば再戦を入れる。初期値は19:15〜21:45、3コート）、必要なら1試合ずつ直す。コートは大会の作成時に名前を入れて登録し、あとから「管理」で追加・削除・変更できる（次に作る大会の初期値にもなる）
3. 「管理」でURLをコピーして送る。参加者はメンバーを登録する（同じ名前のチームが過去に参加していれば、そのメンバーから選べる）
4. 当日、「管理」で「開催中」にする。参加者は試合ごとに得点を入力し（得点者は後から変更できる）、最後に「試合結果を確定する」を押す。表示は開催中なら15秒ごとに自動で新しくなり、画面上の更新ボタンですぐに読み込むこともできる。終了予定を過ぎても未確定の試合は、対戦表と順位の画面で知らせる
5. 急な不参加や追加は「チーム」で変更し、「対戦表」の「対戦表を編集する」→「自動で組み直す」で残りを組み直す
6. すべての試合が確定すると、管理者の対戦表と順位の画面に大会の終了を促す案内が出る。「終了」にすると優勝チームが決まり、参加者は変更できなくなる。チームの追加・不参加・棄権は、管理者も「開催中」に戻すまでできない

## 集計のルール

- ポイント = 勝ち点 ÷ 試合数（勝ち3、引き分け1、負け0）。`shared/standings.ts` で変更できます
- 同ポイントなら得失点差、それも同じなら同順位
- 結果を確定した試合だけを集計する
- トップ画面のスタジアムと優勝発表のゴールの3D（`frontend/src/three/`、Three.js）は文字のあとに読み込む。使えない端末では線画を表示する
- マイチームは「対戦表」かチームの画面で登録する。端末ごとに保存し、対戦表や順位表で目立たせる
- オウンゴールは加点される側のチームに入力し、個人得点には含めない
- 年度は4月始まり

## 開発

Node.js 22 以上が必要です。

```sh
npm install
cp backend/.dev.vars.example backend/.dev.vars
npm run dev:backend    # http://localhost:8787
npm run dev:frontend   # http://localhost:5173（別のターミナルで）
```

ローカルの管理者パスワードは `backend/.dev.vars` の値です。

```sh
npm test           # 対戦表・順位・APIのテスト
npm run typecheck
npm run build
```

`backend/wrangler.jsonc` を変えたら `npm run types -w backend` を実行してください。データベースの変更は `backend/migrations/` に新しいSQLファイルを追加します。

`2025/` は以前の試作で、このアプリでは使っていません。
