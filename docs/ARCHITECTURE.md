# ABService アーキテクチャ

> **このドキュメントの位置づけ**
> コード単体からは見えない全体像（構成・境界・経路の決定）を記述する。依存ライブラリのバージョンは `backend/build.gradle`、型階層・クラス構成は実クラス、テーブル定義はマイグレーションが正であり、ここでは再記述しない。なぜその構造にしたかは [DECISIONS.md](DECISIONS.md)、どう書くかは [CODING_GUIDELINES.md](CODING_GUIDELINES.md)。

## 構成

モノリポジトリ。バックエンドは Quarkus（Reactive）、フロントエンドは管理画面・公開画面ともに Astro + Svelte で静的ビルドする。

以下はIaCが定義する構成であり、実環境への適用・受け入れ済みを意味しない。

```mermaid
flowchart TD
    User["閲覧者・管理者"] -->|"HTTPS"| CF["CloudFront＋WAF"]
    DNS["Route53・ACM"] -.-> CF
    CF -->|"公開ページ"| Public["S3 公開サイト"]
    CF -->|"/admin*"| Admin["S3 管理画面"]
    CF -->|"/assets/*"| Assets["S3 画像"]
    CF -->|"/api/*・HTTP"| EC2["EC2 / Quarkus"]
    EC2 --> DB["RDS PostgreSQL"]
    EC2 -->|"検査・確定"| Assets
    User -->|"署名付きURLでPUT"| Assets
    Params["SSM Parameter Store"] -->|"配布時に注入"| EC2
```

### AWSの境界と運用経路

| 領域 | 構成・経路 |
| --- | --- |
| 実行・永続化 | 主リージョンは東京。EC2はpublic subnetに1台、RDSはprivate subnetに置き、DB接続はbackendのSGからのみ許可する。RDSは既定Single-AZ。サイズ・保持期間の正は `infra/variables.tf` と運用側の実設定 |
| 外部境界 | 閲覧者向けTLSはCloudFrontで終端し、EC2まではHTTP。CloudFront共通の送信元範囲をSGで制限し、backendが `X-Origin-Verify` を照合して自分の配信へ限定する。SSHは開放せず、管理はSSM経由 |
| 静的配信 | 公開・管理・画像のS3は非公開でOAC経由。CloudFront Functionで静的URLを解決し、Lambda@Edgeで静的ページの404を扱う。APIエラーと画像応答はその変換対象にしない |
| コード配布 | GitHub ActionsがOIDCで認証。mainのCI成功SHAについて、frontend配布記録のpreflight → ECRのdigestを指定したSSM経由のbackend配布 → frontendのS3同期・CloudFront invalidationを行う |
| 配布記録 | 配信用3バケットとは別に非公開のreleaseバケットがあり、成果物・manifest・current・pending・通常配布の受理記録を保持する。backendのdigest・配布結果はActionsのログ／Summaryと運用側台帳を証跡とし、frontendのcurrentはreleaseバケットで管理する |
| 監視 | backendログはawslogs、ホストのメモリ・ディスクはCloudWatch agent、EC2/RDS/CloudFrontは標準指標。Route53ヘルスチェックで公開APIを監視し、東京・us-east-1のSNSから通知する |
| リージョン境界 | CloudFront用ACM・WAF、Lambda@Edgeの元関数、CloudFront/Route53監視用のアラーム・SNSはus-east-1。EC2/RDS/S3/VPC等は主リージョン |
| IaCの状態 | Terraform state用S3とロック用DynamoDBはアプリ構成と別に初期準備する。状態・秘密を公開リポジトリへ置かない |

### 保存・公開反映・復旧

管理画面での保存はDBを更新する。公開HTMLへの反映は別操作で、`rebuild-public` が公開Query APIを匿名で読み、公開データ世代を照合してSSG・S3同期・CDN失効を行う。SSGに管理APIキーは渡さない。公開解除・削除も保存直後に旧HTMLが消える保証ではなく、配布完了までを確認する。配布途中の失敗ではpendingを残し、復旧するまで次の通常配布・内容再ビルドを止める。詳細は [フロントエンドの配布と復旧](../infra/release/README.md)。

復旧単位はbackendイメージ、DBスキーマ、frontend成果物、公開データ世代、DB内容、画像に分かれる。DBは別インスタンスへ復元して確認後に接続先を切り替え、確定画像は一意キーで追記・保持する。DB復元後は撤回済み内容が戻っていないかを確認してから公開サイトを再生成する。EC2単一・RDS既定Single-AZのため、運用では障害検知と復旧演習を前提にする。操作と保証範囲は [バックアップと復旧](../infra/README.md#バックアップと復旧130)。

構成・汎用機構はABService、実設定・初期投入内容・DNS控え・実施証跡は非公開のABAffairsが持つ。公開後の作品・記事・文言の正はDBに置く。


ローカル開発では PostgreSQL と MinIO（S3互換）を docker compose で起動し、フロントエンドとバックエンドはそれぞれの開発サーバで動かす（[../docker/README.md](../docker/README.md)）。AWS 側の構成とデプロイ経路は [../infra/README.md](../infra/README.md) が正。

## レイヤと依存方向

バックエンドは `domain` → 依存なし / `application` → domain / `infrastructure` → application・domain / `presentation` → application・domain。CQRS の非対称として、Command は Repository（Write Model）経由でドメインを通し、Query は DataSource から Read Model DTO を直接読む。この依存方向と返却型契約は ArchUnit が強制する（[CODING_GUIDELINES.md](CODING_GUIDELINES.md) §1）。

フロントエンドは `pages` → `layouts` → `components` → `lib` の順に内側へ向かい、内側は外側を輸入しない。`pages` は Astro が経路として読むもので、どこからも輸入されない。この依存方向は eslint が輸入の綴りで強制する（同 §1）。

## フロントエンドとバックエンドの責務

**業務ロジックはバックエンドだけが持つ。** フロントエンドは、バックエンドへ問い合わせた結果を組み立てて表示し、利用者の操作をリクエストとして送る。同じ判断をフロントエンドとバックエンドの両方に置かない。

理由は、置いた時点で必ず片方が古くなること。判断がずれても画面は動き続けるため、ずれに気づく契機がない。バックエンド側は多層の静的解析とテストで守られているが、フロントエンドに写した判断はその外側に出る。

### 検証

**入力の検証はバックエンドが正。** フロントエンドは送って、返ってきた検証エラーを項目へ割り当てて表示する。検証規則をフロントエンドへ複製しない。

エラー応答が項目単位の情報を持つ（`ProblemDetail` の `errors` に `FieldError(field, message, code)`）。表示に必要なものは応答が運ぶため、フロントエンドが規則を知る必要はない。

送る前に検証したい場面（利用者の入力中に即時に返したい等）は、規則の複製ではなく確定を伴わない問い合わせで解く。機構は #215 が扱う。

### 導出値・判定

**合計・並び順・公開可否・影響範囲などの導出は、バックエンドが返したものを表示する。** フロントエンドで計算しない。

導出には不変条件が絡む。外部音源の表示順が常に 1..n の連番に保たれること、記事の参照は `AlbumArticle` だけが持つこと、失効した参照を持つ記事は公開できないこと——いずれもバックエンドが守っており、フロントエンドで再現すると二重管理になる。

カスケードの影響範囲も同じ扱いで、実行前の確認は専用の照会が返したものを表示する（#274）。参照元の一覧から「どれが非公開になるか」をフロントエンドで判定しない。

### フロントエンドが持つもの

表示の都合に閉じたものだけを持つ。日付や数値の整形、画面の状態（読み込み中・失敗・再試行の可否）、遷移、入力欄の見た目の制御。これらはバックエンドの関心ではない。

マークアップの描画（`packages/markup`）は例外に見えるが、Markdown からサニタイズ済み HTML への変換であり、業務上の判断を含まない。公開サイトと管理画面のプレビューが同じ関数を呼ぶことで、両者の描画が食い違わないようにしている。

## 認証・認可アーキテクチャ

### 認証方式

- **ブラウザ**: 入力した管理APIキーを `POST /api/v1/admin/sessions` で30分期限の不透明Bearerへ交換する。元キーは保存せず、トークンと期限をタブの `sessionStorage` に保持する。期限は利用・再交換で延長しない。
- **機械側**: 初期投入ローダ等の管理API利用者は `Authorization: Bearer <APIキー>` を使う。公開サイトのSSGは匿名の公開Query APIを使う。
- **試聴端末**: 管理者が `POST /api/v1/admin/listening-devices` で発行する期限付きの端末トークン（既定30日、最長90日）をBearerで送る。端末は管理APIキーを持たない。サーバーはdigestと期限・失効時刻だけをDBに置き、管理者のDELETEで即時に失効する。契約は [PRIVATE_AUDIO_INGESTION.md](PRIVATE_AUDIO_INGESTION.md)。
- **実装**: `ApiKeyAuthenticationMechanism` がBearerを抽出し、`ApiKeyIdentityProvider` が元キー・有効な管理セッション・有効な端末トークンを照合して `admin` または `listener` のIdentityを発行する。端末トークンは接頭辞で見分け、DB時計で期限と失効を判定する。
- **サーバー側セッション**: `AdminSessions` が単一backendプロセスのメモリにトークンのdigestと期限を保持する。再起動・再配布で全セッションが失効する。複数backendへ拡張するときは共有セッションストアが必要。
- **キーの供給・更新**: Parameter Store（SecureString）から配布時に `ADMIN_API_KEY` へ注入する。更新はtfvarsのrotation変更・apply・稼働中commitの再配布を組にする。
- **前提**: 管理者1人。OIDC/Keycloakは採用していない。契約と判断の詳細は [DECISIONS.md](DECISIONS.md) 22。

### 認可方式
- **ロール**: 管理者（`admin`）と試聴端末（`listener`）の2種。定義は `SecurityRoles` だけが持つ。端末は管理者ではなく、管理者は端末ではない——配布パッケージの取得は端末だけに開き、管理操作は管理者だけに開く
- **アノテーション**: リソースクラスへ `@RolesAllowed(SecurityRoles.ADMIN)` または `@RolesAllowed(SecurityRoles.LISTENER)` を付与する
- **認証必須**: 全集約の `*CommandResource`（作成・更新・削除・公開/非公開）、管理向けQuery（`/api/v1/admin/**`）、公開サイトが参照しないマスタ系Query（`/api/v1/tunes`）
- **認証不要**: 公開向けQuery（`/api/v1/albums`・`/api/v1/articles`）。`Audience.PUBLIC` として公開中のものだけを返し、下書きは未存在として扱う
- **端末向け**: 配布パッケージと音源の取得URL（`/api/v1/listening/**`）は `listener` ロールだけに開く。管理者は403。取得URLは現在のパッケージに含まれる音源だけを解決し、期限は端末の資格情報の期限を超えない
- **強制**: ArchUnit で `*CommandResource` / `*AdminQueryResource` / `*ListenerQueryResource` への `@RolesAllowed` 付与を必須にする

### セキュリティフロー

1. 管理画面は元のAPIキーでセッションを交換し、以後は期限付きトークンをBearerで送る。ローダ等は元キーをBearerで送る。
2. 認証機構が元キーまたはセッションを検査し、管理者ロールを付与する。`@RolesAllowed` が操作の権限を検査する。公開Queryは匿名で利用できる。
3. ログアウトは `DELETE /api/v1/admin/sessions/current` で呼出元セッションを失効させる。ブラウザ側の破棄とサーバー失効の成否は区別する。
4. 未認証・不正または失効済みの資格情報は401（`WWW-Authenticate: Bearer realm="abservice"` 付き）、権限不足は403を、RFC 9457 Problem Detailsで返す。セッショントークンでの再交換、元キーによるセッション破棄は403。

## API境界の方針

- **バージョニング**: URLパス（`/api/v1/...`）
- **CQRS の分割**: 集約ごとに Command リソースと Query リソースを分ける。公開向けQueryは公開中のものだけを返し、下書きを含む照会は `/api/v1/admin/**` に分ける
- **エラー応答**: 全て RFC 9457 Problem Details（`application/problem+json`）。値検証・未存在・ビジネス違反のHTTP変換は [例外マッパー](../backend/src/main/java/com/abservice/presentation/rest/exception/) が正。専用マッパーを持たない例外も同形式で返し、想定外の500は内部情報を載せずログと突き合わせる識別子だけを返す
- **一覧の並び順**: `sort` / `direction` のクエリパラメータで選ぶ。許可値は集約ごとの列挙で閉じ、要求元（公開向け／管理向け）で集合が異なる。未指定時は登録の新しい順で、同値時のタイブレークは常に `domainId`。許可外の値は既定へ落とさず 400。判断の理由は [DECISIONS.md](DECISIONS.md) 11
- **削除に伴う参照の失効**: Album の削除は参照していた記事の参照を失効させ、公開中だった記事を非公開へ戻す。影響を受けた記事は応答（200）に含めてクライアントへ通知する。失効した参照を持つアルバム記事は公開できない。判断の理由は [DECISIONS.md](DECISIONS.md) 12
- **参照されている対象の削除**: Tune の削除は、トラック内のチューン構成から参照されている間は 409 で拒否する（参照を外す操作を先に要求し、カスケードで参照を外さない）。判断の理由は [DECISIONS.md](DECISIONS.md) 17
- **ドメインオブジェクトを公開しない**: Request/Response DTO を境界に置く
- **全項目置換の更新は編集開始時点を条件に取る**: 管理向け詳細が返す編集の世代（`revision`）を、更新要求が `expectedRevision` として返す。保存の直前に読んだ世代と違えば 409、未指定は 400。世代を進めるのは集約本体の変更だけで、子（トラック・外部音源等）は別の編集単位。判断の理由は [DECISIONS.md](DECISIONS.md) 30
- **更新へ返す値は、要求が受け取る綴りで返す**: 全項目置換の更新（PUT）は、送られなかった項目を「無し」として置き換える。したがって編集画面が読む応答は、更新要求が受け取る形の値を持たなければならない。カバー画像は要求がアセットキーを受け取るため、管理向け詳細は配信URL（表示用）とキー（往復用）の両方を返す。要求元がURLからキーを組み立て直す形にしない（配信設定を要求元へ写すことになり、設定を変えた時点で黙って壊れる）
- **CORS**: 本番はフロントエンドとAPIが同一オリジン（単一ドメインのパスベースルーティング）になるため無効。開発・テストのみ有効にし、フロントエンドの開発サーバのオリジンを許可する。別オリジン構成へ変える場合は有効化フラグと許可オリジンを対で指定する
- **観測性**: ヘルスチェック（`/q/health/{live,ready}`。readiness はDB接続確認を含む）とメトリクス（`/q/metrics`、Prometheus形式）は公開APIのパスに混ぜず `/q/*` に置く。判断の理由は [DECISIONS.md](DECISIONS.md) 10
- **API定義**: OpenAPI 文書は JAX-RS と DTO の型情報から生成し、エンドポイントごとの注釈は置かない（契約の正は実装）。型から導けないAPI全体のメタ情報と認証方式のみ宣言し、管理操作の認証要件は `@RolesAllowed` から自動付与する。エラー応答の契約は分かれる。**どの失敗を返し得るか**は、ユースケース自身が発生させるものは宣言し（`FailureContract`）、照会が正常な結果の一種として返すもの（対象が無い）は sealed な結果型のバリアント（`FailureResult`）から読む。語彙は `Failure` で HTTP を含まない。**どの状態コードで返すか**は例外マッパーが宣言する。エンドポイントは失敗を書かず、実行するユースケースを指すだけ（`Executes`）。ビルド時のフィルタ（`presentation.rest.openapi`）が「エンドポイント → ユースケース → 失敗 → 状態コード」と辿って定義へ反映する。本体はどのエラーでも Problem Details 一つ。想定外の 500 は全オペレーションへ、401/403 は認証を要する操作へ付く。経路の形（本体・問合せ文字列・パスパラメータの有無）から失敗を推定しない。判断の理由は [DECISIONS.md](DECISIONS.md) 32。応答の項目は常に出るため必須とし、null を取り得るかは応答 record の `@Nullable` の有無から導く（Jackson の出力制御を持つ型は除く）。これは入れ子の record にも及ぶ。スキーマ名は型の単純名のため、応答 record の単純名は入れ子を含めて一意にする（ArchUnit が強制）。**リソースのメソッドは応答本体の型を返す**（`Response` を返すと本体の型が定義に出ず、要求元が型を手書きすることになる。作る操作が返す `RestResponse<本体の型>` は型引数として本体の型を持つ）。本体を持たない操作は `Uni<Void>` を返し、204 として定義される。**資源を作る操作は 201 と、作られた資源を指す `Location`（同一オリジンの相対参照）、作られた資源の表現を返す**。状態コードとヘッダは戻り値型に現れないため、作る操作であることを `CreatesResource` が宣言し、同じフィルタ群が定義側へ反映する（数え上げ漏れは ArchUnit が強制）。判断の理由は [DECISIONS.md](DECISIONS.md) 31。生成した定義はビルド時にファイルへ出力し、フロントエンドの型生成が入力とする。Swagger UI は開発時のみ。`/q/*` が本番で外部に露出しないのは、CloudFront が `/api/*` だけを backend へ流すことと、その配信を経ていない要求を backend が到達の時点で拒むこと（`presentation.rest.security.OriginVerificationFilter`）の両方による。経路の振り分けだけでは、別の配信が同じオリジンを指した場合に成立しない

## アセット（画像）のアップロードと配信

実体は backend を経由せず、クライアントから保管先（S3互換）へ直接送る。

1. `POST /api/v1/assets/upload-url` — 受け入れ可能な Content-Type を確認し、アセットキー（UUIDv7＋拡張子。元のファイル名は使わない）と署名付きURLを払い出す。署名の宛先は**受け入れ前の置き場**で、配信パスではない
2. クライアントが署名付きURLへ実体を PUT する
3. `POST /api/v1/assets/{assetKey}/confirm` — 実体を検査し、配信対象として確定して公開配信URLを返す

確定時の検査は先頭バイト列の範囲取得1回で、サイズ上限・マジックバイトによる形式判定・払い出したキーの拡張子との一致を確認する（申告された Content-Type は信用しない）。検査に通らない実体は破棄して 400 を返す。確定のコピーでは保管先に実体全体の SHA-256 を計算させ、確定後にバイト数と合わせて `published_asset` へ独立した commit で記録する。試聴端末へ渡す表示素材の識別に使い、公開サイトの配信には関与しない。

**クライアントが書き込めるのは受け入れ前の置き場だけ**で、配信対象へは確定（保管先内のコピー）でしか実体が入らない。署名付きURLの有効期限内に同じURLへ再送されても、確定済みの配信実体は変わらない。受け入れ前に残った実体はバケットのライフサイクルで期限切れにする。判断の理由は [DECISIONS.md](DECISIONS.md) 18。

配信は CloudFront の `/assets/*` 経由で、保管バケットは非公開のまま OAC で読み取る。受け入れ前の置き場は配信パスの外にあるため CDN から到達しない。

保存値をキーにする理由・音源を外部サービスに委ねる理由は [DECISIONS.md](DECISIONS.md)（7・9）。

