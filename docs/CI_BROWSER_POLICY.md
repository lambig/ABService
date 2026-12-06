# ブラウザ検査の実行条件

保証する故障とテスト層の選択は [CONTRIBUTION.md](../CONTRIBUTION.md#検証の目的層終了条件) を正本とする。Playwrightを使うブラウザ結合試験と、実backend・DBを含むapplication E2Eを区別する。変更したシナリオはリリース前まで延期せず、release候補では残すと決めた全スイートを実行する。

## 変更から実行範囲を選ぶ

基本検査は `scripts/ci-policy.mjs`、ブラウザ検査は `scripts/browser-policy.mjs` が選択する。PRはmerge-base、mainはpushのbeforeから、削除・rename元も含む差分を使う。比較元がなければ全件、差分取得の失敗はCI失敗とする。選択結果はCIのSummaryへ残す。

| 起動・変更 | ブラウザ検査 |
| --- | --- |
| release push・手動実行・日次 | 全スイート・全シナリオ |
| PR/mainのシナリオのみ | 変更したspec。削除・rename元は残った対象スイート全体 |
| 共通fixture・Playwright設定・起動処理 | 影響するスイート全体 |
| PRの公開フロント内の通常ファイルのみ | 公開成果物を読むspecと管理プレビューとの比較を選ぶ。並列実行のproject分類と入力依存は別に扱い、シナリオ一覧に未分類・欠落があればapplication E2E全件へ戻す |
| PRのアプリ・共有ライブラリ | workspace依存を辿ったスイート。公開/管理画面・backend・構成変更はapplication E2E。管理画面変更は端末準備を含むoffline-playerも選択 |
| 管理画面のVitest対象（`src/lib/**/*.test.ts`、`src/components/**/*.test.ts`）・専用config/setupだけ | ブラウザを省略し、applicationの単体・コンポーネント検査を継続。実装変更との混在時はその実装の範囲も選択 |
| mainの通常アプリコード統合 | 全件の重複実行を省略。基本検査とapplicationのSSG/ローダー受け入れは継続 |
| lockfile・package metadata・CIツール・未知/空の差分 | 全件 |

試聴成果物・CSP・入口の変更は、実際の配信経路を検査するoffline-playerのdeliveryシナリオも選択する。基本検査はworkspaceとジョブ入力から選ぶ。公開・管理フロント内の通常ファイルはFrontend検査と実スタック受け入れを選び、Backend・API型再生成・両アーキテクチャのコンテナ検査は、その入力が変わらなければ省略する。生成API型とRedocly設定の変更は再生成の対象とする。独自のRedocly設定が存在する場合は、参照先の範囲を推定して省略せず再生成を継続する。共有ライブラリ、依存定義、backend、Docker、infra、未知の入力はこの省略を行わない。IaCはinfra変更と選択不能時に実行する。

applicationジョブはブラウザ省略時もスタック準備、公開データ世代/撤回済みページのSSG、初期データローダーの受け入れを実行する。application E2Eが選ばれた場合はジョブ自体も必ず選ぶ。管理画面の単体試験だけの変更で、これら非ブラウザの作業まで省略する選択にはしていない。

## 実行と追加時の契約

workspaceの基本検査の所有は各 `package.json` の `abservice.ciTracks` に `application`・`listening` の配列で宣言する。共有workspaceは両方を指定する。未宣言は両方、空の配列・未知の名前は検査失敗とする。workspaceの追加・所有変更だけでCI選択ツールを変更する必要はない。

`scripts/browser-ci.mjs` はspec名を正規表現としてエスケープし、シェル展開せずPlaywrightへ渡す。限定実行では `--list` で全指定ファイルにシナリオがあることを確認し、ゼロ件を成功にしない。対象コードはCIのcheckoutを使い、applicationのproject順序・worker数を維持する。

シナリオは `e2e/src/specs/` またはブラウザworkspaceの `e2e/` に置く。共通処理は同じテストディレクトリかapplicationの `e2e/src/support/`・`e2e/scripts/` に置き、別workspaceの利用はpackage依存へ宣言する。新しい `test:browser` workspaceはsuite/jobへ、applicationシナリオはPlaywrightのproject分類へ登録する。

offline-playerはCIで2つのrunnerへspec単位で分割し、それぞれ専用の試験サーバーと1 workerで実行する。サーバーが返す版の切替は同じrunner内で直列に保つ。限定選択は分割前に全指定specの収集を照合し、選択全体がゼロ件なら失敗する。選択全体が存在し、片側に割当がない場合だけ、その片側を正常終了する。PCから端末への準備フローは2側で一度実行する。候補CIの照合は両方のjob名の成功を要求する。

CI gateは選択されていないジョブのskipだけを認める。release・手動・日次CIは全ジョブと全ブラウザの成功を必須とし、デプロイ前にもapplicationの `Run E2E` 成功を確認する。候補変更・旧タグからのhotfixは [RELEASE_WORKFLOW](RELEASE_WORKFLOW.md) に従う。新しい検査が必要な旧候補はCI定義も揃える。

日次CIは実行対象のmainのSHAで全件を検査し、通常pushとは別の排他グループを使う。日次で選択漏れが分かった場合は該当入力のPR選択規則を直す。同じ候補SHAの日次成功を本番リリース前の検証に使う条件は [RELEASE_WORKFLOW](RELEASE_WORKFLOW.md) に従う。hotfixの出荷条件は、この選択規則とは別に扱う。
