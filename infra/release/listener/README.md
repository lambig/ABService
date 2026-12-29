# 公開変更の受信と再送

[起動・停止の順序](../README.md#保存後の自動再生成)に従う。専用プロセスを AWS の DB と接続できる場所で一つだけ動かす。
PostgreSQL のポートは公開せず、DB 内部ネットワークと外向き HTTPS を使う。
管理画面・backend には起動用の認証情報を渡さない。

## 実行環境

- 検証済みのソース、リポジトリ指定版の Node、AWS CLI v2 を用意する。
  ルートから `npm ci --prefix infra/release/listener --ignore-scripts` で専用依存を導入する。
  プロセス監督下で `node infra/release/listener/start.mjs` を実行し、異常終了時は再起動させる。
- DB は `PGHOST`、`PGPORT`、`PGDATABASE`、`PGUSER` と保護したパスワードファイルを使う。
  対象 DB への接続と LISTEN のみで足りる。テーブルの参照・更新権限や管理者権限は不要。
- `API_BASE_URL` は生成時と同じ公開 API の HTTPS origin、`FRONTEND_RELEASE_BUCKET` は記録先。
  専用の短期 AWS 権限を使い、`current.json` の GetObject と `pending.json` を prefix とする ListBucket だけを許可する。
- `OPERATIONS_REPOSITORY` は呼出元の owner/repo。`DISPATCH_TOKEN_FILE` は受信プロセスだけが読める
  [Actions 書込権限](https://docs.github.com/en/rest/actions/workflows#create-a-workflow-dispatch-event)のトークンファイル。
  対象を当該リポジトリに限定する。権限はこのワークフローだけには限定されないため、他の処理を起動できるリスクも含めて管理する。
  ファイルは API 呼出しごとに読み直す。引数、イメージ、ログには入れない。
- 受信側も `PUBLIC_REBUILD_ENABLED=true` でのみ起動する。運用側の同名変数とは別に設定する。

## 確認と再送

LISTEN 成立後と通知時に最新の公開結果を照合する。変更のない間は定期照会しない。
要求時の run ID をログに残し、その実行の終了を確認したら最新状態を再度照合する。
同じ公開記録に対して同じ内容が未反映の間は最大5回要求する。反映が進むか新しい公開内容になれば待たずに要求する。
比較中に世代が変われば最新状態を読み直す。照合や実行状態の取得は連続5回の障害で止める。
ログの `still outstanding` と `Cannot confirm` を監視する。通知自体は永続化しない。
起動失敗・接続断・応答喪失・上限到達時は次の順で確認する。

1. 最後の run と `pending.json` を確認する。実行中なら終了を待ち、途中状態が残れば手動復旧する。
2. DB 接続、公開 API、記録の読取り、認証の失敗を調べる。復元後は公開範囲の確認を先に済ませる。
3. 原因解消後に受信プロセスを再起動する。未反映分は現在の DB と公開記録から再判定される。
   比較情報のない記録へ切り戻した場合は、受信再開前に比較情報付きで手動再生成する。
   公開ページ・旧 URL・失効完了と記録を確認する。下書きだけの世代差は再送理由にならない。

通知の結合試験は使い捨てのローカル PostgreSQL に限る。接続環境変数を用意し、
`PGHOST=127.0.0.1 node --test infra/release/listener/commit.test.mjs` を空の DB に対して実行する。
