# mainへの統合と短命なリリース候補（#480）

mainは唯一の継続的な統合先。機能が提供可能になるまでマージを待つ運用にはせず、未完成の入口を閉じて小さく統合する。公開制御と互換性の条件は [CONTRIBUTION](../CONTRIBUTION.md#統合とリリース) に従う。releaseブランチは候補の検証期間だけ存在し、独立した開発系列にはしない。

## 候補を作り、配布する

1. mainのCIと対象issueを確認し、候補に含まれる未完成機能のAPI・直接URL・アセット取得が閉じていること、DB移行・起動・ジョブが既存機能を壊さないことを確認する。
2. mainに含まれるSHAから `release/1.10` のようなブランチを作り、pushする。releaseへのpushはPlaywrightを含む全件CI、PR/mainは [ブラウザ検査の実行条件](CI_BROWSER_POLICY.md) に従う。同じ候補SHAの日次全件CIが成功済みなら、下記の照合条件を満たす結果をリリース前の検証に使える。ブランチ名・版番号は例であり、作成の指示ではない。
3. 候補を検証する。修正はまずmainに統合し、releaseをmainへfast-forwardする。releaseだけにmerge commitを作る場合も、そのcommit自体がmainへ統合済みでなければ配布できない。cherry-pickやforce-pushで候補の履歴を分岐させない。
4. 候補SHAを変えたら、そのSHAの全件CIと受け入れが必要になる。CI結果を再利用できない場合はreleaseへのpushで起動し、移行前のタグにpushトリガーがない場合は下記の手順で候補ブランチのCIを手動起動する。再実行は **Re-run all jobs** を使う。必要なジョブが欠けた部分attemptはリリースの根拠にできない。
5. 受け入れ済みのfull SHAに `v1.10.0` のような新しいタグを付けてpushする。タグは `v<major>.<minor>.<patch>`、候補は対応する `release/<major>.<minor>` または `release/<major>.<minor>.<patch>` に限る。既存タグは動かさない。タグ固定後に修正が必要になったら新しい版の候補として検証する。
6. 本番での実行前に、準備完了の報告とは別に、利用者へ対象の版と実施範囲を示してリリース開始を宣言する。同時に、実施予定の主な変更・利用者への影響と必要な操作・既知の制約を短いリリースノートとして提示し、詳細は既存のPRやリリース記録を参照する。その後、Actionsの **Deploy** を **main** から実行する。`action=release`、`commit_sha=<候補full SHA>`、`release_branch=<候補ブランチ>`、`release_tag=<固定タグ>`、`ci_run_id=<候補ブランチのpush/手動CIまたは同一SHAのmain日次CIで全件成功したrun ID>` を指定する。
7. backendとfrontend両方の成功、実環境の受け入れ、配布記録を確認してから候補ブランチを削除する。タグ・ECRイメージ・非公開releaseバケットの記録は残し、実際のSHA・タグ・CI/Deployのrun/attempt・受け入れ結果をABAffairsへ記録する。

タグ作成やCI成功は本番リリースの成功を意味しない。main上の制御workflowが明示的に実行する。AWS認証前に、同じリポジトリのCI workflow・イベント・ブランチ・full SHA・最新attemptの全ジョブ成功・タグの解決先・mainへの統合を照合する。候補ブランチのpush/手動CIに加え、同一SHAのmain日次CIを受け付ける。日次結果は、候補版のCI workflowと選択・集約スクリプトが制御側と一致する場合に限る。照合不能、失敗、skip、候補の移動・削除では停止する。以後の処理は検証したSHAに固定され、待機中にmainが進んでも対象を差し替えない。

CI定義の全ジョブ名をmainの制御側から照合するため、CI構成を変えた後の古い候補は再検証が必要になる場合がある。CIのジョブ名は一意な固定値とし、matrix化など構造を変えるときは候補検証も更新する。権限はGitHubのcontents/actions読取りと既存AWSロールを使い、releaseブランチへOIDCの信頼先を広げない。 日次結果の再利用は同じソースと検査契約の成功を根拠にする。外部レジストリやrunnerの状態まで再現する保証ではなく、OSパッケージ更新等により再検査が必要と判断した場合は候補CIを起動する。

## 失敗、再配布、緊急修正

検証・preflightに失敗した場合はbackendへ進まない。通常配布は共通の `deploy-production` 排他を保持し、既存の前進のみを許す受理記録 `last-normal.json` を維持する。古い祖先候補はskip、分岐した候補は停止する。失敗した受理済み候補や明示rollbackでも受理記録は巻き戻さない。

通常Deployの再実行は、pendingがあれば先に復旧してから **Re-run all jobs** を使う。候補ブランチ・タグ・CIを再検証し、preflight/backend/frontendは同じattemptだけで連携する。同じSHAのbackendイメージは再利用する。候補ブランチ削除後に通常配布をやり直すなら、タグのSHAから候補を作り直して全件CIを通す。backendの既存イメージへの再配布は `Deploy` の `action=rollback` とfull SHAで行え、候補ブランチやCI runを必要としない。

frontendの `rebuild-public` は現在配布中のpublicのSHAを使う。`rollback` は保存済み成果物と現在の公開データ世代を照合し、`recover` はpendingのSHAから再生成する。いずれもmain上の **Deploy frontend** から行い、候補ブランチの存続には依存しない。backendとfrontend/DBの切り戻しは別操作。[配布・復旧手順](../infra/release/README.md) と [backendの復旧](../infra/README.md#ロールバックbackendデプロイ) を参照する。

緊急修正は、本番タグから短命なhotfixブランチを作る。そこで直したcommitをPRでmainへcommitを保持するmergeで統合し、同じhotfixのSHAからpatch用release候補を作る。squash/rebaseでSHAを置き換えると候補がmainの祖先にならないため使わない。mainへ進んだ他の機能を取り込まずに修正commitを共有できる。通常は全件CI成功後にタグを固定して明示的に本番リリースする。全件完了前に進める場合は下記の早期hotfix条件を満たす。完了後にhotfix/releaseブランチを削除する。

移行前の本番タグにはreleaseへのpushトリガーがない。このタグからのhotfixでは、候補ブランチをpushした後にActionsの **CI** → **Run workflow** で **候補のreleaseブランチ** を選ぶ。CIの手動実行も全件検査になる。完了したrunのブランチ・full SHAが候補と一致することを確認し、そのrun IDをmainから起動するDeployへ渡す。mainやタグを選んだ手動CI、通常main push、PRのCIは代用できない。同一SHAのmain日次CIだけは上記の照合条件で利用できる。手動CIでも最新attemptの必要な全ジョブ成功・タグ・mainへの統合の照合は省略しない。古いCI定義に現在必要な検査が欠ける場合は、hotfix上の通常の修正commitでCI定義を揃え、そのcommitもmainへ統合してから候補を再検証する。

ただし、本番タグより先の候補を既に受理した後にrollbackしている場合、古い本番タグからのhotfixは受理履歴と分岐する。その場合は受理済みcommitの子孫で必要な変更をrevertしてから修正し、mainに統合して検証する。受理記録の削除・上書きで前進制約を回避しない。

## hotfixの差分検査を計画する

hotfixでは、PRの比較先であるmainではなく、運用側で現在の稼働版として確認したfull SHAを基点にする。対象が混在して単一の稼働SHAへ対応付かない場合は、先に対象と基点を整理する。実際の稼働確認、復旧判断、基点と候補を結び付けた計画・実行結果は非公開側で保存する。

レビュー済みの制御コードから、完全な履歴を持つソースリポジトリのGitオブジェクトを読んで計画する。候補のcheckoutや依存インストールは不要。計画器は候補コードを実行せず、候補内のworkspace定義と既存のPR用選択規則を使う。mainにだけ含まれる変更や作業ツリーの未コミット差分を混ぜない。

```sh
node infra/release/hotfix-plan.mjs "$SOURCE_CHECKOUT" "$BASE_SHA" "$CANDIDATE_SHA" > "$PRIVATE_PLAN"
```

成功した終了コードを確認してから結果を使う。出力の基点・候補・変更パス・選択理由・ブラウザ対象・制御コードのハッシュを保存し、候補が変われば作り直す。変更のない候補、祖先関係のない基点、不完全な履歴、解釈できないworkspace定義は計画できない。

これは検査計画であり、基点が本当に稼働中であること、不具合が直ったこと、検査成功やリリース許可を証明しない。影響する検査に加え、本番版で失敗し候補で成功する回帰試験などの修正有効性を別途確認する。実行側は選択したCIジョブの全matrixと共通の選択・集約処理を含め、同じ候補に結果を対応付ける必要がある。選択されなかったジョブも、緊急時に全件完了前のリリースを判断する場合には同じ候補で実行する。

既存Deployの全件成功条件はこの計画で置き換えない。緊急時の待機短縮には、非公開側の稼働版照合・修正有効性の証跡・緊急度の判断と、候補に固定した検査実行／結果照合を接続する必要がある。これは計画処理の出力だけで承認してよい操作ではない。

## hotfixの候補CIを実行・照合する

計画と同じ候補SHAを指すブランチで既存の全件CIを起動し、影響する検査と残りの検査を同じrunで進める。検査内容は候補側、照合はレビュー済み制御側を使う。候補のworkflow・選択・集約契約が制御側と異なる場合は停止し、互換性を確認して揃える。差分計画のブラウザ対象より広い全件Playwrightを実行するため、spec単位の待機短縮を保証する方式ではない。

制御側から、対象ソースのActions書込み権限を持つ `SOURCE_GITHUB_TOKEN` を明示して起動する。運用リポジトリの `GITHUB_TOKEN` は転用しない。

```sh
node infra/release/hotfix-ci.mjs start "$SOURCE_CHECKOUT" "$SOURCE_REPOSITORY" "$PRIVATE_PLAN" "$CANDIDATE_BRANCH" > "$PRIVATE_RUN"
node infra/release/hotfix-ci.mjs check "$SOURCE_CHECKOUT" "$SOURCE_REPOSITORY" "$PRIVATE_PLAN" "$CI_RUN_ID" > "$PRIVATE_OBSERVATION"
```

起動の応答に記録されたrun IDを照合に渡す。GitHub API 2026-03-10のdispatch応答を使い、最新runの検索で代用しない。通信失敗や応答欠落では自動で再送せず、Actionsで起動の有無を確認する。起動前に候補ブランチを照合し、実行後はrunと各jobのSHAを照合する。起動中にブランチが動いた場合も別候補の結果を受け入れない。既存の候補push CIまたは手動CIのrun IDを指定して照合だけ行うこともできる。公開ソースの照合には認証不要。実際の基点・計画・観測結果は非公開側に保存し、公開CIへ送るのは起動対象ブランチだけにする。

終了コード0は観測成功であり、検査成功ではない。`affectedStatus` は共通の選択処理と影響する全matrix、`remainingStatus` は残りの検査、`gateStatus` と `fullStatus` は全体集約を区別する。`failures` と `missing` も確認する。残りが失敗していても影響する検査だけは成功し得るが、それをリリース許可として使わない。実行中は同じrunを再照合し、再実行時は **Re-run all jobs** を使う。部分attemptや古いattemptの成功で不足を埋めない。

この観測だけでは本番リリースを許可しない。非公開側で修正前の不具合再現・同じ条件での修正後成功・緊急度・引き受ける残CIのリスクを確認する。

## 全件完了前のhotfix判断を本番入口へ渡す

早期判断は、証拠を確認した運用側の明示的な起動からのみ渡す。通常のDeploy入力は全件CI成功を要求する。運用側の呼出しは、確認した基点・対象・候補run/attemptと早期判断を固定して渡し、同じ候補の残CIを別ジョブで追跡する。証拠の自己申告やダイジェストだけを本人承認の代わりにしない。

cohostの早期経路は既存の本番リリース排他内で候補CI・タグ・main統合を照合し、backendの実コンテナ、public/adminの稼働版とpending状態を再確認する。待機中に稼働版が変わったら証拠と判断を作り直す。backendのビルド後にもCIを読み直し、ホスト上の変更直前に基点を再照合する。通常の受理履歴・DB履歴・イメージの検証を省略しない。

残CIの追跡は本番リリース排他を保持せず、同じ候補run/attemptを全件成功まで確認する。残検査失敗、API読取り不能、attempt変更、追跡期限切れを成功として扱わない。本番リリース後にこれらが判明した場合は、運用側で影響と復旧を判断する。DB変更等を伴い得るため自動rollbackは行わない。ホストへ直接行う操作はworkflowの排他外なので、運用側で同時操作を避ける。

## 導入と確認

この変更をmainへ統合すると、mainのCI完了による自動配布が止まる。この変更自体の本番配布やAWSの設定変更は移行の前提にしない。旧workflowで起動済み・待機中のDeployは自動で取り消されないため、切替時に完了を確認してから新候補を配布する。#312は従来経路での配布を妨げない既存変更として移行対象外。

ローカル/CIでは候補の不一致・CI失敗/省略・候補更新・同一SHA再実行・排他・受理履歴・保存成果物のrollbackを回帰検査する。実AWSでの最初の候補配布、再ビルド、復旧と削除後の追跡は運用側の受け入れとして残し、コードの検査だけで完了扱いしない。失敗したrunや `candidates/<Deploy run>-<attempt>.json` は検証の証跡であり、成功した配布の証拠ではない。
