# ABService

WebService/Site implementation for my own use

## 技術スタック

- **バックエンド**: Quarkus（Reactive）/ Java（Amazon Corretto）/ Gradle
- **データベース**: PostgreSQL（Flyway・Hibernate Reactive Panache）
- **オブジェクトストレージ**: S3互換（本番はS3、開発はMinIO）
- **フロントエンド**: Astro + Svelte（管理画面・公開画面とも静的ビルド）
- **インフラ**: AWS（EC2 + CloudFront + RDS + S3）/ Docker Compose（ローカル）

固定バージョンの運用方針は [CONTRIBUTION.md](CONTRIBUTION.md) の「技術スタックの固定と昇格」、実際の版は `backend/gradle.properties` / `backend/build.gradle` / `backend/gradle/wrapper/gradle-wrapper.properties` が正。

## 設計と規約

現行の構造・スキーマ・APIの正は実装（実クラス / `backend/src/main/resources/db/migration/` / 静的解析の設定）であり、ドキュメントには再記述しない。

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) - 構成・境界・経路（CloudFrontのパスベースルーティング、認証方式、アセットの経路）
- [docs/DECISIONS.md](docs/DECISIONS.md) - 設計判断の記録（なぜその構造にしたか）
- [docs/CODING_GUIDELINES.md](docs/CODING_GUIDELINES.md) - 設計上の意図と、静的解析で強制しているルールの索引
- [Issues](https://github.com/lambig/ABService/issues)・[milestone](https://github.com/lambig/ABService/milestones) - 進捗と受け入れ。順序と依存は[ロードマップ #224](https://github.com/lambig/ABService/issues/224)を参照
- [backend/TEST_GUIDE.md](backend/TEST_GUIDE.md) - テスト分離規約
- [docs/README.md](docs/README.md) - ドキュメント記述規約（何を文書に書き、何を書かないか）

## 本番リリースと復旧

管理画面からの試聴用FLAC登録は [登録・関連付け・復旧マニュアル](docs/ADMIN_AUDIO_REGISTRATION.md) を参照してください。

ABService 側の構築・本番リリース・ロールバック機構の技術的な操作と契約は [infra/README.md](infra/README.md) を正とします。設定項目と実行コマンドはそこを入口に参照してください。

実環境での作業順序・停止条件・切替判断・証跡は、非公開の運用リポジトリ（ABAffairs）を正とします。実環境の設定値・投入する本文や画像もそこで管理します。公開リポジトリには実ドメインやアカウント固有値を置かず、秘密値は Git に保存しません。

開発側の依存関係とリリース阻害条件は [ロードマップ #224](https://github.com/lambig/ABService/issues/224)・各 issue・milestone、v1.0 のスコープは [#132](https://github.com/lambig/ABService/issues/132) を正とします。進捗は各 issue と milestone で管理します。CI 通過と本番受け入れは別で、実環境での配信・復旧・監視の確認が必要です。

## 開発

### JJ workspaceで並行開発する

WSL2/Linux x86_64、Git 2.42以上、Docker Compose v2、ホストのNodeを使います。アプリ用のJDK・Node・npm・JJは `docker/workspace/Dockerfile` が揃えます。対応するJJは0.47.1です。WSLのLinuxファイルシステム内に専用checkoutを用意し、既存の未コミット変更を別作業へコピーしません。

```bash
bash scripts/install-jj.sh "$HOME/.local/bin"
export PATH="$HOME/.local/bin:$PATH"
# 既存checkoutにJJ管理を追加する。公開用Git identityはCONTRIBUTION.mdに従って設定する。
jj git init --colocate
bash scripts/setup-workspace-hooks.sh
npm run workspace -- create alpha
npm run workspace -- create beta
```

Windowsから短いWSLコマンドを繰り返し呼ぶ場合、native DockerのコンテナだけではWSLの稼働が維持されない構成があります。PowerShellで `./scripts/wsl-session.ps1 start <distribution>` を初期操作として実行し、`status` で確認します。対象環境を停止した後に `stop` でこの補助プロセスだけを終了します。ディストリビューション全体や他のWSLセッションは停止しません。

新しいworkspaceは元のcheckoutの隣へ作られます。既定の親は `main@origin` です。別の親を選ぶときは `create alpha <revision>` と明示します。作業ごとに別のworking-copy commitを持ち、共有するのは履歴です。初期化済みのworkspaceへ環境だけを登録する場合は、その中で `npm run workspace -- init <id>` を使います。

各workspace内で日常操作を行います。

```bash
npm run workspace -- up alpha
npm run workspace -- status alpha
npm run workspace -- exec alpha bash backend/gradlew -p backend test
npm run workspace -- exec alpha npm run test:patterns
npm run workspace -- logs alpha apps
npm run workspace -- stop alpha
npm run workspace -- up alpha
# 対象環境のコンテナと永続データを破棄する。ソースとJJ履歴は残る。
npm run workspace -- destroy alpha
```

起動時と `status` に表示されるURLを使います。ポートの記録は `.dev-env/state.json`、アプリのログは `.dev-env/logs/` です。ポートが別プロセスに使用されていれば起動は失敗し、そのプロセスを停止しません。`stop` はデータを保持し、`destroy` は対象のComposeプロジェクトだけを削除します。従来のComposeファイルや自動overrideは読み込まず、既存環境のデータも移し替えません。設定済みworkspaceでは `scripts/dev.sh` も同じ起動入口を使います。

DevContainerを使う場合は、WSLで環境を初期化・起動してからそのworkspaceを開きます。`.devcontainer/devcontainer.json` は生成済みComposeの `tools` に接続します。終了時の停止・破棄は上の入口で明示します。

統合テストは `exec <id> bash backend/gradlew -p backend integrationTest` で環境内の専用DBを使います。E2Eはブラウザの準備を含む既存の[E2Eガイド](e2e/README.md)に従います。同じポートを使う開発サーバーとE2E配信を同時には起動せず、E2E用backendにはテスト画面のoriginを `CORS_ORIGINS` で明示してください。`tools` とアプリはその環境のネットワークを共有するため、E2E起動スクリプトのローカル専用DB保護は維持します。同じworkspaceで同じ生成先を使うビルドを同時実行する場合の競合は、別workspace間の分離とは別です。

#### 履歴・公開前確認

```bash
jj status
jj describe -m 'feat: describe this task'
jj bookmark create feat/example -r @
# 他workspaceでの履歴変更によりstaleとなった場合
jj workspace update-stale
```

`setup-workspace-hooks.sh` は公開用のローカルidentityをJJへ引き継ぎ、共有Git管理領域へ検査を設置します。JJ 0.47.1は内部のGit pushへ `--no-verify` を渡すため、専用のGit実行入口でこれを取り除き、GitとJJの送信前に同じ検査を実行します。スクリプト更新時はセットアップを再実行します。backend・品質規則・検査入口・toolchainに関わる変更では、pre-pushが送信する各headを専用の作業場所へ展開し、既存pre-commit相当の品質タスクを実行します。現在のworking copyや手書きの成功記録では代用しません。実DBのintegrationTestは、この送信前検査へ一律には追加しません。

実行には固定toolchainを持つtools環境と `JAVA_HOME` が必要です。検査ログと成功記録はworkspace内の `.dev-env/quality/` に保持します。対象tree・実行器・Java・Node・タスクと実行条件が一致する成功だけを再利用し、証拠の変更・失敗・中断時は再検査します。新しい作業場所とHOMEを使い、共有するのは専用のGradle依存キャッシュだけです。複数refは全headの成功後に送信します。成功記録は同じOS権限で動くコードから保護された署名ではなく、意図的なフック迂回に対する隔離には使いません。

公開前には、完全なbase/head SHAを固定して次の入口から差分・途中コミット・レビュー雛形を生成します。`base` には公開済みmain上のcommit ID、`head` には対象bookmarkのcommit IDを指定します。`prepare` は両者の共通祖先を確認範囲のbaseとして記録します。mainが別作業で進んでも、記録したbaseが公開履歴に含まれ、対象headと送信先ブランチが変わらなければ確認記録を再利用できます。

```bash
node scripts/publication-check.mjs prepare <base> <head> origin refs/heads/feat/example
jj git push --bookmark feat/example
```

生成先は共有Git管理領域の `abservice-publication/<head>/` です。履歴とファイル一覧は各マージの全親との差分も含み、途中のマージで追加して後で削除した内容も確認対象に残します。送信前に `diff.patch` と `history.patch` の全内容・追加ファイル・コミットのメタデータを確認し、`review.template.json` を元に `review.json` を保存します。ファイル別所見、機密確認、実行済みの検証を記録し、正確な送信先と証拠をレビュー担当が読める場所で提示します。公開する本文・画像等は別途確認して `materials` にそのファイル・SHA-256・所見を対応付けます。確認前の雛形を機械的に合格へ書き換えません。管理側で下記の発行基盤と保護条件を準備した環境では、対象tools内からGit pushとPR提出・更新を行います。ホスト資格情報をコンテナへコピーしません。未設定の環境で管理者のtokenへ自動的に切り替える機能はありません。

検査は証拠の欠落・変更、送信先ブランチの競合や公開済みbaseの失効、既知のトークン形式や模擬機微情報を拒否します。内容の意味や全種類の秘密を自動判定するものではなく、公開前の内容確認は必要です。main・releaseブランチ・タグ・削除はこの入口で扱いません。GitHubコネクタ等のGitフックを通らない公開にも同じ内容確認を行います。フックを無効化した操作や別のGit実行入口に対するセキュリティ隔離ではありません。

#### エージェントの実行場所と権限

編集は対象workspace、コマンドは `workspace exec` または接続した `tools` 内で行います。ソース、JJの共有管理領域、Git管理領域を同じ絶対パスでマウントし、キャッシュ・一時ファイル・生成物は各環境へ保持します。別workspaceの履歴を書き換えられるため、JJのworkspaceを信頼境界として扱いません。

コンテナへDockerソケット、ホストのホーム全体、本番資格情報を渡しません。Dockerによる作成・起動・停止はホスト側の入口が行います。Dockerを操作するホスト側の権限はこのコンテナ境界より広いため、エージェントの通常作業は対象環境へ限定します。PRマージ・mainへの直接統合と本番リリースは通常開発の許可に含めません。

初回起動前に、ホストで[公開用 Git identity](CONTRIBUTION.md#公開用-git-identity)を設定し、上記の `scripts/setup-workspace-hooks.sh` を実行します。対象workspaceで `npm run workspace -- up <id>` を実行すると、Codexを含むイメージをビルドし、`tools` は承認済みのGitローカルidentityと導入済みの公開前検査をコンテナ側のリポジトリ単位のJJ設定に反映します。ホストのJJ設定はコピーしません。identityが不足・不一致の場合や検査が未導入の場合は、ホスト側の設定を直してから起動し直します。上記のDevContainerで `tools` に接続し、対象workspaceのターミナルで `codex --version` と `codex login status` を確認します。

未認証の場合は、**ログインを開始するたびに利用者の明示同意を得てから**、コンテナ内で `codex login --device-auth` を実行できます。アカウント設定でデバイスコード認証が許可されていれば、表示される案内に従いスマートフォンで認証できます。認証状態はコンテナ側で管理し、ホストの `auth.json` やSSH鍵をコピーしません。

認証済みのコンテナ内で `codex --sandbox danger-full-access --ask-for-approval never --disable apps --disable browser_use --disable browser_use_external --disable computer_use` を実行します。Dockerが隔離境界なので、この指定はコンテナ内だけで使います。管理者や実行基盤が強制する規則は上書きできません。[公式の実行権限ガイド](https://learn.chatgpt.com/docs/agent-approvals-security)を参照してください。

コンテナ隔離は、エージェントが使えるアプリ・ブラウザ・外部ブラウザ・コンピューター操作や、権限を持つコネクタには及びません。tools用の起動では上記の機能を無効にし、同じ設定で `codex mcp list --json` を実行して、管理者や所有者の権限で操作できるMCPサーバーが構成されていないことを確認します。この設定や確認だけでは、GitHub側でマージが拒否されることの証明にはなりません。コンテナ内で開発操作が通っても、[#619](https://github.com/lambig/ABService/issues/619) 全体で操作ごとの追加承認が不要であることの確認にはなりません。ホスト側sandboxの制約とtools内の権限は別に確認します。

#### tools専用のGitHub認証

経路は「本人の既存SSO → ホストlauncher → 発行専用AWS role → 別OS利用者のrelay → IAM認証付きLambda → GitHub App」です。toolsにはworkspace固有のUnix socketだけを渡します。AWSセッションとGitHub tokenはrelayのメモリに保持し、App秘密鍵は発行Lambdaだけが指定のStandard SecureStringから取得します。appsにはsocketをmountせず、共有homeやTCPポートを認証入口にしません。tools内コードは許可された短命tokenを取得できるため、mainと本番リリースの保護はサーバー側に必要です。

管理側の初期設定・変更は次の順に行います。実アカウント値・秘密・運用証拠は公開リポジトリへ保存しません。

1. 専用Appを対象repoだけへインストールします。Contents write、Pull requests write、Metadata readを上限とし、Administration・Actions・Checks・Commit statusesは付けません。通常のWorkflows権限も無効にします。App鍵は別途Standard SecureStringへ登録し、Terraformの変数・state・Lambda環境変数へ鍵素材を入れません。AWS管理鍵 `aws/ssm` を用いるため、発行側による鍵素材の取得が残る方式です。
2. `scripts/github-auth` のlockfileで依存を取得し、`node scripts/github-auth/build-bundle.mjs <新規出力先>` で本番依存だけのbundleを作ります。ZIPの直下を `issuer.mjs` とし、公開対象のソース・bundleのハッシュ・取得した実関数コードを照合します。Terraform rootは `infra/github-auth`、backendの保存先とtfvarsは管理側で指定します。state・plan・bundleはGitへ追加しません。
3. `enabled=false` で導入し、固定信頼元の専用呼出しroleとURLの実権限を検証します。直接Invoke・別関数・SSM各取得経路・KMS・IAM変更等を拒否することを確認します。`enabled=true` の初期用途はPRだけです。`allow_git_purpose` はmainの実効保護を確認してから有効にします。`reserved_concurrency=-1` は既存の共通枠を使い、正の予約値を使う場合はアカウントの枠を事前確認します。
4. 管理側のJSONに `id`、`adminUser`、`toolGid`、`repository`、`repositoryId`、`roleArn`、`profile`、`awsExecutable`、`functionUrl` を指定し、レビューしたソースから `sudo node scripts/github-auth/install-host.mjs <設定JSON>` を実行します。Linux/WSLのsystemdが必要です。WindowsのAWS CLIを使うWSL構成では、`awsExecutable` に既存CLIの絶対パスを指定できます。導入したサービスはWSLのDNSファイルだけを公開し、Windowsドライブをrelayから隠します。

導入先はroot所有の `/opt/abservice-github-auth/<内容ハッシュ>/` と `/etc/abservice/github-auth/` です。launcher・relayは共有workspaceの実行物を読み直しません。設定ファイルと祖先の所有者・書込み権限・symlinkを検査します。workspaceごとにrelayのOS利用者、管理socket、tools socketを分けます。ホスト管理者・root・Docker管理者はこの境界の外側です。

設定済み環境の `workspace up` は管理側の固定入口でrelayとlauncherを開始します。`sudo -n` が許可されていないホストでは管理側で開始してください。これは本人認証を自動開始する許可ではありません。launcherは既存SSOで1時間の専用セッションを取得し、期限前に置換します。SSO失効・認証拒否ではセッションをclearし、`AUTH_REQUIRED` を返して終了します。既知の一時的な通信・サービス障害は1・2・4・8秒の間隔で最大5回試行し、その間の既存セッションは期限内だけ使えます。復旧すれば本人の再ログインなしで再開し、上限を超えると `SESSION_TRANSIENT` で終了します。判別できない失敗は `SESSION_SUPPLY_FAILED` とし、自動ログインや別資格情報への切替は行いません。再認証が必要な場合は、本人の確認を得た認証の完了後に再開します。

tools内のGit実行入口は対象originだけをHTTPSへ変換し、helper連鎖をリセットしてrepo pathも照合します。共有Git設定のoriginは変更しません。Git用途のtokenはContents writeだけ、PR用途は別tokenのPull requests writeだけで、Metadata readを共通に持ちます。API応答のrepo・権限・期限を照合し、tokenは不透明なBearer文字列として扱います。[GitHubの現行token形式](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/about-authentication-to-github#githubs-token-formats)の内部構造へ依存しません。

PR用CLIは `node scripts/github-auth/pr-client.mjs <create|update|get> <入力JSON>` です。createは `title, body, head, base, draft`（baseはmain）、updateは `number, title, body`、getは `number` を受け付けます。create/updateは保存後に本文を読み戻して照合します。401では既存tokenを破棄して1回だけ再取得します。マージ・ref更新・auto-merge・マージ待ち行列の操作は公開しません。Gitの機密確認と同様に、PR本文も送信前に完全な原稿を確認してください。

workflow変更の委任時だけ、管理側のworkspace設定へ `gitPurpose: "git-workflow"` を指定します。通常は `git` です。installerがroot所有のrelay用途上限とworkspace bindingへ反映し、helperはbindingから渡された用途を使います。toolsが環境変数を偽装しても、通常workspaceのrelayは `git-workflow` を拒否します。App上限、発行側の `allow_git_purpose` と `allow_workflow_purpose`、対象workspaceの許可が全て必要です。既存Appの権限をこの実装が自動で変更することはありません。

`workspace stop/destroy` はlauncherの取得を止め、relayの新規要求を閉じ、期限内の既発行tokenを旧版も含めて失効させます。発行後の応答喪失・不正JSON・不確定なエラー応答は `unknownIssuances` に保持し、既知tokenの未失効数とは分けます。両方0かつ残存期限なしの場合だけ正常停止markerを作ります。不明な要求では最長token有効期間にissuerの実行時間・通信・時計の余裕を加え、最後の通信失敗時点等から3740秒までを保守的に追跡します。これは未知tokenがtoolsへ渡ったことを意味しません。

失効失敗や発行結果不明の場合は件数と最終期限を報告し、コンテナを停止してもrelayの追跡メモリを保持します。管理側の `sudo /usr/local/sbin/abservice-auth-workspace stop <id>` で再試行します。異常終了では追跡情報自体が不明になるため、0とは扱いません。緊急時は独立した管理経路で専用installationを停止し、既存tokenと新規発行の拒否を確認します。復帰は原因の解消と、残存tokenの失効または最後に発行し得た時刻から最大有効期間と余裕の経過を確認してから行います。鍵漏えいの場合はApp鍵の失効・交換も必要です。

限定試験では、管理側JSONの `trialEndsAt` と発行側Terraformの `trial_ends_at` に同じ絶対UTC時刻（ミリ秒付き）を設定します。ホストへの導入時点から15分以内の時刻だけを許し、停止済みworkspaceへ導入します。root所有のsystemd calendar timerが期限に固定stop処理を起動し、launcher停止とtoken失効を行います。relay自身も期限にsocketを閉じて失効を試み、各要求・セッション置換でも期限を検査します。発行側はホスト停止中でも期限後のGit／workflow用途を拒否し、期限をまたいで返ったtokenを失効します。PR用途の発行設定は独立です。workspace再起動は期限を延長せず、管理側で再設定しない限り期限後の起動を拒否します。

timerはホスト停止・休止中には失効APIを実行できず、再開時に期限到達を処理します。時計とサービスの正常動作も前提です。期限はtoken自体の有効期間を短縮しないため、失効不能時はinstallation停止と残存期限の確認が必要です。試験終了時は発行側のGit用途も無効へ戻し、保存内容を読み戻します。[systemd timerの時刻と休止時の動作](https://www.freedesktop.org/software/systemd/man/latest/systemd.timer.html)

mainではPR・必須CI・force push/削除禁止をbypassなしのrulesetへ、更新主体の制限を別rulesetへ置き、後者だけRepository adminのPR限定bypassを認めます。開発Appはbypassへ追加しません。本人のマージ用資格情報とエージェントの書込み経路を分け、本番リリース用IAM・OIDC・workflow・本人承認を別に検証します。GitHubの契約上rulesetが強制されないrepoには、設定を保存できてもGit用途を開放しません。拒否を期待する試験を含め、マージ試験は本人が隔離対象で行います。

本人がマージする際は対象branchと必須CIの成功を確認し、GitHub画面の `Merge without waiting for requirements to be met (bypass rules)` を選んでPRをマージします。この構成でbypassを許しているのは更新主体の制限だけで、必須CIを省略する権限ではありません。自動マージ予約が `Cannot update this protected ref` で待機している場合は、本人が予約を解除してからこの手動経路を使います。

認証単体試験は `npm --prefix scripts/github-auth ci` と `npm --prefix scripts/github-auth test`、root所有ファイルの実権限試験は `sudo node --test scripts/github-auth/host.test.mjs` です。模擬試験の成功は実role・実token・本番リリース境界の受け入れを代替しません。2 workspaceの実発行、停止・再接続、通常失効・installation停止、SSO期限切れ、全書込み主体、日常の実Git pushからPR読取りまでを対象版とともに記録します。

### ビルドとテスト

```bash
# バックエンドのビルド
cd backend
./gradlew build

# テスト実行
./gradlew test

# 開発モードで起動
./gradlew quarkusDev
```

### コード品質

実DB・ストレージを使う画面テストの起動と停止は[E2Eガイド](e2e/README.md)を参照してください。

PR の CI は変更箇所と workspace の依存関係から検査対象を選ぶ。レビュー時は集約チェック **CI gate** を確認する。対象外の検査のスキップは許容するが、対象の検査の失敗・中断・スキップは通さない。GitHub 側で必須チェックを指定する場合も CI gate を使う。選択と判定の検査は `node --test scripts/ci-policy.test.mjs`。

main と手動実行は全件を検査する。本番デプロイは引き続き main の CI 成功を前提とする。

使用する検査と設定の入口は[コーディングガイドライン](docs/CODING_GUIDELINES.md#1-静的解析の参照先)、検査を選ぶ基準は[開発ルール](CONTRIBUTION.md#検証の目的層終了条件)を参照してください。

#### コード品質チェック

```bash
# すべてのコード品質チェックを実行
./gradlew check

# Checkstyleのみ実行
./gradlew checkstyleMain checkstyleTest

# Spotlessフォーマットチェック
./gradlew spotlessCheck
```

#### コードフォーマット

```bash
# コードを自動フォーマット
./gradlew spotlessApply
```

`build` は整形を当てません（検査は `check` の `spotlessCheck`）。ビルドが tracked ファイルを書き換えると、同じ入力で作業ツリーが変わり、`git bisect` や「作業ツリーが汚れているか」の判断に副作用が出るためです。整形が崩れているときは `spotlessApply` を明示的に実行します（コミット前は pre-commit の `spotlessCheck` が気付かせます）。

#### Git Hooks

コミット前に自動でコード品質チェックを実行できます。必要なJava版は[build定義](backend/build.gradle)を参照してください：

```bash
# プロジェクトルートで実行（初回のみ）
./scripts/setup-git-hooks.sh
```

**導入されるhooks:**
- `pre-commit`: 品質ゲート（Spotless / Checkstyle / PMD / ユニット+ArchUnit テスト）を実行

JJ workspaceでは上記の公開前検査のセットアップへ委譲します。それ以外では `core.hooksPath=.githooks` を設定し、バージョン管理された検査専用フックを有効にします。
フックは整形や再ステージを行いません。Java の変更はステージ前に `backend/gradlew -p backend spotlessApply` で整形してください。
GitHub API など Git フックを経由しない反映でも、`.githooks/pre-commit` と同じ品質ゲートを事前に実行してください。

**Hooksをスキップする場合（非推奨）:**
```bash
git commit --no-verify
```

#### レポート

コード品質チェックのレポートは以下に生成されます：

- Checkstyle: `backend/build/reports/checkstyle/`
- PMD: `backend/build/reports/pmd/`
- Spotless: コンソール出力
